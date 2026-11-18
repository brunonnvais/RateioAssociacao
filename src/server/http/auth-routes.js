// Login próprio sobre HTTP (base: PeopleFlow F-01). Padrão da casa: POST /api/login e GET /api/usuarios/me.
// Diferença deliberada (F-03): o JWT vai em cookie __Host- HttpOnly + Secure + SameSite=Strict (não em localStorage) e toda
// requisição que altera estado precisa vir da mesma origem (proteção CSRF). Nenhuma senha em log ou resposta.
// A sessão é revalidada no banco a cada requisição (usuário ativo + versão de sessão): "Sair" e inativação valem na hora.
import express from 'express';
import { AuthenticationError, ProvisionalPasswordExpiredError, TooManyAttemptsError } from '../core/auth/authentication-service.js';
import { passwordChangeReason } from '../core/auth/password-policy.js';
import { ValidationError } from '../core/shared/errors.js';

/** Enquanto a senha precisa ser trocada (provisória ou 90 dias), só estas chamadas passam (o resto responde 403). */
// E9.0.1 (DA-79): POST /api/avisos/recuperacao/<id>/visto
const NOTICE_SEEN = /^\/api\/avisos\/recuperacao\/([0-9a-zA-Z-]{1,36})\/visto$/;
const ALLOWED_DURING_PASSWORD_CHANGE = new Set(['/api/usuarios/me', '/api/logout', '/api/senha', '/api/ambiente']);

/** Prefixo __Host-: só aceito com Secure, Path=/ e sem Domain — outro subdomínio não consegue gravar nem trocar o cookie. */
export const SESSION_COOKIE = '__Host-pulso_session';
const JSON_TYPE = 'application/json; charset=utf-8';
const sendJson = (response, status, body) => response.status(status).type(JSON_TYPE).end(JSON.stringify(body));
const parseJsonBody = express.json({ inflate: false, limit: '10kb', strict: true, type: 'application/json' });

/** Cookies do cabeçalho, sem biblioteca. Valores malformados são ignorados. */
export function parseCookies(header) {
  const cookies = {};
  for (const part of String(header ?? '').split(';')) {
    const index = part.indexOf('=');
    if (index > 0) {
      const name = part.slice(0, index).trim();
      try {
        cookies[name] = decodeURIComponent(part.slice(index + 1).trim());
      } catch {
        // valor malformado: ignorado
      }
    }
  }

  return cookies;
}

function sessionCookie(token, maxAgeSeconds) {
  return `${SESSION_COOKIE}=${token}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${maxAgeSeconds}`;
}

/**
 * A requisição vem da mesma origem (Origin, ou Referer na falta dele)?
 * Com publicOrigin configurado (PULSO_PUBLIC_ORIGIN), compara a origem completa (esquema + host + porta);
 * sem ele, compara o host com o cabeçalho Host (que o proxy reverso deve preservar).
 */
function isSameOrigin(request, publicOrigin) {
  const source = request.get('origin') ?? request.get('referer');
  if (!source) {
    return false;
  }

  try {
    const url = new URL(source);
    return publicOrigin ? url.origin === publicOrigin : url.host === request.get('host');
  } catch {
    return false;
  }
}

/**
 * E9.1 (Bruno, 17/11/2026): a origem recebida e a esperada no log do 403, só esquema, host e porta (nunca caminho, consulta ou
 * usuário). Sem origem válida: '(ausente)' ou '(inválida)'. Na homologação, a troca do IP da estação aparece aqui.
 */
export function originDiagnostics(request, publicOrigin) {
  const source = request.get('origin') ?? request.get('referer');
  let received = '(ausente)';
  if (source) {
    try {
      received = new URL(source).origin;
    } catch {
      received = '(inválida)';
    }
  }

  const host = request.get('host');
  return { origemRecebida: received, origemEsperada: publicOrigin ?? (host ? `(mesmo host: ${host})` : '(sem host)') };
}

/**
 * @param {{ service: { login(input: object): Promise<{ userId: string, sessionVersion: number }> },
 *           sessions: ReturnType<typeof import('../adapters/auth/jwt-sessions.js').createJwtSessions>,
 *           sessionState: { getSessionState(userId: string): Promise<{ active: boolean, sessionVersion: number }|null>,
 *                           bumpSessionVersion(userId: string): Promise<void> },
 *           describeUser: (userId: string) => Promise<object|null>, logger: object, publicOrigin?: string|null,
 *           accountService?: object|null, passwordClock?: () => Date }} deps
 *   accountService: troca de senha (sem "esqueci a senha" por e-mail, DA-29). passwordClock: relógio das regras de senha.
 */
