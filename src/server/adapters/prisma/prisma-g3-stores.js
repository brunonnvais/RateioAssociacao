// Repositórios Prisma da E2 (cadastros do G3): linhas do espelho ENEL, categorias de custo e relógios. Versão otimista como
// nos cadastros da E1; nome repetido que escapar da validação (corrida) vira a mesma mensagem da validação.
import { ConcurrencyError, ValidationError } from '../../core/shared/errors.js';
import { isUniqueViolation } from './prisma-context.js';

const MODELS = Object.freeze({ linha: 'g3LinhaEspelho', categoria: 'categoriaCusto', relogio: 'g3Relogio' });

/** @param {{ db: () => import('@prisma/client').PrismaClient }} context */
export function createPrismaG3SetupStore({ db }) {
  const model = (kind) => db()[MODELS[kind]];
  return Object.freeze({
    async list(kind) {
      return model(kind).findMany();
    },
    async get(kind, id) {
      return model(kind).findUnique({ where: { id } });
    },
    async save(kind, item, expectedVersion) {
      try {
        if (expectedVersion === null) {
          await model(kind).create({ data: item });
          return;
        }

        const { id, ...data } = item;
        const { count } = await model(kind).updateMany({ where: { id, version: expectedVersion }, data });
        if (count === 0) throw new ConcurrencyError();
      } catch (error) {
        if (isUniqueViolation(error, 'nome'))
          throw new ValidationError('duplicate-name', 'Já existe um item com este nome.', { field: 'nome' });
        throw error;
      }
    },
  });
}
