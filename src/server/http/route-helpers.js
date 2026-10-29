// Peças comuns das rotas da E1 em diante (mesmo contrato das rotas da base): JSON com campos permitidos, respostas da fila
// (202/409), mapeamento de erros do núcleo para HTTP, colunas do grid e um despachante por caminho e método. Nenhuma regra
// de negócio aqui: autorização e validação são do núcleo; a rota só confere a permissão antes de ler o corpo.
import express from 'express';
import {
  AccessDeniedError,
  ConcurrencyError,
  NotFoundError,
  PendingDecisionError,
  StateConflictError,
  ValidationError,
} from '../core/shared/errors.js';
import { ExportTooLargeError } from '../core/grid/grid.js';
import { sendApprovalOutcome } from './approval-responses.js';

const JSON_TYPE = 'application/json; charset=utf-8';
export const sendJson = (response, status, body) => response.status(status).type(JSON_TYPE).end(JSON.stringify(body));
const parseJsonBody = express.json({ inflate: false, limit: '64kb', strict: true, type: 'application/json' });
export const ID_PATTERN = /^[A-Za-z0-9-]{1,64}$/;

class UnsupportedMediaError extends Error {}

export async function readBody(request, response, allowed) {
  if (!request.is('application/json')) throw new UnsupportedMediaError();
  try {
    await new Promise((resolve, reject) => parseJsonBody(request, response, (error) => (error ? reject(error) : resolve())));
  } catch {
    throw new ValidationError('invalid-body', 'Requisição inválida.');
  }

  const body = request.body;
  if (body === null || typeof body !== 'object' || Array.isArray(body)) throw new ValidationError('invalid-body', 'Requisição inválida.');
  for (const key of Object.keys(body)) {
    if (!allowed.includes(key)) throw new ValidationError('unknown-field', 'Campo inválido.', { field: key });
  }

  return body;
}

export function readVersion(body) {
  if (!Number.isInteger(body.versao) || body.versao < 1) {
    throw new ValidationError('invalid-version', 'Versão ausente ou inválida. Recarregue e tente novamente.', { field: 'versao' });
  }

  return body.versao;
}

export const gridParams = (request) => new URL(request.originalUrl, 'http://localhost').searchParams;

export const toApiColumn = (column) => ({
  chave: column.key,
  rotulo: column.label,
  tipo: { text: 'texto', date: 'data', list: 'lista' }[column.type],
  classificavel: column.sortable,
  filtro: column.filter,
  pesquisavel: column.searchable,
  principal: column.principal,
  secundaria: column.secondary === true,
  ...(column.options ? { opcoes: column.options.map((option) => ({ valor: option.value, rotulo: option.label })) } : {}),
});

export function handleError(error, response, notFoundMessage = 'Registro não encontrado.') {
  if (sendApprovalOutcome(error, response)) return;
  if (error instanceof UnsupportedMediaError) {
    sendJson(response, 415, { error: 'Envie os dados em JSON.' });
  } else if (error instanceof ValidationError) {
    const erros = (error.details.errors ?? [{ field: error.details.field, message: error.message }]).map((item) => ({
      campo: item.field ?? null,
      mensagem: item.message,
    }));
    sendJson(response, 400, { error: error.message, campo: error.details.field ?? null, codigo: error.code, erros });
  } else if (error instanceof AccessDeniedError) {
    sendJson(response, 403, { error: error.message });
  } else if (error instanceof NotFoundError) {
    sendJson(response, 404, { error: notFoundMessage });
  } else if (error instanceof ConcurrencyError) {
    sendJson(response, 409, { error: error.message, codigo: 'conflito' });
  } else if (error instanceof StateConflictError) {
    sendJson(response, 409, { error: error.message, codigo: error.code });
  } else if (error instanceof PendingDecisionError) {
    sendJson(response, 422, { error: error.message, pergunta: error.details.question ?? null });
  } else if (error instanceof ExportTooLargeError) {
    sendJson(response, 413, { error: error.message, total: error.details.total, limite: error.details.limit });
  } else {
    throw error;
  }
}

/**
 * Middleware a partir de uma tabela de rotas: [método ('GET' vale também para HEAD), regex do caminho, [módulo, ação] da
 * permissão conferida ANTES de ler o corpo (403 antes de 400), handler(request, response, identity, ...grupos da regex)].
 */
export function createRouter(routes, { authorizer, notFoundMessage }) {
  return async function router(request, response, next) {
    const { path } = response.locals;
    const method = request.method === 'HEAD' ? 'GET' : request.method;
    const route = routes.find(([verb, pattern]) => verb === method && pattern.test(path));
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
      const [, pattern, permission, handler] = route;
      if (permission) await authorizer.ensure(identity, permission[0], permission[1]);
      const groups = pattern
        .exec(path)
        .slice(1)
        .map((segment) => decodeURIComponent(segment));
      await handler(request, response, identity, ...groups);
    } catch (error) {
      handleError(error, response, notFoundMessage);
    }
  };
}
