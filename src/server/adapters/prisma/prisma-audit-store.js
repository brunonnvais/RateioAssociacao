// Porta da trilha de auditoria (F37) sobre Prisma/MySQL. Append-only: só append e list (UPDATE/DELETE bloqueados por trigger).
// Registro canônico com antes/depois reais. Proteção em repouso (criptografia) é [PENDENTE — PADRÃO DA CASA].
import { deepFreeze } from '../../core/shared/values.js';

const toEntry = (row) =>
  deepFreeze({
    id: row.id,
    occurredAt: row.occurredAt.toISOString(),
    actorUserId: row.actorUserId,
    operation: row.operation,
    entityType: row.entityType,
    entityId: row.entityId,
    before: row.before ?? null,
    after: row.after ?? null,
    sensitiveFields: row.sensitiveFields,
    correlationId: row.correlationId,
    context: row.context,
  });

/** @param {{ db: () => import('@prisma/client').PrismaClient }} context */
export function createPrismaAuditStore({ db }) {
  return Object.freeze({
    async append(entry) {
      await db().auditEntry.create({
        data: {
          id: entry.id,
          occurredAt: new Date(entry.occurredAt),
          actorUserId: entry.actorUserId,
          operation: entry.operation,
          entityType: entry.entityType,
          entityId: entry.entityId,
          // Prisma: JSON nulo de coluna anulável precisa de Prisma.DbNull; null vira ausência de valor.
          before: entry.before ?? undefined,
          after: entry.after ?? undefined,
          sensitiveFields: entry.sensitiveFields,
          correlationId: entry.correlationId,
          context: entry.context,
        },
      });
    },

    /** @param {{ entityType?: string, entityId?: string, correlationId?: string }} filter */
    async list({ entityType, entityId, correlationId } = {}) {
      const rows = await db().auditEntry.findMany({ where: { entityType, entityId, correlationId }, orderBy: { seq: 'asc' } });
      return rows.map(toEntry);
    },

    /** F37: trilha de UM registro, da mais recente para a mais antiga (seq decrescente), paginada pelo índice (entidade). */
    async listPage({ entityType, entityId, offset = 0, limit = 20 }) {
      const where = { entityType, entityId: String(entityId) };
      const [total, rows] = await Promise.all([
        db().auditEntry.count({ where }),
        db().auditEntry.findMany({ where, orderBy: { seq: 'desc' }, skip: offset, take: limit }),
      ]);
      return { total, entries: rows.map(toEntry) };
    },
  });
}
