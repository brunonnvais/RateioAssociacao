// API de usuários (ADMIN; base: PeopleFlow b5). Nenhuma regra aqui.
// - GET  /api/usuarios?(grid)                          lista
// - GET  /api/usuarios/perfis                          perfis ativos para escolher ao criar
// - POST /api/usuarios { email, perfis: [id] }         criar (vira pedido: 202)
// - GET  /api/usuarios/:id                             detalhe
// - PUT  /api/usuarios/:id/situacao { ativo }          inativar/reativar (vira pedido: 202)
// - POST /api/usuarios/:id/senha-provisoria            DA-39: gera a senha provisória e a devolve UMA vez (direto, com trilha)
import express from 'express';
import { AccessDeniedError, ConcurrencyError, NotFoundError, PendingDecisionError, ValidationError } from '../core/shared/errors.js';
import { sendApprovalOutcome } from './approval-responses.js';

const JSON_TYPE = 'application/json; charset=utf-8';
const sendJson = (response, status, body) => response.status(status).type(JSON_TYPE).end(JSON.stringify(body));
const parseJsonBody = express.json({ inflate: false, limit: '10kb', strict: true, type: 'application/json' });
const ID_PATTERN = /^[A-Za-z0-9-]{1,64}$/;
const FIELDS = Object.freeze({ email: 'email', perfis: 'perfis', usuario: 'usuario' });

class UnsupportedMediaError extends Error {}

const toApiColumn = (column) => ({
  chave: column.key,
  rotulo: column.label,
  tipo: { text: 'texto', date: 'data', list: 'lista' }[column.type],
  classificavel: column.sortable,
  filtro: column.filter,
  pesquisavel: column.searchable,
  principal: column.principal,
  ...(column.options ? { opcoes: column.options.map((option) => ({ valor: option.value, rotulo: option.label })) } : {}),
});

