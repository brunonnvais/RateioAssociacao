// [ASSUNÇÃO TÉCNICA TEMPORÁRIA] Credenciais de login (F-01) em memória, para testes. Login único (comparação exata do
// login já normalizado). A situação ativo/inativo vem do usuário do repositório de acesso (F35).
// Versão de sessão por usuário: incrementada no "Sair", invalida todos os tokens anteriores do usuário.
// Senha provisória (troca obrigatória), data da última troca, validade da provisória e hashes das últimas senhas.
import { transactional } from './memory-transaction.js';
import { isNoticeKind, NOTICE_KINDS } from '../../core/auth/server-notices.js';
import { ValidationError } from '../../core/shared/errors.js';

/** @param {{ accessStore: { getUser(id: string): Promise<{ active: boolean }|null> }, clock?: () => Date }} deps */
export function createMemoryCredentialStore({ accessStore, clock = () => new Date() }) {
  const accounts = new Map(); // userId → conta (login, hash, situação da senha, vínculo)
  const sessionVersions = new Map();
  const issuances = new Map(); // E9 (revisão de 07/11/2026, 1.1): id → geração de senha provisória (append-only)
  const notices = new Map(); // E9.0.1 (DA-79): id → aviso de senha recuperada pelo comando do servidor
  const versionOf = (userId) => sessionVersions.get(userId) ?? 0;
  const byLogin = (login) => [...accounts.entries()].find(([, account]) => account.login === login);
  const view = (userId, account, user) => ({
    userId,
    login: account.login,
    passwordHash: account.passwordHash,
    active: user.active,
    sessionVersion: versionOf(userId),
    mustChangePassword: account.mustChangePassword === true,
    passwordChangedAt: account.passwordChangedAt ?? null,
    temporaryPasswordExpiresAt: account.temporaryPasswordExpiresAt ?? null,
    passwordHistory: [...(account.passwordHistory ?? [])],
    passwordIssuedBy: account.passwordIssuedBy ?? null,
  });

  return Object.freeze({
    ...transactional([accounts, sessionVersions, issuances, notices]),

    /** Login em uso, com ou sem senha (o usuário recém-aprovado nasce sem senha, DA-39). */
    async isLoginTaken(login) {
      return byLogin(login) !== undefined;
    },

    async findByLogin(login) {
      const found = byLogin(login);
      if (!found || !found[1].passwordHash) return null;
      const user = await accessStore.getUser(found[0]);
      return user ? view(found[0], found[1], user) : null;
    },

    /** Conta completa de um usuário (para troca de senha e telas de usuários); null se não tem login. */
    async findAccount(userId) {
      const account = accounts.get(userId);
      const user = account ? await accessStore.getUser(userId) : null;
      return user ? view(userId, account, user) : null;
    },

    async findLoginByUserId(userId) {
      return accounts.get(userId)?.login ?? null;
    },

    /** Situação para validar a sessão a cada requisição; null se o usuário não existe. */
    async getSessionState(userId) {
      const user = await accessStore.getUser(userId);
      if (!user) return null;
      const account = accounts.get(userId) ?? {};
      return {
        active: user.active,
        sessionVersion: versionOf(userId),
        login: account.login ?? null,
        mustChangePassword: account.mustChangePassword === true,
        passwordChangedAt: account.passwordChangedAt ?? null,
      };
    },

    /** Invalida todas as sessões do usuário (ex.: "Sair"). */
    async bumpSessionVersion(userId) {
      sessionVersions.set(userId, versionOf(userId) + 1);
    },

    /** Define login e senha (hash) de um usuário existente (seed de teste): senha definitiva, trocada agora. */
    async setCredentials(userId, login, passwordHash) {
      if (!(await accessStore.getUser(userId))) throw new TypeError('Usuário inexistente.');
      const owner = byLogin(login);
      if (owner && owner[0] !== userId) {
        throw new ValidationError('duplicate-login', 'Login já usado por outro usuário.', { field: 'login' });
      }

      const current = accounts.get(userId) ?? {};
      accounts.set(userId, {
        ...current,
        login,
        passwordHash,
        mustChangePassword: false,
        passwordChangedAt: clock().toISOString(),
        temporaryPasswordExpiresAt: null,
      });
    },

    /** Grava a senha nova (troca, redefinição ou provisória), com histórico e situação da troca. */
    async setPassword(
      userId,
      { passwordHash, passwordHistory, passwordChangedAt, mustChangePassword, temporaryPasswordExpiresAt, passwordIssuedBy },
    ) {
      const current = accounts.get(userId);
      if (!current) throw new TypeError('Usuário sem login.');
      accounts.set(userId, {
        ...current,
        passwordHash,
        passwordHistory: [...(passwordHistory ?? [])],
        passwordChangedAt: passwordChangedAt ?? null,
        mustChangePassword: mustChangePassword === true,
        temporaryPasswordExpiresAt: temporaryPasswordExpiresAt ?? null,
        ...(passwordIssuedBy !== undefined ? { passwordIssuedBy } : {}),
      });
    },

    /** E9 (revisão de 07/11/2026, 1.1): registra quem gerou a senha provisória (histórico append-only). */
    async recordIssuance({ id, userId, issuedBy, issuedAt }) {
      if (issuances.has(id)) throw new TypeError('Geração de senha já registrada.');
      issuances.set(id, { id, userId, issuedBy, issuedAt });
    },

    /** Todas as gerações de senha provisória para o usuário, da mais antiga à mais nova. */
    async issuancesFor(userId) {
      return [...issuances.values()]
        .filter((row) => row.userId === userId)
        .sort((a, b) => a.issuedAt.localeCompare(b.issuedAt) || a.id.localeCompare(b.id))
        .map(({ userId: user, issuedBy, issuedAt }) => ({ userId: user, issuedBy, issuedAt }));
    },

    /** As gerações desde a data dada (ISO), da mais nova à mais antiga — para o aviso aos administradores. */
    async issuancesSince(since) {
      return [...issuances.values()]
        .filter((row) => row.issuedAt >= since)
        .sort((a, b) => b.issuedAt.localeCompare(a.issuedAt) || a.id.localeCompare(b.id))
        .map(({ userId, issuedBy, issuedAt }) => ({ userId, issuedBy, issuedAt }));
    },

    /** E9.0.1 (DA-79): aviso a um administrador de que a senha de um administrador foi recuperada pelo comando do servidor. */
    async recordRecoveryNotice({ id, kind = NOTICE_KINDS.passwordRecovered, recipientId, recoveredId, recoveredLogin, recoveredAt }) {
      if (notices.has(id)) throw new TypeError('Aviso já registrado.');
      if (!isNoticeKind(kind)) throw new TypeError(`Tipo de aviso desconhecido: ${kind}`);
      notices.set(id, { id, kind, recipientId, recoveredId, recoveredLogin, recoveredAt, seenAt: null });
    },

    /** Avisos ainda não confirmados pelo usuário, do mais antigo ao mais novo. */
    async pendingRecoveryNotices(userId) {
      return [...notices.values()]
        .filter((row) => row.recipientId === userId && row.seenAt === null)
        .sort((a, b) => a.recoveredAt.localeCompare(b.recoveredAt) || a.id.localeCompare(b.id))
        .map(({ id, kind, recoveredLogin, recoveredAt }) => ({ id, kind, recoveredLogin, recoveredAt }));
    },

    /** Marca o aviso como visto, só se é do usuário e ainda não foi visto. Devolve se marcou. */
    async markRecoveryNoticeSeen(id, userId, seenAt) {
      const row = notices.get(id);
      if (!row || row.recipientId !== userId || row.seenAt !== null) return false;
      notices.set(id, { ...row, seenAt });
      return true;
    },
  });
}
