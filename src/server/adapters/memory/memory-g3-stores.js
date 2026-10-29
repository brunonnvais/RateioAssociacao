// Repositórios em memória da E2 (cadastros do G3), para os testes rápidos. Mesmo contrato do repositório Prisma
// (adapters/prisma/prisma-g3-stores.js), exercitado no MySQL pelos testes de integração da E2.
import { transactional } from './memory-transaction.js';

const copy = (value) => structuredClone(value);

/** Linhas do espelho, categorias de custo e relógios: uma linha por vigência (DA-49), por tipo. */
export function createMemoryG3SetupStore() {
  const byKind = { linha: new Map(), categoria: new Map(), relogio: new Map() };
  return Object.freeze({
    ...transactional(Object.values(byKind)),
    async listVigencias(kind) {
      return [...byKind[kind].values()].map(copy);
    },
    async insertVigencia(kind, row) {
      byKind[kind].set(row.id, copy({ canceladaEm: null, canceladaPor: null, motivoCancelamento: null, ...row }));
    },
    async closeVigencia(kind, id, fim) {
      byKind[kind].get(id).fim = fim;
    },
    async cancelVigencia(kind, id, { canceladaEm, canceladaPor, motivoCancelamento }) {
      Object.assign(byKind[kind].get(id), { situacao: 'CANCELADA', canceladaEm, canceladaPor, motivoCancelamento });
    },
  });
}
