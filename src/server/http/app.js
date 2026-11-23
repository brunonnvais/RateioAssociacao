// Aplicação HTTP em Express (padrão da casa; base: PeopleFlow v21). Nenhuma regra de negócio aqui.
// Comportamento preservado da fundação: cabeçalhos de segurança, correlation ID, log sem query string, erro genérico.
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { serveStatic } from './static-files.js';
import { createAuthMiddleware } from './auth-routes.js';

const PUBLIC_ROOT = fileURLToPath(new URL('../../web/', import.meta.url));
const JSON_TYPE = 'application/json; charset=utf-8';

/** ambientes servidos sempre por HTTPS (atrás do proxy), que recebem HSTS. */
const STRICT_TRANSPORT_ENVIRONMENTS = new Set(['homologacao', 'production']);

/** Cabeçalhos de segurança aplicados a toda resposta. */
export const SECURITY_HEADERS = Object.freeze({
  'Content-Security-Policy':
    "default-src 'self'; img-src 'self' data:; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'",
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'X-Frame-Options': 'DENY',
  'Cross-Origin-Opener-Policy': 'same-origin',
});

const sendJson = (response, status, body) => response.status(status).type(JSON_TYPE).end(JSON.stringify(body));

/**
 * @param {{ logger: ReturnType<typeof import('../logger.js').createLogger>, publicRoot?: string, trustProxy?: string|boolean|number,
 *           auth?: { service: object, sessions: object, sessionState: object, describeUser: (userId: string) => Promise<object|null>,
 *                    publicOrigin?: string|null }, apiRoutes?: Function[] }} deps
 *   auth: login próprio (F-01/F-03). Sem ele, o servidor só entrega o front-end e /health/live.
 *   apiRoutes: rotas de módulo em /api/ (middlewares Express), depois da sessão e da proteção de origem.
 *   trustProxy: de quem aceitar X-Forwarded-For para obter o IP do cliente (padrão: só do próprio servidor, como o Nginx local).
 */
/**
 * Falha de conexão com o banco (sem importar o Prisma aqui: pelo nome e pelo código do erro). P1001: servidor inacessível;
 * P1002: tempo esgotado ao conectar; P1017: o servidor fechou a conexão; P2024: tempo esgotado esperando conexão do pool.
 */
const DATABASE_DOWN_CODES = new Set(['P1001', 'P1002', 'P1017', 'P2024']);
export const isDatabaseUnavailable = (error) =>
  error?.name === 'PrismaClientInitializationError' || DATABASE_DOWN_CODES.has(error?.code) || DATABASE_DOWN_CODES.has(error?.errorCode);

