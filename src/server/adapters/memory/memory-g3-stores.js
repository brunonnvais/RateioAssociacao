// Repositórios em memória da E2 (cadastros do G3), para os testes rápidos. Mesmo contrato do repositório Prisma
// (adapters/prisma/prisma-g3-stores.js), exercitado no MySQL pelos testes de integração da E2.
import { transactional } from './memory-transaction.js';
import { ConcurrencyError } from '../../core/shared/errors.js';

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

/** Entradas do mês do G3: o cabeçalho do mês (com a versão) e as seções, cada uma substituída inteira. */
export function createMemoryG3EntriesStore() {
  const months = new Map();
  const sections = { espelho: new Map(), custos: new Map(), relogios: new Map(), consumos: new Map(), camaras: new Map() };
  return Object.freeze({
    ...transactional([months, ...Object.values(sections)]),
    async getMonth(mes) {
      return months.has(mes) ? copy(months.get(mes)) : null;
    },
    async saveMonth(header, expectedVersion) {
      if (expectedVersion === null ? months.has(header.mes) : months.get(header.mes)?.version !== expectedVersion) {
        throw new ConcurrencyError();
      }

      months.set(header.mes, copy(header));
    },
    async listSection(section, mes) {
      return copy(sections[section].get(mes) ?? []);
    },
    async replaceSection(section, mes, rows) {
      sections[section].set(mes, copy(rows));
    },
  });
}
