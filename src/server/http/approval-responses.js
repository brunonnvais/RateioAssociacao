// b1 — Respostas HTTP comuns da fila de aprovação (D10/D51), usadas por todas as rotas que gravam.
//   202: a alteração virou pedido; nada mudou no dado ("pendente": true, número do pedido para abrir em /aprovacoes/:id).
//   409: já existe pedido pendente para o mesmo registro (P-92); o segundo espera a decisão do primeiro.
import { PendingApprovalError, PendingChangeExistsError } from '../core/shared/errors.js';

const JSON_TYPE = 'application/json; charset=utf-8';

/** Responde e devolve true se o erro for da fila; senão false (o chamador trata). */
export function sendApprovalOutcome(error, response) {
  if (error instanceof PendingApprovalError) {
    response
      .status(202)
      .type(JSON_TYPE)
      .end(JSON.stringify({ pendente: true, aprovacao: error.details.requestId, mensagem: error.message }));
    return true;
  }

  if (error instanceof PendingChangeExistsError) {
    response
      .status(409)
      .type(JSON_TYPE)
      .end(JSON.stringify({ error: error.message, codigo: 'pendente', aprovacao: error.details.requestId ?? null }));
    return true;
  }

  return false;
}
