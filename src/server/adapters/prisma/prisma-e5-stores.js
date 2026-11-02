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
