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