export function createApp({ logger, publicRoot = PUBLIC_ROOT, auth, trustProxy = 'loopback', apiRoutes = [], environmentInfo = null }) {
  const app = express();
  app.disable('x-powered-by');
  app.disable('etag');
  app.set('trust proxy', trustProxy);

  // Correlação, cabeçalhos de segurança e log de acesso (só o caminho: a query string pode carregar dado pessoal).
  app.use((request, response, next) => {
    const started = process.hrtime.bigint();
    const correlationId = randomUUID();
    const path = new URL(request.originalUrl ?? '/', 'http://localhost').pathname;
    response.locals.correlationId = correlationId;
    response.locals.path = path;
    response.set({ ...SECURITY_HEADERS, 'X-Correlation-Id': correlationId, 'Cache-Control': 'no-store' });
    // atrás de HTTPS (homologação e produção), o navegador passa a só usar HTTPS neste endereço (HSTS, 1 ano).
    if (STRICT_TRANSPORT_ENVIRONMENTS.has(environmentInfo?.environment)) response.set('Strict-Transport-Security', 'max-age=31536000');
    response.on('finish', () => {
      const ms = Math.round(Number(process.hrtime.bigint() - started) / 1e6);
      logger.info('http', { method: request.method, path, status: response.statusCode, ms, correlationId });
    });
    next();
  });

  // E-SEC-1 (herdado do PeopleFlow): corpo compactado não é aceito (nenhuma tela manda) — 415 antes de qualquer leitura. Neutraliza o
  // aviso GHSA-27r3-jxmh-p828 do body-parser (bytes depois do corpo compactado); os leitores de JSON também têm inflate: false.
  app.use((request, response, next) => {
    const encoding = String(request.headers['content-encoding'] ?? 'identity')
      .trim()
      .toLowerCase();
    if (encoding === 'identity' || encoding === '') {
      next();
      return;
    }

    request.resume(); // descarta o corpo sem ler (nada é descompactado)
    sendJson(response, 415, { error: 'Envie os dados sem compactação (Content-Encoding não é aceito).' });
  });

  // Sessão e rotas de login (lê o cookie, POST /api/login, POST /api/logout, GET /api/usuarios/me).
  if (auth) {
    app.use(createAuthMiddleware({ ...auth, logger }));
  }

  // Rotas de módulo. Vêm DEPOIS da sessão e da proteção de origem (CSRF) do login; cada uma
  // confere a identidade e chama o caso de uso. Escrita só nas rotas que a declaram.
  for (const route of apiRoutes) {
    app.use(route);
  }

  // Qualquer outra escrita não existe.
  app.use((request, response, next) => {
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      sendJson(response, 405, { error: 'Método não permitido.' });
      return;
    }

    next();
  });

  // Roteamento pelo MESMO caminho normalizado que vai para o log, com comparação exata (maiúsculas e barra final contam),
  // como no handler anterior. O roteador do Express ignoraria maiúsculas/barra final e veria o caminho sem normalizar.
  app.use((request, response, next) => {
    const { path } = response.locals;
    if (path === '/health/live') {
      sendJson(response, 200, { status: 'ok' });
    } else if (path === '/api/ambiente') {
      // público (vale até no login): a tela mostra a faixa da homologação com a versão. Nada sensível.
      const environment = environmentInfo?.environment ?? null;
      sendJson(response, 200, {
        ambiente: environment,
        faixa: environment === 'homologacao' ? 'HOMOLOGAÇÃO' : null,
        versao: environment === 'homologacao' ? (environmentInfo?.version ?? 'versão não informada') : null,
        // E9.4.1 (DA-83): a autoaprovação da homologação está ligada (a tela de Aprovações avisa). Nunca em produção (config.js).
        ...(environmentInfo?.selfApproval === true ? { autoaprovacao: true } : {}),
      });
    } else if (path.startsWith('/api/')) {
      // Recurso de API inexistente (padrão da casa: prefixo /api/).
      sendJson(response, 404, { error: 'Recurso não encontrado.' });
    } else {
      next();
    }
  });

  // Front-end (JavaScript puro): arquivos estáticos e páginas; rota de página inexistente → index.html com 404.
  app.use(async (request, response) => {
    const file = await serveStatic(publicRoot, response.locals.path);
    if (file.body) {
      response.status(file.status).type(file.contentType);
      response.end(request.method === 'HEAD' ? undefined : file.body);
    } else {
      response
        .status(file.status)
        .type('text/plain; charset=utf-8')
        .end(file.status === 400 ? 'Requisição inválida.' : 'Não encontrado.');
    }
  });

  // Mensagem genérica ao usuário; detalhe (mascarado) só no log, com o id de correlação.
  app.use((error, _request, response, _next) => {
    const { correlationId, path } = response.locals;
    // QA da E4 na tela, defeito 2: com o MySQL fora do ar (Docker travado), toda rota dava "Erro inesperado". Agora é 503
    // com a causa dita, e o log separa banco indisponível de erro do sistema.
    if (isDatabaseUnavailable(error)) {
      logger.error('Banco de dados indisponível.', { correlationId, path, error });
      if (!response.headersSent) {
        sendJson(response, 503, {
          error: 'Banco de dados indisponível no momento. Tente de novo em instantes; se continuar, avise a TI.',
          correlationId,
        });
      }

      return;
    }

    logger.error('Erro não tratado na requisição.', { correlationId, path, error });
    if (!response.headersSent) {
      sendJson(response, 500, { error: 'Erro inesperado.', correlationId });
    }
  });

  return app;
}
