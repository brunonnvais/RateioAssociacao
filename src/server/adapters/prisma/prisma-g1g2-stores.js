// Repositório Prisma da E3: entradas do mês do G1+G2 — cabeçalho com versão otimista (g1g2_meses), custos por categoria
// (custos_mes com rateio G1G2, a mesma tabela do G3) e consumos (g1g2_consumos). Números em texto canônico.
import { randomUUID } from 'node:crypto';
import { ConcurrencyError } from '../../core/shared/errors.js';

const SECTIONS = Object.freeze({
  // DA-23: o % e a justificativa da manutenção G1/G2 só vêm quando preenchidos (os custos comuns ficam iguais, e o hash também).
  custos: {
    model: 'custoMes',
    fields: ['categoriaId', 'valor'],
    optional: ['pctManutencao', 'justificativaManutencao'],
    extra: { rateio: 'G1G2' },
  },
  consumos: { model: 'g1G2Consumo', fields: ['clienteId', 'kwh'] },
});

/** @param {{ db: () => import('@prisma/client').PrismaClient }} context */
export function createPrismaG1G2EntriesStore({ db }) {
  const pick = (row, fields) => Object.fromEntries(fields.map((field) => [field, row[field] ?? null]));
  const pickOptional = (row, optional = []) =>
    Object.fromEntries(optional.filter((field) => row[field] !== null && row[field] !== undefined).map((field) => [field, row[field]]));
  return Object.freeze({
    async getMonth(mes) {
      return db().g1G2Mes.findUnique({ where: { mes } });
    },
    async saveMonth(header, expectedVersion) {
      if (expectedVersion === null) {
        await db().g1G2Mes.create({ data: header });
        return;
      }

      const { mes, ...data } = header;
      const { count } = await db().g1G2Mes.updateMany({ where: { mes, version: expectedVersion }, data });
      if (count === 0) throw new ConcurrencyError();
    },
    async listSection(section, mes) {
      const { model, fields, optional, extra = {} } = SECTIONS[section];
      return (await db()[model].findMany({ where: { mes, ...extra }, orderBy: { ordem: 'asc' } })).map((row) => ({
        ...pick(row, fields),
        ...pickOptional(row, optional),
      }));
    },
    async replaceSection(section, mes, rows) {
      const { model, fields, optional, extra = {} } = SECTIONS[section];
      await db()[model].deleteMany({ where: { mes, ...extra } });
      if (rows.length === 0) return;
      await db()[model].createMany({
        data: rows.map((row, ordem) => ({ id: randomUUID(), mes, ...extra, ordem, ...pick(row, fields), ...pickOptional(row, optional) })),
      });
    },
  });
}
