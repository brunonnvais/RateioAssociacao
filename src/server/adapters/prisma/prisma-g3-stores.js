// Repositórios Prisma da E2 (cadastros do G3): linhas do espelho ENEL, categorias de custo e relógios, uma linha por vigência
// (DA-49). A concorrência é tratada no serviço (última vigência relida na transação, uma pendência por item na fila).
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