export function createAuthMiddleware({
  service,
  sessions,
  sessionState,
  describeUser,
  logger,
  publicOrigin = null,
  accountService = null,
  passwordClock = () => new Date(),
  recoveryNotices = null,
}) {
  const setSession = (response, session) => response.append('Set-Cookie', sessionCookie(sessions.issue(session), sessions.ttlSeconds));
  const clearSession = (response) => response.append('Set-Cookie', sessionCookie('', 0));

  /**
   * Lê a sessão do cookie e a confere no banco: usuário existente, ativo e com a mesma versão de sessão.
   * Válida → response.locals.identity. Inválida → sem identidade e cookie limpo. Renovação só em chamadas de API.
   */
  async function readSession(request, response) {
    const session = sessions.verify(parseCookies(request.get('cookie'))[SESSION_COOKIE]);
    if (!session) {
      return;
    }

    const state = await sessionState.getSessionState(session.userId);
    if (!state || state.active !== true || state.sessionVersion !== session.sessionVersion) {
      clearSession(response);
      return;
    }

    // login lido do banco junto com a sessão (nunca do navegador): a trilha grava quem alterou (F37).
    // b5: a pessoa precisa trocar a senha (provisória ou 90 dias)? Vem do banco a cada requisição.
    response.locals.sessionAuthTime = session.authTime; // revisão da E0 (B2): a troca de senha não reinicia o limite absoluto
    response.locals.identity = {
      userId: session.userId,
      login: state.login ?? null,
      passwordChange: passwordChangeReason(state, passwordClock()),
    };
    if (response.locals.path.startsWith('/api/') && sessions.shouldRenew(session)) {
      setSession(response, session);
    }
  }

  async function login(request, response) {
    if (!request.is('application/json')) {
      sendJson(response, 415, { error: 'Envie os dados em JSON.' });
      return;
    }

    try {
      await new Promise((resolve, reject) => parseJsonBody(request, response, (error) => (error ? reject(error) : resolve())));
    } catch {
      sendJson(response, 400, { error: 'Requisição inválida.' });
      return;
    }

    const { login: userLogin, password } = request.body ?? {};
    // request.ip: IP do cliente; atrás do proxy reverso, vem do X-Forwarded-For só se o proxy for confiável (trust proxy).
    // E9 (revisão técnica de 07/11/2026, 2.5 e 3.10): o IP vai no log das falhas — para investigar tentativas e para conferir
    // no ambiente se cada máquina chega com o seu IP (se todos chegam com o mesmo, PULSO_LOGIN_LIMITE_POR_IP=0). Nunca o
    // login digitado nem a senha.
    const ip = request.ip ?? 'desconhecido';
    try {
      const { userId, sessionVersion } = await service.login({ login: userLogin, password, clientKey: ip });
      setSession(response, { userId, sessionVersion });
      logger.info('Login realizado.', { userId, correlationId: response.locals.correlationId });
      response.status(204).end();
    } catch (error) {
      if (error instanceof TooManyAttemptsError) {
        logger.warn('Login em espera por excesso de tentativas.', {
          ip,
          esperaSegundos: error.retryAfterSeconds ?? 60,
          correlationId: response.locals.correlationId,
        });
        response.set('Retry-After', String(error.retryAfterSeconds ?? 60)); // segundos até liberar
        sendJson(response, 429, { error: error.message });
      } else if (error instanceof ProvisionalPasswordExpiredError) {
        logger.info('Login recusado: senha provisória vencida.', { ip, correlationId: response.locals.correlationId });
        sendJson(response, 401, { error: error.message, codigo: 'provisoria-vencida' });
      } else if (error instanceof AuthenticationError) {
        logger.info('Login recusado.', { ip, correlationId: response.locals.correlationId });
        sendJson(response, 401, { error: error.message });
      } else {
        throw error;
      }
    }
  }

  /** E9.0.1 (DA-79) e E9.1 (DA-80): a pessoa confirma que viu o aviso do comando do servidor; só o próprio aviso, uma vez. */
  async function acknowledgeNotice(response, id) {
    const identity = response.locals.identity;
    if (!identity) {
      sendJson(response, 401, { error: 'Sessão expirada ou inexistente. Faça login.' });
      return;
    }

    if (!(await recoveryNotices.markRecoveryNoticeSeen(id, identity.userId, passwordClock().toISOString()))) {
      sendJson(response, 404, { error: 'Aviso não encontrado.' });
      return;
    }

    logger.info('Aviso do comando do servidor confirmado.', { userId: identity.userId, correlationId: response.locals.correlationId });
    response.status(204).end();
  }

  async function me(response) {
    const identity = response.locals.identity;
    const user = identity ? await describeUser(identity.userId) : null;
    if (!user) {
      sendJson(response, 401, { error: 'Sessão expirada ou inexistente. Faça login.' });
      return;
    }

    sendJson(response, 200, { ...user, trocaDeSenha: identity.passwordChange ?? null });
  }

  /** Corpo JSON das rotas de senha (null = já respondeu com erro). */
  async function readJson(request, response) {
    if (!request.is('application/json')) {
      sendJson(response, 415, { error: 'Envie os dados em JSON.' });
      return null;
    }

    try {
      await new Promise((resolve, reject) => parseJsonBody(request, response, (error) => (error ? reject(error) : resolve())));
    } catch {
      sendJson(response, 400, { error: 'Requisição inválida.' });
      return null;
    }

    const body = request.body;
    if (body === null || typeof body !== 'object' || Array.isArray(body)) {
      sendJson(response, 400, { error: 'Requisição inválida.' });
      return null;
    }

    return body;
  }

  /** Erros das rotas de senha: validação (todos de uma vez, sem eco da senha) e limite de tentativas. */
  function passwordError(error, response) {
    if (error instanceof ValidationError) {
      const erros = (error.details.errors ?? [{ field: error.details.field, message: error.message }]).map((item) => ({
        campo: item.field ?? null,
        mensagem: item.message,
      }));
      sendJson(response, 400, { error: error.message, campo: error.details.field ?? null, codigo: error.code, erros });
    } else if (error instanceof TooManyAttemptsError) {
      response.set('Retry-After', String(error.retryAfterSeconds ?? 60));
      sendJson(response, 429, { error: error.message });
    } else {
      throw error;
    }
  }

  /** POST /api/senha — troca pela própria pessoa (exige a senha atual); reemite a sessão com a versão nova. */
  async function changePassword(request, response) {
    const identity = response.locals.identity;
    if (!identity) {
      sendJson(response, 401, { error: 'Sessão expirada ou inexistente. Faça login.' });
      return;
    }

    const body = await readJson(request, response);
    if (!body) return;
    try {
      await accountService.changePassword(identity, {
        current: body.senhaAtual,
        next: body.novaSenha,
        correlationId: response.locals.correlationId,
      });
    } catch (error) {
      passwordError(error, response);
      return;
    }

    const state = await sessionState.getSessionState(identity.userId);
    setSession(response, { userId: identity.userId, sessionVersion: state.sessionVersion, authTime: response.locals.sessionAuthTime });
    logger.info('Senha trocada.', { userId: identity.userId, correlationId: response.locals.correlationId });
    response.status(204).end();
  }

  return async function authMiddleware(request, response, next) {
    await readSession(request, response);
    const { path } = response.locals;
    const unsafe = request.method !== 'GET' && request.method !== 'HEAD';

    if (unsafe && !isSameOrigin(request, publicOrigin)) {
      logger.warn('Origem da requisição não permitida.', {
        ...originDiagnostics(request, publicOrigin),
        method: request.method,
        path,
        correlationId: response.locals.correlationId,
      });
      sendJson(response, 403, { error: 'Origem da requisição não permitida.' });
      return;
    }

    // b5: senha provisória ou vencida — nada além de trocar a senha, ver /me e sair (não dá para navegar antes de trocar).
    const reason = response.locals.identity?.passwordChange;
    if (reason && path.startsWith('/api/') && !ALLOWED_DURING_PASSWORD_CHANGE.has(path)) {
      sendJson(response, 403, { error: 'Troque a sua senha para continuar.', codigo: 'troca-de-senha', motivo: reason });
      return;
    }

    if (path === '/api/login' && request.method === 'POST') {
      await login(request, response);
    } else if (path === '/api/logout' && request.method === 'POST') {
      // Invalida TODAS as sessões do usuário (inclusive um token copiado), não só o cookie deste navegador.
      if (response.locals.identity) {
        await sessionState.bumpSessionVersion(response.locals.identity.userId);
      }

      clearSession(response);
      response.status(204).end();
    } else if (path === '/api/usuarios/me' && (request.method === 'GET' || request.method === 'HEAD')) {
      await me(response);
    } else if (accountService && path === '/api/senha' && request.method === 'POST') {
      await changePassword(request, response);
    } else if (recoveryNotices && request.method === 'POST' && NOTICE_SEEN.test(path)) {
      await acknowledgeNotice(response, NOTICE_SEEN.exec(path)[1]);
    } else {
      next();
    }
  };
}
