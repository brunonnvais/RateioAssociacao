// Repositórios em memória da E5 (entradas do mês do gerador e do lixo), para os testes rápidos. Mesmo contrato do Prisma
// (adapters/prisma/prisma-e5-stores.js).
import { transactional } from './memory-transaction.js';
import { ConcurrencyError } from '../../core/shared/errors.js';

const copy = (value) => structuredClone(value);

/** Cabeçalho do mês com versão otimista (e os campos do mês); a lista de linhas, substituída inteira. */
function monthStore(listName) {
  const months = new Map();
  const lists = new Map();
  return Object.freeze({
    ...transactional([months, lists]),
    async getMonth(mes) {
      return months.has(mes) ? copy(months.get(mes)) : null;
    },
    async saveMonth(header, expectedVersion) {
      if (expectedVersion === null ? months.has(header.mes) : months.get(header.mes)?.version !== expectedVersion) {
        throw new ConcurrencyError();
      }

      months.set(header.mes, copy(header));
    },
    ...(listName
      ? {
          async listRows(mes) {
            return copy(lists.get(mes) ?? []);
          },
          async replaceRows(mes, rows) {
            lists.set(mes, copy(rows));
          },
        }
      : {}),
  });
}

/** Gerador: cabeçalho (observação) e as ocorrências do mês. */
export const createMemoryGeradorEntriesStore = () => monthStore('ocorrencias');

/** Lixo: cabeçalho com lixo G1/G2, lixo G3, CADRI e observação. */
export const createMemoryLixoEntriesStore = () => monthStore(null);

/** E6: documentos emitidos (o conteúdo é um Buffer; a lista não o devolve). */
export function createMemoryDocumentStore() {
  const docs = new Map();
  const strip = ({ conteudo: _conteudo, ...rest }) => rest;
  return Object.freeze({
    ...transactional([docs]),
    async insert(doc) {
      for (const other of docs.values()) {
        if (doc.numero && other.numero === doc.numero && other.versao === doc.versao) throw new ConcurrencyError();
      }

      docs.set(doc.id, { ...doc, conteudo: Buffer.from(doc.conteudo) });
    },
    async get(id) {
      const doc = docs.get(id);
      return doc ? { ...doc, conteudo: Buffer.from(doc.conteudo) } : null;
    },
    async list({ mes, rateio }) {
      return [...docs.values()].filter((d) => d.mes === mes && (!rateio || d.rateio === rateio)).map((d) => copy(strip(d)));
    },
    async lastSequence(ano) {
      return Math.max(0, ...[...docs.values()].filter((d) => d.ano === ano).map((d) => d.sequencia ?? 0));
    },
    async markSubstituted(id) {
      const doc = docs.get(id);
      if (!doc || doc.situacao !== 'VIGENTE') throw new ConcurrencyError();
      docs.set(id, { ...doc, situacao: 'SUBSTITUIDO' });
    },
  });
}
