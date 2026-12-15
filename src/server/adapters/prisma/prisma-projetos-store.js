// Repositório Prisma dos projetos (NSI-36, tabela `projetos`). Datas em ISO; versão otimista na alteração. Mesmo contrato do
// repositório em memória (adapters/memory/memory-projetos-store.js).
import { ConcurrencyError } from '../../core/shared/errors.js';

const fromRow = (row) =>
  row && {
    id: row.id,
    nome: row.nome,
    descricao: row.descricao,
    situacao: row.situacao,
    motivoSituacao: row.motivoSituacao,
    versao: row.versao,
    criadoEm: row.criadoEm.toISOString(),
    criadoPor: row.criadoPor,
    atualizadoEm: row.atualizadoEm.toISOString(),
    atualizadoPor: row.atualizadoPor,
  };

const toData = (projeto) => ({
  nome: projeto.nome,
  descricao: projeto.descricao ?? null,
  situacao: projeto.situacao,
  motivoSituacao: projeto.motivoSituacao ?? null,
  versao: projeto.versao,
  criadoEm: new Date(projeto.criadoEm),
  criadoPor: projeto.criadoPor,
  atualizadoEm: new Date(projeto.atualizadoEm),
  atualizadoPor: projeto.atualizadoPor,
});

/** @param {{ db: () => import('@prisma/client').PrismaClient }} context */
export function createPrismaProjetosStore({ db }) {
  return Object.freeze({
    async list() {
      return (await db().projeto.findMany()).map(fromRow);
    },
    async get(id) {
      return fromRow(await db().projeto.findUnique({ where: { id } }));
    },
    async create(projeto) {
      await db().projeto.create({ data: { id: projeto.id, ...toData(projeto) } });
    },
    async update(projeto, expectedVersion) {
      const { count } = await db().projeto.updateMany({ where: { id: projeto.id, versao: expectedVersion }, data: toData(projeto) });
      if (count === 0) throw new ConcurrencyError();
    },
  });
}
