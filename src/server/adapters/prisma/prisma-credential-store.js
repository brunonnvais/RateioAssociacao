// Credenciais do login próprio sobre Prisma/MySQL (base: PeopleFlow): colunas da tabela users. Mesmo contrato do repositório
// em memória (adapters/memory/memory-credential-store.js): senha provisória, data da última troca (90 dias), validade da
// provisória e hashes das últimas senhas.
import { ValidationError } from '../../core/shared/errors.js';
import { isUniqueViolation } from './prisma-context.js';
import { isNoticeKind, NOTICE_KINDS } from '../../core/auth/server-notices.js';

const iso = (date) => (date ? date.toISOString() : null);
const toAccount = (user) => ({
  userId: user.id,
  login: user.login,
  passwordHash: user.passwordHash,
  active: user.active,
  sessionVersion: user.sessionVersion,
  mustChangePassword: user.mustChangePassword === true,
  passwordChangedAt: iso(user.passwordChangedAt),
  temporaryPasswordExpiresAt: iso(user.temporaryPasswordExpiresAt),
  passwordHistory: Array.isArray(user.passwordHistory) ? user.passwordHistory : [],
  passwordIssuedBy: user.passwordIssuedBy ?? null,
});

/** @param {{ db: () => import('@prisma/client').PrismaClient }} context */
export function createPrismaCredentialStore({ db }) {
  return Object.freeze({
    /** Login em uso, com ou sem senha (o usuário recém-aprovado nasce sem senha, DA-39). */
    async isLoginTaken(login) {
      return (await db().user.count({ where: { login } })) > 0;
    },

    async findByLogin(login) {
      const user = await db().user.findUnique({ where: { login } });
      return user && user.passwordHash ? toAccount(user) : null;
    },

    /** Conta completa de um usuário (para troca de senha e telas de usuários); null se não tem login. */
    async findAccount(userId) {
      const user = await db().user.findUnique({ where: { id: userId } });
      return user && user.login ? toAccount(user) : null;
    },

    async findLoginByUserId(userId) {
      return (await db().user.findUnique({ where: { id: userId }, select: { login: true } }))?.login ?? null;
    },

    /** Situação para validar a sessão a cada requisição; null se o usuário não existe. */
    async getSessionState(userId) {
      const user = await db().user.findUnique({
        where: { id: userId },
        select: { active: true, sessionVersion: true, login: true, mustChangePassword: true, passwordChangedAt: true },
      });
      return user
        ? {
            active: user.active,
            sessionVersion: user.sessionVersion,
            login: user.login ?? null,
            mustChangePassword: user.mustChangePassword === true,
            passwordChangedAt: iso(user.passwordChangedAt),
          }
        : null;
    },

    /** Invalida todas as sessões do usuário (ex.: "Sair"): incremento atômico no banco. */
    async bumpSessionVersion(userId) {
      await db().user.updateMany({ where: { id: userId }, data: { sessionVersion: { increment: 1 } } });
    },

    /** Define login e senha (hash) de um usuário existente (seed): senha definitiva, trocada agora. */
    async setCredentials(userId, login, passwordHash) {
      try {
        const { count } = await db().user.updateMany({
          where: { id: userId },
          data: { login, passwordHash, mustChangePassword: false, passwordChangedAt: new Date(), temporaryPasswordExpiresAt: null },
        });
        if (count === 0) {
          throw new TypeError('Usuário inexistente.');
        }
      } catch (error) {
        if (isUniqueViolation(error, 'login')) {
          throw Object.assign(new ValidationError('duplicate-login', 'Login já usado por outro usuário.', { field: 'login' }), {
            cause: error,
          });
        }

        throw error;
      }
    },

    /** Grava a senha nova (troca, redefinição ou provisória), com histórico e situação da troca. */
    /** passwordIssuedBy: só muda quando informado (a troca pela própria pessoa não apaga quem gerou a provisória). */
    async setPassword(
      userId,
      { passwordHash, passwordHistory, passwordChangedAt, mustChangePassword, temporaryPasswordExpiresAt, passwordIssuedBy },
    ) {
      const { count } = await db().user.updateMany({
        where: { id: userId },
        data: {
          passwordHash,
          passwordHistory: passwordHistory ?? [],
          passwordChangedAt: passwordChangedAt ? new Date(passwordChangedAt) : null,
          mustChangePassword: mustChangePassword === true,
          temporaryPasswordExpiresAt: temporaryPasswordExpiresAt ? new Date(temporaryPasswordExpiresAt) : null,
          ...(passwordIssuedBy !== undefined ? { passwordIssuedBy } : {}),
        },
      });
      if (count === 0) throw new TypeError('Usuário sem login.');
    },

    /** E9 (revisão de 07/11/2026, 1.1): registra quem gerou a senha provisória (histórico append-only). */
    async recordIssuance({ id, userId, issuedBy, issuedAt }) {
      await db().passwordIssuance.create({ data: { id, userId, issuedBy, issuedAt: new Date(issuedAt) } });
    },

    /** Todas as gerações de senha provisória para o usuário, da mais antiga à mais nova. */
    async issuancesFor(userId) {
      const rows = await db().passwordIssuance.findMany({ where: { userId }, orderBy: [{ issuedAt: 'asc' }, { id: 'asc' }] });
      return rows.map((row) => ({ userId: row.userId, issuedBy: row.issuedBy, issuedAt: iso(row.issuedAt) }));
    },

    /** As gerações desde a data dada (ISO), da mais nova à mais antiga — para o aviso aos administradores. */
    async issuancesSince(since) {
      const rows = await db().passwordIssuance.findMany({
        where: { issuedAt: { gte: new Date(since) } },
        orderBy: [{ issuedAt: 'desc' }, { id: 'asc' }],
      });
      return rows.map((row) => ({ userId: row.userId, issuedBy: row.issuedBy, issuedAt: iso(row.issuedAt) }));
    },

    /** E9.0.1 (DA-79): aviso a um administrador de que a senha de outro (ou a dele) foi recuperada pelo comando do servidor. */
    async recordRecoveryNotice({ id, kind = NOTICE_KINDS.passwordRecovered, recipientId, recoveredId, recoveredLogin, recoveredAt }) {
      if (!isNoticeKind(kind)) throw new TypeError(`Tipo de aviso desconhecido: ${kind}`);
      await db().avisoRecuperacaoSenha.create({
        data: {
          id,
          tipo: kind,
          destinatarioId: recipientId,
          recuperadoId: recoveredId,
          recuperadoLogin: recoveredLogin,
          recuperadoEm: new Date(recoveredAt),
        },
      });
    },

    /** Avisos ainda não confirmados pelo usuário, do mais antigo ao mais novo. */
    async pendingRecoveryNotices(userId) {
      const rows = await db().avisoRecuperacaoSenha.findMany({
        where: { destinatarioId: userId, vistoEm: null },
        orderBy: [{ recuperadoEm: 'asc' }, { id: 'asc' }],
      });
      return rows.map((row) => ({ id: row.id, kind: row.tipo, recoveredLogin: row.recuperadoLogin, recoveredAt: iso(row.recuperadoEm) }));
    },

    /** Marca o aviso como visto, só se é do usuário e ainda não foi visto. Devolve se marcou. */
    async markRecoveryNoticeSeen(id, userId, seenAt) {
      const { count } = await db().avisoRecuperacaoSenha.updateMany({
        where: { id, destinatarioId: userId, vistoEm: null },
        data: { vistoEm: new Date(seenAt) },
      });
      return count === 1;
    },
  });
}
