// Adaptador Prisma (padrão da casa) — cliente, transação e mapeamento de erros. MySQL (v2.1 P1/D30).
// - Transação de nível superior SERIALIZABLE: verificações críticas (último administrador, posse da execução do importador)
//   não podem ser burladas por requisições simultâneas. Conflito de serialização vira ConcurrencyError (falha segura).
// - Transação aninhada (caso de uso dentro de outro) reaproveita a externa (AsyncLocalStorage), sem savepoint.
import { AsyncLocalStorage } from 'node:async_hooks';
import { PrismaClient, Prisma } from '@prisma/client';
import { ConcurrencyError } from '../../core/shared/errors.js';
import { assertDatabaseMatchesEnvironment } from '../../db-guard.js';

/** URL de conexão a partir da configuração validada; credenciais codificadas, nunca registradas em log. */
export function databaseUrl({ host, port, name, user, password }) {
  return `mysql://${encodeURIComponent(user)}:${encodeURIComponent(password)}@${host}:${port}/${encodeURIComponent(name)}`;
}

/** Cliente para o ambiente informado; a trava de banco é reaplicada aqui (teste nunca usa Development). */
export function createPrismaClient({ environment, database }) {
  assertDatabaseMatchesEnvironment(environment, database.name);
  return new PrismaClient({ datasourceUrl: databaseUrl(database), log: [] });
}

const CONFLICT_CODES = new Set(['P2034']);
const MYSQL_CONFLICT_CODES = new Set(['1213', '1205']); // deadlock, lock wait timeout (código estruturado do driver)

// UM contexto por cliente: todos os repositórios sobre o mesmo PrismaClient enxergam a MESMA transação corrente.
// (Dois contextos com escopos diferentes deixariam uma escrita fora da transação sem ninguém perceber.)
const contexts = new WeakMap();

/** @param {PrismaClient} prisma */
export function createPrismaContext(prisma, { timeoutMs = 60_000 } = {}) {
  if (!contexts.has(prisma)) {
    contexts.set(prisma, buildContext(prisma, timeoutMs));
  }

  return contexts.get(prisma);
}

function buildContext(prisma, timeoutMs) {
  const scope = new AsyncLocalStorage();

  return Object.freeze({
    /** Cliente da transação corrente, ou o cliente raiz fora de transação. */
    db: () => scope.getStore() ?? prisma,

    /** Porta "transaction" do núcleo. */
    async transaction(work) {
      if (scope.getStore()) {
        return work();
      }

      try {
        return await prisma.$transaction((tx) => scope.run(tx, work), {
          isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
          timeout: timeoutMs,
          maxWait: timeoutMs,
        });
      } catch (error) {
        // A causa técnica é preservada (vai para o log); ao usuário, só a mensagem genérica de concorrência.
        throw isSerializationConflict(error) ? new ConcurrencyError({ cause: error }) : error;
      }
    },
  });
}

/** Só códigos estruturados do Prisma/driver; nunca o texto da mensagem (pode conter dado do usuário). */
function isSerializationConflict(error) {
  if (!(error instanceof Prisma.PrismaClientKnownRequestError)) {
    return false;
  }

  return CONFLICT_CODES.has(error.code) || MYSQL_CONFLICT_CODES.has(String(error.meta?.code ?? ''));
}

/** Violação de unicidade (P2002) no campo informado. */
export function isUniqueViolation(error, field) {
  if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== 'P2002') {
    return false;
  }

  const target = error.meta?.target;
  return field === undefined || (Array.isArray(target) ? target.includes(field) : String(target ?? '').includes(field));
}
