// Repositórios em memória da E2 (cadastros do G3), para os testes rápidos. Mesmo contrato do repositório Prisma
// (adapters/prisma/prisma-g3-stores.js), exercitado no MySQL pelos testes de integração da E2.
import { transactional } from './memory-transaction.js';
import { ConcurrencyError } from '../../core/shared/errors.js';

const copy = (value) => structuredClone(value);

/** Linhas do espelho, categorias de custo e relógios: list/get/save por tipo, com versão otimista. */
export function createMemoryG3SetupStore() {
  const byKind = { linha: new Map(), categoria: new Map(), relogio: new Map() };
  return Object.freeze({
    ...transactional(Object.values(byKind)),
    async list(kind) {
      return [...byKind[kind].values()].map(copy);
    },
    async get(kind, id) {
      return byKind[kind].has(id) ? copy(byKind[kind].get(id)) : null;
    },
    async save(kind, item, expectedVersion) {
      const items = byKind[kind];
      if (expectedVersion === null ? items.has(item.id) : items.get(item.id)?.version !== expectedVersion) throw new ConcurrencyError();
      items.set(item.id, copy(item));
    },
  });
}
