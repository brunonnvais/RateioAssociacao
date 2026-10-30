// Repositórios em memória da E3 (entradas do mês do G1+G2), para os testes rápidos. Mesmo contrato do Prisma
// (adapters/prisma/prisma-g1g2-stores.js). Os cadastros (categorias) usam o repositório do G3 (mesma tabela, por rateio).
import { transactional } from './memory-transaction.js';
import { ConcurrencyError } from '../../core/shared/errors.js';

const copy = (value) => structuredClone(value);

/** Cabeçalho do mês (versão) e as seções custos e consumos, cada uma substituída inteira. */
export function createMemoryG1G2EntriesStore() {
  const months = new Map();
  const sections = { custos: new Map(), consumos: new Map() };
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
