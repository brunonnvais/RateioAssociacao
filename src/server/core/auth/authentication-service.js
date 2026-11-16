// Login próprio (base: PeopleFlow F-01): usuário e senha. Resultado é só a identidade { userId }; perfis e permissões
// continuam vindo do banco a cada requisição (F35). Falha sempre genérica: não revela se o usuário existe ou está inativo.
import { randomBytes } from 'node:crypto';
import { DomainError } from '../shared/errors.js';
import { hashPassword, verifyPassword } from './password.js';

export const LOGIN_MAX_LENGTH = 100;

/** Usuário ou senha inválidos (mensagem única, sem detalhe). */
export class AuthenticationError extends DomainError {
  constructor() {
    super('invalid-credentials', 'Usuário ou senha inválidos.');
  }
}

/** b5 (L3, P-95): senha certa, mas provisória e vencida (24 h). Só aparece depois da senha certa: não revela contas. */
export class ProvisionalPasswordExpiredError extends DomainError {
  constructor() {
    super('provisional-expired', 'A senha provisória venceu. Peça ao administrador uma senha provisória nova.');
  }
}

/** Tentativas demais em pouco tempo (E9: a espera é progressiva, em segundos; a mensagem diz quanto). */
export class TooManyAttemptsError extends DomainError {
  /** @param {number} retryAfterSeconds segundos até liberar (vai no cabeçalho Retry-After) */
  constructor(retryAfterSeconds) {
    super('too-many-attempts', tooManyAttemptsMessage(retryAfterSeconds));
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

function tooManyAttemptsMessage(seconds) {
  if (!Number.isFinite(seconds) || seconds <= 0) return 'Muitas tentativas. Aguarde alguns instantes e tente novamente.';
  if (seconds < 120) return `Muitas tentativas seguidas. Aguarde ${seconds} segundo${seconds === 1 ? '' : 's'} e tente novamente.`;
  return `Muitas tentativas. Aguarde ${Math.ceil(seconds / 60)} minutos e tente novamente.`;
}

/** Login normalizado: Unicode NFC, sem espaços nas pontas, minúsculas. */
export function normalizeLogin(login) {
  return typeof login === 'string' ? login.normalize('NFC').trim().toLowerCase() : '';
}

// Hash real de uma senha aleatória que ninguém conhece (gerado uma vez): equaliza o tempo de resposta quando o
// usuário não existe, para o tempo não revelar quais logins existem.
let dummyHash;
const getDummyHash = () => (dummyHash ??= hashPassword(randomBytes(32).toString('base64')));

/**
 * Dois limites, contados ANTES de qualquer espera (requisições simultâneas não escapam):
 * - por conta: origem + login (protege uma conta contra tentativas de uma origem);
 * - só a origem (protege contra tentar muitos logins diferentes a partir da mesma origem).
 * E9 (revisão técnica de 07/11/2026, 2.5): os dois são de ATRASO PROGRESSIVO (progressive-delay.js), não de bloqueio de
 * 15 min. Com o limite por origem desligado (PULSO_LOGIN_LIMITE_POR_IP=0, quando o IP que chega é o mesmo para todos), a
 * chave da conta passa a ser só o login: a origem não identifica ninguém, e a espera (no máximo 1 min) é o que protege a
 * conta — quem tenta a senha de outra pessoa consegue, no pior caso, fazê-la esperar até 1 min, nunca trancá-la.
 *   clock — relógio das regras de senha (b5; data simulada só em desenvolvimento/teste).
 * @param {{ credentials: { findByLogin(login: string): Promise<{ userId: string, passwordHash: string, active: boolean, sessionVersion?: number }|null> },
 *           accountLimiter: ReturnType<typeof import('./attempt-limiter.js').createAttemptLimiter>,
 *           originLimiter: ReturnType<typeof import('./attempt-limiter.js').createAttemptLimiter> }} deps
 */
export function createAuthenticationService({ credentials, accountLimiter, originLimiter, clock = () => new Date() }) {
  return Object.freeze({
    /**
     * @param {{ login: unknown, password: unknown, clientKey: string }} input clientKey = origem da requisição (IP do cliente)
     * @returns {Promise<{ userId: string, sessionVersion: number }>}
     */
    async login({ login, password, clientKey }) {
      const normalized = normalizeLogin(login);
      const tooLong = normalized.length > LOGIN_MAX_LENGTH;
      // Login longo demais nunca vira chave (memória); conta só para a origem.
      const loginKey = tooLong ? '' : normalized;
      const accountKey = originLimiter.disabled ? `login|${loginKey}` : `${clientKey}|${loginKey}`;
      if (!originLimiter.tryAcquire(clientKey)) {
        throw new TooManyAttemptsError(originLimiter.retryAfterSeconds(clientKey));
      }

      if (!accountLimiter.tryAcquire(accountKey)) {
        throw new TooManyAttemptsError(accountLimiter.retryAfterSeconds(accountKey));
      }

      const valid = normalized !== '' && !tooLong && typeof password === 'string';
      const record = valid ? await credentials.findByLogin(normalized) : null;
      const passwordMatches = await verifyPassword(
        typeof password === 'string' ? password : '',
        record?.passwordHash ?? (await getDummyHash()),
      );

      if (!record || !passwordMatches || record.active !== true) {
        throw new AuthenticationError(); // as tentativas já foram contadas
      }

      accountLimiter.reset(accountKey);
      originLimiter.release(clientKey); // login certo não consome o limite da origem
      // b5: provisória vencida não entra (a troca no 1º acesso exige uma provisória válida).
      if (record.mustChangePassword && record.temporaryPasswordExpiresAt && new Date(record.temporaryPasswordExpiresAt) < clock()) {
        throw new ProvisionalPasswordExpiredError();
      }

      return { userId: record.userId, sessionVersion: record.sessionVersion ?? 0 };
    },
  });
}
