// F37 — Trilha de auditoria funcional. Separada do log técnico (não usa o logger e o logger não recebe antes/depois).
//
// REGISTRO CANÔNICO: ator, instante UTC, operação, entidade, identificador, ANTES e DEPOIS com os valores reais (F37 [DEF]: "valores
// antes e depois"), correlation ID e a CLASSIFICAÇÃO dos campos sensíveis. Append-only pela aplicação. Nunca vai para o log técnico.
// A proteção em repouso (criptografia, coluna, adaptador, banco) é [PENDENTE — PADRÃO DA CASA] (mecanismo de dados, T-04).
//
// PROJEÇÃO DE LEITURA: aplicada por quem expõe a trilha (audit-query-service.js); mascara os campos sensíveis para quem não pode vê-los.
import { randomUUID } from 'node:crypto';
import { clone, deepFreeze } from '../shared/values.js';

export const MASK = '***';

/** Operações registradas. */
export const AUDIT_OPERATIONS = Object.freeze([
  'create',
  'update',
  'terminate',
  'grant',
  'revoke',
  'import',
  'add-member',
  'remove-member',
  'view', // b7: acesso a dado restrito (CPF sem máscara, salário) — Seção 11; P-105
  'purge', // b7: limpeza por retenção (LGPD, P-104)
]);

/** Copia o retrato mascarando os campos sensíveis. Não altera o original. */
export function maskSnapshot(snapshot, sensitiveFields = []) {
  if (snapshot === null || snapshot === undefined) {
    return null;
  }

  const copy = clone(snapshot);
  for (const field of sensitiveFields) {
    if (Object.hasOwn(copy, field) && copy[field] !== null && copy[field] !== undefined) {
      copy[field] = MASK;
    }
  }

  return copy;
}

/** Projeção de leitura de um registro canônico: com ou sem os valores sensíveis. */
export function projectAuditEntry(entry, { canSeeSensitive }) {
  if (canSeeSensitive) {
    return clone(entry);
  }

  return {
    ...clone(entry),
    before: maskSnapshot(entry.before, entry.sensitiveFields),
    after: maskSnapshot(entry.after, entry.sensitiveFields),
  };
}

/**
 * @param {{ store: { append(entry: object): Promise<void>, list(filter?: object): Promise<object[]> },
 *           clock?: () => Date, newId?: () => string }} deps
 */
export function createAuditTrail({ store, clock = () => new Date(), newId = randomUUID }) {
  return {
    /**
     * @param {{ actorUserId: string, operation: string, entityType: string, entityId: string,
     *           before?: object|null, after?: object|null, correlationId: string,
     *           sensitiveFields?: string[], context?: Record<string, string> }} input
     */
    async record({
      actorUserId,
      operation,
      entityType,
      entityId,
      before = null,
      after = null,
      correlationId,
      sensitiveFields = [],
      context = {},
    }) {
      if (!actorUserId || !entityType || !entityId) {
        throw new TypeError('Auditoria sem ator, entidade ou identificador.');
      }

      if (!AUDIT_OPERATIONS.includes(operation)) {
        throw new TypeError(`Operação de auditoria desconhecida: ${operation}`);
      }

      if (typeof correlationId !== 'string' || correlationId.trim() === '') {
        throw new TypeError('Auditoria sem correlation ID.');
      }

      const entry = deepFreeze({
        id: newId(),
        occurredAt: clock().toISOString(),
        actorUserId,
        operation,
        entityType,
        entityId: String(entityId),
        before: clone(before),
        after: clone(after),
        sensitiveFields: [...sensitiveFields],
        correlationId,
        context: clone(context),
      });
      await store.append(entry);
      return entry;
    },

    /** Leitura INTERNA do registro canônico, sem autorização. Para expor a alguém, use audit-query-service.js. */
    async list(filter = {}) {
      return store.list(filter);
    },
  };
}
