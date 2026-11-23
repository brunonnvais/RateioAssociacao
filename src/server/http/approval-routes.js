// API da fila de aprovação (base: PeopleFlow b1). Nenhuma regra aqui: quem pode decidir, quem gerou não aprova, motivo da
// reprovação e reaplicação ficam no núcleo (approval-service).
// - GET  /api/aprovacoes/decidir?(grid)    "Para eu decidir";  /api/aprovacoes/minhas?(grid)  "Minhas solicitações"
// - GET  /api/aprovacoes/decidir/exportar.csv, /api/aprovacoes/minhas/exportar.csv   CSV
// - GET  /api/aprovacoes/:id                       detalhe (de → para, etapas, o que esta pessoa pode fazer)
// - POST /api/aprovacoes/:id/decisao { decisao: aprovar|reprovar, motivo?, versao }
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
import {
  SENSITIVE_ENTITIES,
  presentChangesFor,
  presentEvents,
  presentSteps,
  statusLabel,
  operationLabelOf,
} from '../core/approvals/approval-presenter.js';
import { formatDateTime } from '../core/audit/entity-history.js';
import { sendCsv } from './csv-response.js';
import { sendApprovalOutcome } from './approval-responses.js';

const JSON_TYPE = 'application/json; charset=utf-8';
const sendJson = (response, status, body) => response.status(status).type(JSON_TYPE).end(JSON.stringify(body));
const parseJsonBody = express.json({ inflate: false, limit: '10kb', strict: true, type: 'application/json' });
const ID_PATTERN = /^[A-Za-z0-9-]{1,64}$/;
const DECISIONS = Object.freeze({ aprovar: 'approve', reprovar: 'reject' });
const STATUS_KEYS = Object.freeze({ pending: 'pendente', approved: 'aprovada', rejected: 'reprovada' });

class UnsupportedMediaError extends Error {}

const toApiColumn = (column) => ({
  chave: column.key,
  rotulo: column.label,
  tipo: { text: 'texto', date: 'data', list: 'lista' }[column.type],
  classificavel: column.sortable,
  filtro: column.filter,
  pesquisavel: column.searchable,
  principal: column.principal,
  secundaria: column.secondary === true,
  ...(column.options
    ? {
        opcoes: column.options.map((option) => ({
          valor: option.value,
          rotulo: option.label,
          ...(option.tone ? { tom: option.tone } : {}),
        })),
      }
    : {}),
});

