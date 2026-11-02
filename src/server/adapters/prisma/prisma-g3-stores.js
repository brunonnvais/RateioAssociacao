// Repositórios Prisma da E2 (cadastros do G3): linhas do espelho ENEL, categorias de custo e relógios, uma linha por vigência
// (DA-49), e as entradas do mês do G3. A concorrência dos cadastros é tratada no serviço (última vigência relida na transação,
// uma pendência por item na fila).
import { randomUUID } from 'node:crypto';
import { ConcurrencyError } from '../../core/shared/errors.js';
import { isUniqueViolation } from './prisma-context.js';

const MODELS = Object.freeze({
  linha: 'g3LinhaEspelho',
  categoria: 'categoriaCusto',
  relogio: 'g3Relogio',
  area: 'ablArea', // E4
  modelo: 'ablModelo', // E4
});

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
  consumos: { model: 'g3Consumo', fields: ['clienteId', 'apoioKwh', 'cmKwh', 'cmPct'], weeks: true },
  camaras: { model: 'g3Camara', fields: ['clienteId', 'codigo', 'kwh'], weeks: true },
});

/** Entradas do mês do G3: cabeçalho com versão otimista; cada seção é substituída inteira na transação do serviço. */
export function createPrismaG3EntriesStore({ db }) {
  const pick = (row, fields) => Object.fromEntries(fields.map((field) => [field, row[field] ?? null]));
  const WEEKS = ['sem1', 'sem2', 'sem3', 'sem4', 'sem5'];
  /** Linha do banco → contrato do serviço (semanas como lista de 5) e de volta. */
  const fromRow = (row, { fields, weeks }) => ({ ...pick(row, fields), ...(weeks ? { semanas: WEEKS.map((week) => row[week]) } : {}) });
  const toRow = (row, { fields, weeks }) => ({
    ...pick(row, fields),
    ...(weeks ? Object.fromEntries(WEEKS.map((week, index) => [week, row.semanas[index]])) : {}),
  });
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
      const { model, extra = {} } = SECTIONS[section];
      return (await db()[model].findMany({ where: { mes, ...extra }, orderBy: { ordem: 'asc' } })).map((row) =>
        fromRow(row, SECTIONS[section]),
      );
    },
    async replaceSection(section, mes, rows) {
      const { model, extra = {} } = SECTIONS[section];
      await db()[model].deleteMany({ where: { mes, ...extra } });
      if (rows.length === 0) return;
      await db()[model].createMany({
        data: rows.map((row, ordem) => ({ id: randomUUID(), mes, ...extra, ordem, ...toRow(row, SECTIONS[section]) })),
      });
    },
  });
}

/** Cálculos (versão única por mês e rateio; entradas e resultado em JSON) e as fotos do fechamento (DA-49). */
export function createPrismaG3CalcStore({ db }) {
  const toCalc = (row) =>
    row && {
      id: row.id,
      mes: row.mes,
      rateio: row.rateio,
      versao: row.versao,
      hash: row.hash,
      resultado: JSON.parse(row.resultado),
      totalCentavos: row.totalCentavos.toString(),
      criadoEm: row.criadoEm.toISOString(),
      criadoPor: row.criadoPor,
    };
  return Object.freeze({
    async latestCalc(mes, rateio) {
      return toCalc(await db().calculo.findFirst({ where: { mes, rateio }, orderBy: { versao: 'desc' }, omit: { entradas: true } }));
    },
    async insertCalc(calc, rows) {
      try {
        await db().calculo.create({
          data: {
            id: calc.id,
            mes: calc.mes,
            rateio: calc.rateio,
            versao: calc.versao,
            hash: calc.hash,
            entradas: JSON.stringify(calc.entradas),
            resultado: JSON.stringify(calc.resultado),
            totalCentavos: BigInt(calc.totalCentavos),
            criadoEm: new Date(calc.criadoEm),
            criadoPor: calc.criadoPor,
          },
        });
      } catch (error) {
        if (isUniqueViolation(error)) throw new ConcurrencyError();
        throw error;
      }

      await db().calculoLinha.createMany({
        data: rows.map((row) => ({
          id: row.id,
          calculoId: calc.id,
          clienteId: row.clienteId,
          componente: row.componente,
          valorExato: row.exato,
          centavos: BigInt(row.centavos),
        })),
      });
    },
    async listCalcLines(calculoId) {
      return (await db().calculoLinha.findMany({ where: { calculoId } })).map((row) => ({ ...row, centavos: row.centavos.toString() }));
    },
    async latestSnapshot(mes, rateio) {
      const row = await db().fotoFechamento.findFirst({ where: { mes, rateio }, orderBy: { criadoEm: 'desc' } });
      return row && { ...row, entradas: JSON.parse(row.entradas), criadoEm: row.criadoEm.toISOString() };
    },
    async insertSnapshot(snapshot) {
      await db().fotoFechamento.create({
        data: { ...snapshot, entradas: JSON.stringify(snapshot.entradas), criadoEm: new Date(snapshot.criadoEm) },
      });
    },
  });
}
