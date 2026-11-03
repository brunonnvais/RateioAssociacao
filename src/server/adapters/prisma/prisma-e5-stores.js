// Repositórios Prisma da E5: entradas do mês do gerador (gerador_meses + gerador_ocorrencias) e do lixo (lixo_meses), com
// versão otimista no cabeçalho do mês. Números em texto canônico. Mesmo contrato dos repositórios em memória.
import { randomUUID } from 'node:crypto';
import { ConcurrencyError } from '../../core/shared/errors.js';

function headerStore(db, model) {
  return {
    async getMonth(mes) {
      return db()[model].findUnique({ where: { mes } });
    },
    async saveMonth(header, expectedVersion) {
      if (expectedVersion === null) {
        await db()[model].create({ data: header });
        return;
      }

      const { mes, ...data } = header;
      const { count } = await db()[model].updateMany({ where: { mes, version: expectedVersion }, data });
      if (count === 0) throw new ConcurrencyError();
    },
  };
}

/** @param {{ db: () => import('@prisma/client').PrismaClient }} context */
export function createPrismaGeradorEntriesStore({ db }) {
  return Object.freeze({
    ...headerStore(db, 'geradorMes'),
    async listRows(mes) {
      return (await db().geradorOcorrencia.findMany({ where: { mes }, orderBy: { ordem: 'asc' } })).map(
        ({ id, queda, retorno, obs, duracaoConfirmada }) => ({
          id,
          queda,
          retorno,
          obs,
          duracaoConfirmada,
        }),
      );
    },
    async replaceRows(mes, rows) {
      await db().geradorOcorrencia.deleteMany({ where: { mes } });
      if (rows.length === 0) return;
      await db().geradorOcorrencia.createMany({
        data: rows.map((row, ordem) => ({
          id: row.id ?? randomUUID(),
          mes,
          ordem,
          queda: row.queda,
          retorno: row.retorno,
          obs: row.obs ?? null,
          duracaoConfirmada: row.duracaoConfirmada === true,
        })),
      });
    },
  });
}

/** @param {{ db: () => import('@prisma/client').PrismaClient }} context */
export function createPrismaLixoEntriesStore({ db }) {
  return Object.freeze(headerStore(db, 'lixoMes'));
}

const LIST_FIELDS = Object.freeze({
  id: true,
  numero: true,
  ano: true,
  sequencia: true,
  versao: true,
  mes: true,
  rateio: true,
  tipo: true,
  clienteId: true,
  lancamentoId: true,
  calculoId: true,
  valorCentavos: true,
  nomeArquivo: true,
  formato: true,
  sha256: true,
  mapaLetras: true,
  situacao: true,
  motivo: true,
  pedidoId: true,
  emitidoEm: true,
  pedidoPor: true,
  aprovadoPor: true,
  substituiId: true,
});
// DA-62: o valor emitido (centavos) volta como texto, como os demais centavos do sistema; null nos documentos antigos.
const toDoc = (row) =>
  row && {
    ...row,
    valorCentavos: row.valorCentavos === null || row.valorCentavos === undefined ? null : row.valorCentavos.toString(),
    emitidoEm: row.emitidoEm.toISOString(),
    ...(row.conteudo ? { conteudo: Buffer.from(row.conteudo) } : {}),
  };

/** E6: documentos emitidos (tabela demonstrativos). A lista não traz o conteúdo. */
export function createPrismaDocumentStore({ db }) {
  return Object.freeze({
    async insert(doc) {
      await db().demonstrativo.create({
        data: {
          ...doc,
          valorCentavos: doc.valorCentavos === null || doc.valorCentavos === undefined ? null : BigInt(doc.valorCentavos),
          emitidoEm: new Date(doc.emitidoEm),
          conteudo: Buffer.from(doc.conteudo),
        },
      });
    },
    async get(id) {
      return toDoc(await db().demonstrativo.findUnique({ where: { id } }));
    },
    async list({ mes, rateio }) {
      const rows = await db().demonstrativo.findMany({
        where: { mes, ...(rateio ? { rateio } : {}) },
        select: LIST_FIELDS,
        orderBy: [{ emitidoEm: 'asc' }, { id: 'asc' }],
      });
      return rows.map(toDoc);
    },
    async lastSequence(ano) {
      const { _max } = await db().demonstrativo.aggregate({ where: { ano }, _max: { sequencia: true } });
      return _max.sequencia ?? 0;
    },
    async markSubstituted(id) {
      const { count } = await db().demonstrativo.updateMany({ where: { id, situacao: 'VIGENTE' }, data: { situacao: 'SUBSTITUIDO' } });
      if (count === 0) throw new ConcurrencyError();
    },
  });
}
