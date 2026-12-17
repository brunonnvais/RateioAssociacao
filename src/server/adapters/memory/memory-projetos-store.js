// Repositório em memória dos projetos (NSI-36), para os testes rápidos. Mesmo contrato do Prisma
// (adapters/prisma/prisma-projetos-store.js): versão otimista na alteração.
import { transactional } from './memory-transaction.js';
import { ConcurrencyError } from '../../core/shared/errors.js';

const copy = (value) => structuredClone(value);

export function createMemoryProjetosStore() {
  const rows = new Map();
  return Object.freeze({
    ...transactional([rows]),
    async list() {
      return [...rows.values()].map(copy);
    },
    async get(id) {
      return rows.has(id) ? copy(rows.get(id)) : null;
    },
    async create(projeto) {
      if (rows.has(projeto.id)) throw new ConcurrencyError();
      rows.set(projeto.id, copy(projeto));
    },
    async update(projeto, expectedVersion) {
      if (rows.get(projeto.id)?.versao !== expectedVersion) throw new ConcurrencyError();
      rows.set(projeto.id, copy(projeto));
    },
  });
}
