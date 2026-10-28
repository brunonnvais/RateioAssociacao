// [ASSUNÇÃO TÉCNICA TEMPORÁRIA] Porta da trilha de auditoria em memória (T-07). Removível.
// Append-only pela aplicação: só existem append e leituras; não há update nem delete.
import { RESTORE, SNAPSHOT } from './memory-transaction.js';
import { deepFreeze } from '../../core/shared/values.js';

export function createMemoryAuditStore() {
  const entries = [];

  return Object.freeze({
    // Só a transação em memória usa: o registro de uma transação desfeita nunca existiu (como no banco). Não é API da aplicação.
    [SNAPSHOT]: () => entries.length,
    [RESTORE]: (length) => {
      entries.length = length;
    },

    async append(entry) {
      entries.push(deepFreeze(structuredClone(entry)));
    },

    /** @param {{ entityType?: string, entityId?: string, correlationId?: string }} filter */
    async list({ entityType, entityId, correlationId } = {}) {
      return entries.filter(
        (entry) =>
          (entityType === undefined || entry.entityType === entityType) &&
          (entityId === undefined || entry.entityId === entityId) &&
          (correlationId === undefined || entry.correlationId === correlationId),
      );
    },

    /** F37: trilha de UM registro, da mais recente para a mais antiga, paginada (total + página). */
    async listPage({ entityType, entityId, offset = 0, limit = 20 }) {
      const all = entries.filter((entry) => entry.entityType === entityType && entry.entityId === entityId).reverse();
      return { total: all.length, entries: all.slice(offset, offset + limit) };
    },
  });
}
