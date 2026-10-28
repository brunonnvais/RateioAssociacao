// [ASSUNÇÃO TÉCNICA TEMPORÁRIA] Fila de aprovação (b1) em memória (T-07). Imita o banco: UMA pendência por trava
// (pending_lock único, sem diferenciar maiúsculas) e atualização condicionada à versão.
import { transactional } from './memory-transaction.js';
import { ConcurrencyError, PendingChangeExistsError } from '../../core/shared/errors.js';
import { caseInsensitiveKey } from '../../core/shared/values.js';

export function createMemoryApprovalStore() {
  const requests = new Map();
  const copy = (value) => structuredClone(value);
  const lockOf = (request) => (request.pendingLock ? caseInsensitiveKey(request.pendingLock) : null);
  const holder = (lock, exceptId) =>
    lock ? [...requests.values()].find((other) => other.id !== exceptId && lockOf(other) === lock) : undefined;

  return Object.freeze({
    ...transactional([requests]),
    async insert(request) {
      const taken = holder(lockOf(request), request.id);
      if (taken) throw new PendingChangeExistsError(taken.id);
      requests.set(request.id, copy(request));
    },
    async get(id) {
      return requests.has(id) ? copy(requests.get(id)) : null;
    },
    async update(request, expectedVersion) {
      if (requests.get(request.id)?.version !== expectedVersion) throw new ConcurrencyError();
      const taken = holder(lockOf(request), request.id);
      if (taken) throw new PendingChangeExistsError(taken.id);
      requests.set(request.id, copy(request));
    },
    async findPendingByLock(lockKey) {
      const found = holder(caseInsensitiveKey(lockKey), null);
      return found ? copy(found) : null;
    },
    /** Mais recentes primeiro. */
    async list({ status, requestedBy } = {}) {
      return [...requests.values()]
        .filter(
          (request) =>
            (status === undefined || request.status === status) && (requestedBy === undefined || request.requestedBy === requestedBy),
        )
        .sort((a, b) => (a.requestedAt < b.requestedAt ? 1 : a.requestedAt > b.requestedAt ? -1 : 0))
        .map(copy);
    },
  });
}
