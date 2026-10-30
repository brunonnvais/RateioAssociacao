// Repositório em memória da E4 (lançamentos do ABL), para os testes rápidos. Mesmo contrato do Prisma
// (adapters/prisma/prisma-abl-stores.js). As áreas e os modelos usam o repositório de cadastros com vigência (por tipo).
import { transactional } from './memory-transaction.js';
import { ConcurrencyError } from '../../core/shared/errors.js';

const copy = (value) => structuredClone(value);

/** Lançamentos com os participantes; número único por ano; versão otimista. */
export function createMemoryAblStore() {
  const rows = new Map();
  return Object.freeze({
    ...transactional([rows]),
    async listByMonth(mes) {
      return [...rows.values()]
        .filter((l) => l.mes === mes)
        .sort((a, b) => a.sequencia - b.sequencia)
        .map(copy);
    },
    async get(id) {
      return rows.has(id) ? copy(rows.get(id)) : null;
    },
    async lastSequence(ano) {
      return Math.max(0, ...[...rows.values()].filter((l) => l.ano === ano).map((l) => l.sequencia));
    },
    async insert(lanc, participantes) {
      if ([...rows.values()].some((l) => l.ano === lanc.ano && l.sequencia === lanc.sequencia)) throw new ConcurrencyError();
      rows.set(lanc.id, copy({ motivoExclusao: null, excluidoEm: null, excluidoPor: null, ...lanc, participantes }));
    },
    async update(lanc, participantes, expectedVersao) {
      if (rows.get(lanc.id)?.versao !== expectedVersao) throw new ConcurrencyError();
      rows.set(lanc.id, copy({ ...lanc, participantes }));
    },
  });
}
