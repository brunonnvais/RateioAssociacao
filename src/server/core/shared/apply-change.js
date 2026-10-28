// Caminho único de escrita: portão D10 → gravação → auditoria (F37), dentro da mesma transação.
// b1: o portão da fila (approvals/approval-queue-gate.js) recebe a PROPOSTA (antes/depois, chave de bloqueio e como
// reexecutar) e devolve "enviado para aprovação" (PendingApprovalError) — nada é gravado. Quando o pedido é aprovado, o
// mesmo caso de uso roda de novo com `approval`; o portão confere e a trilha registra quem gerou (ator) e quem aprovou.

/**
 * @param {{ gate: object, audit: ReturnType<typeof import('../audit/audit-trail.js').createAuditTrail>,
 *           transaction?: (work: () => Promise<any>) => Promise<any> }} deps
 * @param {{ actorUserId: string, actorLogin?: string|null, module: string, operation: string, entityType: string, entityId: string|null,
 *           correlationId: string, batchId?: string, sensitiveFields?: string[], origin?: { kind: string, fileName?: string },
 *           proposal?: { label: string, lockKey: string, before: object|null, after: object|null, replay: { action: string, args: object } },
 *           approval?: { requestId: string } }} change
 * @param {() => Promise<{ before: object|null, after: object|null, result?: any }>} persist
 */
export async function applyChange({ gate, audit, transaction = (work) => work() }, change, persist) {
  const { actorUserId, actorLogin, module, operation, entityType, entityId, correlationId, batchId, sensitiveFields = [] } = change;
  const { proposal, approval, origin } = change;
  const { approvalRef, approvedBy } = await gate.ensureCanApplyNow({
    actorUserId,
    actorLogin,
    module,
    entityType,
    entityId,
    operation,
    correlationId,
    batchId,
    proposal,
    approval,
  });

  return transaction(async () => {
    const { before, after, result } = await persist();
    // actorLogin: o login de quem alterou NO MOMENTO da alteração (o histórico mostra o login, nunca o id; F37).
    // approvedBy: login(s) de quem aprovou o pedido (D51: quem gerou não aprova).
    const context = {
      gate: gate.kind,
      ...(actorLogin ? { actorLogin } : {}),
      ...(approvalRef ? { approvalRef } : {}),
      ...(approvedBy ? { approvedBy } : {}),
      ...(batchId ? { batchId } : {}),
      // b4: origem da gravação (ex.: "Carga inicial" com o nome do arquivo — R2 do F40), para o histórico.
      ...(origin
        ? {
            origin: origin.kind,
            ...(origin.fileName ? { fileName: origin.fileName } : {}),
            ...(origin.dataOrigin ? { dataOrigin: origin.dataOrigin } : {}),
          }
        : {}),
    };
    const recordedId = entityId ?? result?.id;
    await audit.record({
      actorUserId,
      operation,
      entityType,
      entityId: recordedId,
      before,
      after,
      correlationId,
      sensitiveFields,
      context,
    });
    return result;
  });
}
