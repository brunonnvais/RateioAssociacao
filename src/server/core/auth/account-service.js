// Senha da própria pessoa (base: PeopleFlow b5): troca obrigatória na senha provisória e a cada 90 dias. Não passa pela fila de
// aprovação (a pessoa cuida da própria credencial), mas a troca ALTERA o cadastro do usuário e vai para a trilha na mesma
// transação, com quem, quando e o que mudou — nunca a senha nem o hash. Sem "esqueci a senha" por e-mail nesta versão
// (DA-29: o sistema não envia e-mail): quem esquece pede ao ADMIN uma senha provisória nova.
import { randomUUID } from 'node:crypto';
import { AccessDeniedError, ValidationError } from '../shared/errors.js';
import { TooManyAttemptsError } from './authentication-service.js';
import { hashPassword, verifyPassword } from './password.js';
import { PASSWORD_HISTORY_SIZE, assertStrongPassword, isRecentPassword } from './password-policy.js';

/**
 * @param {{ credentials: object, clock?: () => Date, audit: { record(entry: object): Promise<object> },
 *           transaction?: (work: () => Promise<any>) => Promise<any> }} deps
 *   clock — relógio das regras de senha (data simulada só em desenvolvimento/teste). A trilha usa o relógio real dela.
 */
/** limiter: tentativas da senha atual por usuário (revisão da E0, B2: sessão esquecida aberta não vira adivinhação sem limite). */
export function createAccountService({ credentials, clock = () => new Date(), audit, transaction = (work) => work(), limiter = null }) {
  if (!audit) throw new TypeError('createAccountService exige a trilha de auditoria.');

  /**
   * Grava a senha nova depois das regras (força e as 5 últimas), encerra as outras sessões e registra na trilha, tudo na
   * mesma transação.
   */
  async function storeNewPassword(account, next, { correlationId }) {
    assertStrongPassword(next, { login: account.login });
    if (await isRecentPassword(next, [account.passwordHash, ...account.passwordHistory])) {
      throw new ValidationError('reused-password', `A nova senha não pode ser igual a nenhuma das ${PASSWORD_HISTORY_SIZE} últimas.`, {
        field: 'novaSenha',
      });
    }

    const passwordHash = await hashPassword(next);
    const passwordChangedAt = clock().toISOString();
    await transaction(async () => {
      await credentials.setPassword(account.userId, {
        passwordHash,
        passwordHistory: [account.passwordHash, ...account.passwordHistory].slice(0, PASSWORD_HISTORY_SIZE - 1),
        passwordChangedAt,
        mustChangePassword: false,
        temporaryPasswordExpiresAt: null,
      });
      await credentials.bumpSessionVersion(account.userId); // senha nova: as sessões antigas caem
      await audit.record({
        actorUserId: account.userId,
        operation: 'update',
        entityType: 'user',
        entityId: account.userId,
        // Só o que muda no cadastro, sem a senha nem o hash.
        before: { mustChangePassword: account.mustChangePassword === true, passwordChangedAt: account.passwordChangedAt ?? null },
        after: { mustChangePassword: false, passwordChangedAt, passwordState: 'trocada' },
        correlationId: correlationId || `senha-${randomUUID()}`,
        context: { actorLogin: account.login },
      });
    });
  }

  return Object.freeze({
    /**
     * E9 (revisão de 07/11/2026, 1.1): confirma a senha da própria pessoa logada antes de uma ação sensível (gerar a senha
     * provisória de outra pessoa). O mesmo limite de tentativas da troca de senha, por usuário.
     */
    async confirmPassword(identity, current) {
      const account = identity?.userId ? await credentials.findAccount(identity.userId) : null;
      if (!account || account.active !== true) throw new AccessDeniedError();
      if (limiter && !limiter.tryAcquire(account.userId)) throw new TooManyAttemptsError(limiter.retryAfterSeconds(account.userId));
      if (!(await verifyPassword(typeof current === 'string' ? current : '', account.passwordHash))) {
        throw new ValidationError('wrong-password', 'A sua senha não confere.', { field: 'senhaAtual' });
      }

      limiter?.reset(account.userId);
    },

    /** Troca pela própria pessoa logada: exige a senha atual. */
    async changePassword(identity, { current, next, correlationId }) {
      const account = identity?.userId ? await credentials.findAccount(identity.userId) : null;
      if (!account || account.active !== true) throw new AccessDeniedError();
      if (limiter && !limiter.tryAcquire(account.userId)) throw new TooManyAttemptsError(limiter.retryAfterSeconds(account.userId));
      if (!(await verifyPassword(typeof current === 'string' ? current : '', account.passwordHash))) {
        throw new ValidationError('wrong-password', 'A senha atual não confere.', { field: 'senhaAtual' });
      }

      await storeNewPassword(account, next, { correlationId });
      limiter?.reset(account.userId);
      return { userId: account.userId };
    },
  });
}
