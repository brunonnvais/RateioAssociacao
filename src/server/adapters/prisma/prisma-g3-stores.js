// Repositórios Prisma da E2 (cadastros do G3): linhas do espelho ENEL, categorias de custo e relógios, uma linha por vigência
// (DA-49), e as entradas do mês do G3. A concorrência dos cadastros é tratada no serviço (última vigência relida na transação,
// uma pendência por item na fila).
import { randomUUID } from 'node:crypto';
import { ConcurrencyError } from '../../core/shared/errors.js';

const MODELS = Object.freeze({ linha: 'g3LinhaEspelho', categoria: 'categoriaCusto', relogio: 'g3Relogio' });

const toRow = (row) => ({
  ...row,
  canceladaEm: row.canceladaEm ? row.canceladaEm.toISOString() : null,
  criadoEm: row.criadoEm.toISOString(),
});

/** @param {{ db: () => import('@prisma/client').PrismaClient }} context */
export function createPrismaG3SetupStore({ db }) {
  const model = (kind) => db()[MODELS[kind]];
  return Object.freeze({
    async listVigencias(kind) {
      return (await model(kind).findMany()).map(toRow);
    },
    async insertVigencia(kind, row) {
      await model(kind).create({ data: { ...row, criadoEm: new Date(row.criadoEm) } });
    },
    async closeVigencia(kind, id, fim) {
      await model(kind).update({ where: { id }, data: { fim } });
    },
    async cancelVigencia(kind, id, { canceladaEm, canceladaPor, motivoCancelamento }) {
      await model(kind).update({
        where: { id },
        data: { situacao: 'CANCELADA', canceladaEm: new Date(canceladaEm), canceladaPor, motivoCancelamento },
      });
    },
  });
}

/** Seção das entradas do mês → modelo Prisma e os campos de cada linha (números em texto canônico, como os parâmetros). */
const SECTIONS = Object.freeze({
  espelho: { model: 'g3EspelhoEnel', fields: ['linhaId', 'quantidade', 'valor'] },
  custos: { model: 'custoMes', fields: ['categoriaId', 'valor'], extra: { rateio: 'G3' } },
  relogios: { model: 'leituraRelogio', fields: ['relogioId', 'valor'] },
  consumos: { model: 'g3Consumo', fields: ['clienteId', 'apoioKwh', 'cmKwh', 'cmPct'] },
  camaras: { model: 'g3Camara', fields: ['clienteId', 'codigo', 'kwh'] },
});

/** Entradas do mês do G3: cabeçalho com versão otimista; cada seção é substituída inteira na transação do serviço. */
export function createPrismaG3EntriesStore({ db }) {
  const pick = (row, fields) => Object.fromEntries(fields.map((field) => [field, row[field] ?? null]));
  return Object.freeze({
    async getMonth(mes) {
      return db().g3Mes.findUnique({ where: { mes } });
    },
    async saveMonth(header, expectedVersion) {
      if (expectedVersion === null) {
        await db().g3Mes.create({ data: header });
        return;
      }

      const { mes, ...data } = header;
      const { count } = await db().g3Mes.updateMany({ where: { mes, version: expectedVersion }, data });
      if (count === 0) throw new ConcurrencyError();
    },
    async listSection(section, mes) {
      const { model, fields, extra = {} } = SECTIONS[section];
      return (await db()[model].findMany({ where: { mes, ...extra }, orderBy: { ordem: 'asc' } })).map((row) => pick(row, fields));
    },
    async replaceSection(section, mes, rows) {
      const { model, fields, extra = {} } = SECTIONS[section];
      await db()[model].deleteMany({ where: { mes, ...extra } });
      if (rows.length === 0) return;
      await db()[model].createMany({
        data: rows.map((row, ordem) => ({ id: randomUUID(), mes, ...extra, ordem, ...pick(row, fields) })),
      });
    },
  });
}