/** @param {{ approvals: object, listService: object, logger: object }} deps */
export function createApprovalRoutes({ approvals, listService, logger, authorizer }) {
  /** Quem está vendo pode ver o dado pessoal do pedido? (só pedidos listados em SENSITIVE_ENTITIES) */
  const canSeeSensitive = async (identity, request) => {
    const needed = SENSITIVE_ENTITIES[request.entityType];
    return needed ? authorizer.can(identity, needed.module, needed.action) : true;
  };

  function handleError(error, response) {
    if (sendApprovalOutcome(error, response)) return;
    if (error instanceof UnsupportedMediaError) {
      sendJson(response, 415, { error: 'Envie os dados em JSON.' });
    } else if (error instanceof ValidationError) {
      const erros = [{ campo: error.details.field ?? null, mensagem: error.message }];
      sendJson(response, 400, { error: error.message, campo: error.details.field ?? null, codigo: error.code, erros });
    } else if (error instanceof AccessDeniedError) {
      sendJson(response, 403, { error: error.message });
    } else if (error instanceof NotFoundError) {
      sendJson(response, 404, { error: 'Pedido não encontrado.' });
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

  function readVersion(body, { allowZero = false } = {}) {
    const min = allowZero ? 0 : 1;
    if (!Number.isInteger(body.versao) || body.versao < min) {
      throw new ValidationError('invalid-version', 'Versão ausente ou inválida. Recarregue e tente novamente.', { field: 'versao' });
    }

    return body.versao;
  }

  const gridParams = (request) => new URL(request.originalUrl, 'http://localhost').searchParams;

  async function list(request, response, identity, which) {
    const params = gridParams(request);
    const result = await listService.list(identity, which, params);
    sendJson(response, 200, {
      colunas: result.columns.map(toApiColumn),
      itens: result.rows,
      pagina: result.page,
      tamanho: result.pageSize,
      total: result.total,
      ordem: { coluna: result.sort.key, direcao: result.sort.direction },
      podeExportar: true,
    });
  }

  async function exportCsv(request, response, identity, which) {
    await sendCsv(response, await listService.exportCsv(identity, which, gridParams(request)), {
      logger,
      identity,
      list: `aprovacoes-${which}`,
    });
  }

  async function detailBody(identity, id) {
    const { request, canDecide, isRequester, currentStep, selfApproval } = await approvals.get(identity, id);
    return {
      id: request.id,
      oQue: request.label,
      operacao: operationLabelOf(request),
      situacao: STATUS_KEYS[request.status] ?? 'pendente',
      situacaoRotulo: statusLabel(request.status),
      pedidoPor: request.requestedByLogin ?? null,
      pedidoEm: formatDateTime(request.requestedAt),
      decididoEm: request.decidedAt ? formatDateTime(request.decidedAt) : null,
      motivo: request.reason ?? null,
      mudancas: presentChangesFor(request, await canSeeSensitive(identity, request)),
      etapas: presentSteps(request, currentStep),
      etapaAtual: currentStep >= 0 ? currentStep : null,
      eventos: presentEvents(request),
      versao: request.version,
      podeDecidir: canDecide,
      souSolicitante: isRequester,
      // E9.4.1 (DA-83): quem pediu pode decidir este pedido (autoaprovação da homologação).
      autoaprovacao: selfApproval === true && isRequester && canDecide,
      modulo: request.module,
      // Registro alterado (ou criado, depois de aprovado): a tela leva a ele (ex.: o usuário ou o perfil).
      registro: request.result?.entityId ?? request.entityId ?? null,
    };
  }

  async function detail(_request, response, identity, id) {
    sendJson(response, 200, await detailBody(identity, id));
  }

  async function decide(request, response, identity, id) {
    const body = await readBody(request, response);
    onlyFields(body, ['decisao', 'motivo', 'versao']);
    const decision = DECISIONS[body.decisao];
    if (!decision) throw new ValidationError('invalid-decision', 'Decisão inválida (aprovar ou reprovar).', { field: 'decisao' });
    const options = { version: readVersion(body), reason: body.motivo, correlationId: response.locals.correlationId };
    if (decision === 'approve') await approvals.approve(identity, id, options);
    else await approvals.reject(identity, id, options);
    logger.info('Pedido de aprovação decidido.', {
      decisao: body.decisao,
      userId: identity.userId,
      requestId: id,
      correlationId: response.locals.correlationId,
    });
    sendJson(response, 200, await detailBody(identity, id));
  }

  /** [handler, id] pelo caminho normalizado e método. */
  function match(method, path) {
    const read = method === 'GET' || method === 'HEAD';
    for (const which of ['decidir', 'minhas']) {
      if (path === `/api/aprovacoes/${which}`) return read ? [list, which] : null;
      if (path === `/api/aprovacoes/${which}/exportar.csv`) return read ? [exportCsv, which] : null;
    }

    const parts = path.split('/'); // ['', 'api', 'aprovacoes', id, 'decisao'?]
    if (parts.length < 4 || parts.length > 5 || parts[1] !== 'api' || parts[2] !== 'aprovacoes' || !ID_PATTERN.test(parts[3])) return null;
    if (parts.length === 4) return read ? [detail, parts[3]] : null;
    return method === 'POST' && parts[4] === 'decisao' ? [decide, parts[3]] : null;
  }

  return async function approvalRoutes(request, response, next) {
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
      const [handler, id] = route;
      await handler(request, response, identity, id);
    } catch (error) {
      handleError(error, response);
    }
  };
}