/** @param {{ userService: object, authorizer: object, logger: object }} deps */
export function createUserRoutes({ userService, authorizer, logger }) {
  function handleError(error, response) {
    if (sendApprovalOutcome(error, response)) return;
    if (error instanceof UnsupportedMediaError) {
      sendJson(response, 415, { error: 'Envie os dados em JSON.' });
    } else if (error instanceof ValidationError) {
      const erros = (error.details.errors ?? [{ field: error.details.field, message: error.message }]).map((item) => ({
        campo: FIELDS[item.field] ?? item.field ?? null,
        mensagem: item.message,
      }));
      sendJson(response, 400, {
        error: error.message,
        campo: FIELDS[error.details.field] ?? error.details.field ?? null,
        codigo: error.code,
        erros,
      });
    } else if (error instanceof AccessDeniedError) {
      sendJson(response, 403, { error: error.message });
    } else if (error instanceof NotFoundError) {
      sendJson(response, 404, { error: 'Usuário não encontrado.' });
    } else if (error instanceof ConcurrencyError) {
      sendJson(response, 409, { error: error.message, codigo: 'conflito' });
    } else if (error instanceof PendingDecisionError) {
      sendJson(response, 503, { error: error.message, pergunta: error.details.question ?? null });
    } else {
      throw error;
    }
  }

  async function readBody(request, response) {
    if (!request.is('application/json')) throw new UnsupportedMediaError();
    try {
      await new Promise((resolve, reject) => parseJsonBody(request, response, (error) => (error ? reject(error) : resolve())));
    } catch {
      throw new ValidationError('invalid-body', 'Requisição inválida.');
    }

    const body = request.body;
    if (body === null || typeof body !== 'object' || Array.isArray(body)) throw new ValidationError('invalid-body', 'Requisição inválida.');
    return body;
  }

  function onlyFields(body, allowed) {
    for (const key of Object.keys(body)) {
      if (!allowed.includes(key)) throw new ValidationError('unknown-field', 'Campo inválido.', { field: key });
    }
  }

  async function list(request, response, identity) {
    const result = await userService.list(identity, new URL(request.originalUrl, 'http://localhost').searchParams);
    sendJson(response, 200, {
      colunas: result.columns.map(toApiColumn),
      itens: result.rows,
      pagina: result.page,
      tamanho: result.pageSize,
      total: result.total,
      ordem: { coluna: result.sort.key, direcao: result.sort.direction },
      podeExportar: false,
      podeCriar: result.canCreate,
    });
  }

  async function profiles(_request, response, identity) {
    const items = await userService.profileOptions(identity);
    sendJson(response, 200, { itens: items.map((profile) => ({ id: profile.id, codigo: profile.code, nome: profile.name })) });
  }

  async function detail(_request, response, identity, id) {
    const result = await userService.get(identity, id);
    sendJson(response, 200, {
      id: result.user.id,
      email: result.login,
      ativo: result.user.active === true,
      senha: { final: 'definitiva', temporary: 'provisoria', none: 'sem-senha' }[result.password],
      perfis: result.profiles.map((profile) => ({ id: profile.id, codigo: profile.code, nome: profile.name })),
      podeEditar: result.canEdit,
      podeGerarSenha: result.canIssuePassword,
    });
  }

  /** DA-39: a senha provisória vai só nesta resposta (a tela mostra uma vez); nunca no log nem na trilha. */
  async function issuePassword(request, response, identity, id) {
    // E9 (revisão de 07/11/2026, 1.1): quem gera confirma a própria senha (no corpo; nunca no log).
    const body = await readBody(request, response);
    onlyFields(body, ['senhaAtual']);
    const result = await userService.issueTemporaryPassword(identity, id, response.locals.correlationId, { senhaAtual: body.senhaAtual });
    logger.info('Usuários: senha provisória gerada.', { userId: identity.userId, para: id, correlationId: response.locals.correlationId });
    sendJson(response, 200, { email: result.login, senhaProvisoria: result.temporaryPassword, validade: result.expiresAt });
  }

  async function recentIssuances(_request, response, identity) {
    sendJson(response, 200, { itens: await userService.recentIssuances(identity) });
  }

  async function create(request, response, identity) {
    const body = await readBody(request, response);
    onlyFields(body, ['email', 'perfis']);
    await userService.create(identity, { email: body.email, profileIds: body.perfis }, response.locals.correlationId);
    sendJson(response, 200, { semMudanca: true });
  }

  async function setActive(request, response, identity, id) {
    const body = await readBody(request, response);
    onlyFields(body, ['ativo']);
    if (typeof body.ativo !== 'boolean')
      throw new ValidationError('invalid-active', 'Informe se o usuário fica ativo.', { field: 'ativo' });
    await userService.setActive(identity, id, body.ativo, response.locals.correlationId);
    sendJson(response, 200, { semMudanca: true });
  }

  /** [handler, id, módulo, ação] — permissão conferida antes de ler o corpo. */
  function match(method, path) {
    const read = method === 'GET' || method === 'HEAD';
    if (path === '/api/usuarios')
      return read ? [list, null, 'users', 'view'] : method === 'POST' ? [create, null, 'users', 'create'] : null;
    if (path === '/api/usuarios/perfis') return read ? [profiles, null, 'users', 'create'] : null;
    // E9 (revisão de 07/11/2026, 1.1): o aviso aos administradores (senhas provisórias geradas nos últimos dias).
    if (path === '/api/usuarios/senhas-provisorias-recentes') return read ? [recentIssuances, null, 'users', 'edit'] : null;
    const parts = path.split('/'); // ['', 'api', 'usuarios', id, sub?]
    if (parts.length < 4 || parts.length > 5 || parts[1] !== 'api' || parts[2] !== 'usuarios' || !ID_PATTERN.test(parts[3])) return null;
    if (parts[3] === 'me') return null; // /api/usuarios/me é do login
    if (parts.length === 4) return read ? [detail, parts[3], 'users', 'view'] : null;
    if (parts[4] === 'situacao' && method === 'PUT') return [setActive, parts[3], 'users', 'edit'];
    if (parts[4] === 'senha-provisoria' && method === 'POST') return [issuePassword, parts[3], 'users', 'edit'];
    return null;
  }

  return async function userRoutes(request, response, next) {
    const route = match(request.method, response.locals.path);
    if (!route) {
      next();
      return;
    }

    const identity = response.locals.identity;
    if (!identity) {
      sendJson(response, 401, { error: 'Sessão expirada ou inexistente. Faça login.' });
      return;
    }

    try {
      const [handler, id, module, action] = route;
      await authorizer.ensure(identity, module, action);
      await handler(request, response, identity, id);
    } catch (error) {
      handleError(error, response);
    }
  };
}
