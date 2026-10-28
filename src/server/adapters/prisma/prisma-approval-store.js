// Porta da fila de aprovação (b1) sobre Prisma/MySQL. UMA pendência por registro pelo índice único em pending_lock
// (P-92); a corrida entre dois envios vira PendingChangeExistsError. Atualização condicionada à versão.
import { Prisma } from '@prisma/client';
import { ConcurrencyError, PendingChangeExistsError } from '../../core/shared/errors.js';

const toRequest = (row) => ({
  id: row.id,
  module: row.module,
  entityType: row.entityType,
  entityId: row.entityId,
  operation: row.operation,
  lockKey: row.lockKey,
  pendingLock: row.pendingLock,
  label: row.label,
  status: row.status,
  requestedBy: row.requestedBy,
  requestedByLogin: row.requestedByLogin,
  requestedAt: row.requestedAt.toISOString(),
  decidedAt: row.decidedAt ? row.decidedAt.toISOString() : null,
  reason: row.reason,
  correlationId: row.correlationId,
  version: row.version,
  payload: row.payload,
});

const toData = (request) => ({
  module: request.module,
  entityType: request.entityType,
  entityId: request.entityId ?? null,
  operation: request.operation,
  lockKey: request.lockKey,
  pendingLock: request.pendingLock ?? null,
  label: request.label,
  status: request.status,
  requestedBy: request.requestedBy,
  requestedByLogin: request.requestedByLogin ?? null,
  requestedAt: new Date(request.requestedAt),
  decidedAt: request.decidedAt ? new Date(request.decidedAt) : null,
  reason: request.reason ?? null,
  correlationId: request.correlationId,
  version: request.version,
  payload: request.payload,
});

const isLockTaken = (error) => error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';

/** @param {{ db: () => import('@prisma/client').PrismaClient }} context */
export function createPrismaApprovalStore({ db }) {
  async function lockHolder(lockKey) {
    return lockKey ? db().approvalRequest.findUnique({ where: { pendingLock: lockKey } }) : null;
  }

  return Object.freeze({
    async insert(request) {
      try {
        await db().approvalRequest.create({ data: { id: request.id, ...toData(request) } });
      } catch (error) {
        if (isLockTaken(error)) throw new PendingChangeExistsError((await lockHolder(request.pendingLock))?.id ?? null);
        throw error;
      }
    },

    async get(id) {
      const row = await db().approvalRequest.findUnique({ where: { id } });
      return row ? toRequest(row) : null;
    },

    async update(request, expectedVersion) {
      let count;
      try {
        ({ count } = await db().approvalRequest.updateMany({ where: { id: request.id, version: expectedVersion }, data: toData(request) }));
      } catch (error) {
        if (isLockTaken(error)) throw new PendingChangeExistsError((await lockHolder(request.pendingLock))?.id ?? null);
        throw error;
      }

      if (count === 0) throw new ConcurrencyError();
    },

    async findPendingByLock(lockKey) {
      const row = await lockHolder(lockKey);
      return row ? toRequest(row) : null;
    },

    /** Mais recentes primeiro. */
    async list({ status, requestedBy } = {}) {
      const rows = await db().approvalRequest.findMany({
        where: { ...(status ? { status } : {}), ...(requestedBy ? { requestedBy } : {}) },
        orderBy: [{ requestedAt: 'desc' }, { id: 'asc' }],
      });
      return rows.map(toRequest);
    },
  });
}
