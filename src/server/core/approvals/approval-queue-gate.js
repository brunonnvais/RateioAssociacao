// b1 — Portão D10 da fila de aprovação (substitui o portão provisório que aplicava direto). Cumpre a D10: nenhuma
// alteração é aplicada sem um pedido aprovado por outra pessoa (D51). Vale em todos os ambientes.
//   - Sem `approval`: grava o pedido na fila e lança PendingApprovalError (a API responde 202; nada muda no dado).
//   - Com `approval`: só passa se o pedido estiver sendo aplicado AGORA pela própria fila (não dá para forjar pela API);
//     devolve a referência do pedido e quem aprovou, que vão para a trilha (F37).
import { ChangeNotApprovedError, PendingApprovalError } from '../shared/errors.js';

/** @param {{ approvals: ReturnType<typeof import('./approval-service.js').createApprovalService> }} deps */
export function createApprovalQueueGate({ approvals }) {
  return Object.freeze({
    kind: 'approval-queue',
    d10Compliant: true,
    async ensureCanApplyNow(request) {
      if (request.approval) {
        if (!approvals.isExecuting(request.approval.requestId)) throw new ChangeNotApprovedError();
        return { approvalRef: request.approval.requestId, approvedBy: request.approval.approvedBy ?? null };
      }

      throw new PendingApprovalError(await approvals.submit(request), request.proposal?.pendingMessage);
    },
  });
}
