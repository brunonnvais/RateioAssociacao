// Repositórios em memória da E2 (cadastros do G3), para os testes rápidos. Mesmo contrato do repositório Prisma
// (adapters/prisma/prisma-g3-stores.js), exercitado no MySQL pelos testes de integração da E2.
import { transactional } from './memory-transaction.js';
import { ConcurrencyError } from '../../core/shared/errors.js';

const copy = (value) => structuredClone(value);

/** Linhas do espelho, categorias de custo e relógios: uma linha por vigência (DA-49), por tipo. */
export function createMemoryG3SetupStore() {
  const byKind = { linha: new Map(), categoria: new Map(), relogio: new Map(), area: new Map(), modelo: new Map() };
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

/** Cálculos gravados (versão por mês e rateio, com as linhas) e as fotos do fechamento (DA-49). */
export function createMemoryG3CalcStore() {
  const calcs = new Map();
  const lines = new Map();
  const snapshots = new Map();
  // Empate na ordem (ex.: duas fotos no mesmo instante, com o relógio fixo dos testes): vale a gravada por último.
  const latest = (map, mes, rateio, order) =>
    [...map.values()]
      .map((item, index) => ({ item, index }))
      .filter(({ item }) => item.mes === mes && item.rateio === rateio)
      .sort((a, b) => order(a.item, b.item) || b.index - a.index)[0]?.item ?? null;
  return Object.freeze({
    ...transactional([calcs, lines, snapshots]),
    async latestCalc(mes, rateio) {
      const found = latest(calcs, mes, rateio, (a, b) => b.versao - a.versao);
      if (!found) return null;
      const calc = copy(found);
      delete calc.entradas; // como o Prisma: as entradas ficam fora da leitura do último cálculo
      return calc;
    },
    async insertCalc(calc, rows) {
      if ([...calcs.values()].some((c) => c.mes === calc.mes && c.rateio === calc.rateio && c.versao === calc.versao)) {
        throw new ConcurrencyError();
      }

      calcs.set(calc.id, copy(calc));
      for (const row of rows) lines.set(row.id, copy({ ...row, calculoId: calc.id }));
    },
    async listCalcLines(calculoId) {
      return [...lines.values()].filter((row) => row.calculoId === calculoId).map(copy);
    },
    async latestSnapshot(mes, rateio) {
      return copy(latest(snapshots, mes, rateio, (a, b) => b.criadoEm.localeCompare(a.criadoEm)));
    },
    async insertSnapshot(snapshot) {
      snapshots.set(snapshot.id, copy(snapshot));
    },
  });
}
