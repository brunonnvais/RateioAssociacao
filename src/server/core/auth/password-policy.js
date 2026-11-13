// b5 — Política de senha (v2.4 6.6): L6 [DEF] maiúscula, minúscula, número e caractere especial, com tamanho mínimo
// (12 = [PROPOSTA] adotada); P-96 [ASSUNÇÃO]: não conter a parte do e-mail antes do "@" nem repetir as 5 últimas senhas.
// L7 [DEF]: troca obrigatória a cada 90 dias. Vale ao DEFINIR senha (troca, redefinição); o login só falha genericamente.
import { ValidationError } from '../shared/errors.js';
import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH, verifyPassword } from './password.js';

export const PASSWORD_HISTORY_SIZE = 5;
export const PASSWORD_MAX_AGE_DAYS = 90;
export const TEMPORARY_PASSWORD_HOURS = 24; // P-95
/**
 * E9 (revisão técnica de 07/11/2026, 1.1; o "ex.: 30 dias" do pedido do Bruno, 13/11/2026): por quantos dias depois de gerar a
 * senha provisória de alguém o administrador NÃO decide os pedidos feitos com o usuário dessa pessoa (ele viu a senha e poderia
 * ter entrado como ela), e por quantos dias a geração aparece no aviso aos outros administradores.
 */
export const TEMPORARY_PASSWORD_WATCH_DAYS = 30;

const DAY_MS = 24 * 60 * 60 * 1000;

/** Problemas da senha nova, em linguagem simples (todos de uma vez). Nunca repete a senha na mensagem. */
export function passwordProblems(password, { login } = {}) {
  if (typeof password !== 'string') return ['Informe a nova senha.'];
  const problems = [];
  if (password.length < PASSWORD_MIN_LENGTH) problems.push(`A senha precisa ter pelo menos ${PASSWORD_MIN_LENGTH} caracteres.`);
  if (password.length > PASSWORD_MAX_LENGTH) problems.push(`A senha pode ter no máximo ${PASSWORD_MAX_LENGTH} caracteres.`);
  if (!/\p{Lu}/u.test(password)) problems.push('A senha precisa ter uma letra maiúscula.');
  if (!/\p{Ll}/u.test(password)) problems.push('A senha precisa ter uma letra minúscula.');
  if (!/\p{N}/u.test(password)) problems.push('A senha precisa ter um número.');
  if (!/[^\p{L}\p{N}\s]/u.test(password)) problems.push('A senha precisa ter um caractere especial (ex.: ! @ # $ %).');
  const local = typeof login === 'string' ? login.split('@')[0].toLowerCase() : '';
  if (local.length >= 3 && password.toLowerCase().includes(local)) problems.push('A senha não pode conter o seu usuário (e-mail).');
  return problems;
}

/** Lança ValidationError com todos os problemas (campo "novaSenha"). */
export function assertStrongPassword(password, context) {
  const problems = passwordProblems(password, context);
  if (problems.length > 0) {
    throw new ValidationError('weak-password', problems[0], {
      field: 'novaSenha',
      errors: problems.map((message) => ({ field: 'novaSenha', code: 'weak-password', message })),
    });
  }
}

/** A senha nova é igual a uma das últimas (atual + histórico)? */
export async function isRecentPassword(password, hashes) {
  for (const hash of hashes.slice(0, PASSWORD_HISTORY_SIZE)) {
    if (await verifyPassword(password, hash)) return true;
  }

  return false;
}

/**
 * A pessoa precisa trocar a senha agora? 'provisoria' (L4) | 'expirada' (L7, 90 dias) | null.
 * @param {{ mustChangePassword?: boolean, passwordChangedAt?: string|null }} account
 * @param {Date} now relógio das regras de senha (data simulada só em desenvolvimento/teste)
 */
export function passwordChangeReason(account, now) {
  if (account.mustChangePassword) return 'provisoria';
  if (account.passwordChangedAt && now.getTime() - new Date(account.passwordChangedAt).getTime() > PASSWORD_MAX_AGE_DAYS * DAY_MS) {
    return 'expirada';
  }

  return null;
}

/** Senha provisória que atende à política: 16 caracteres, com os quatro tipos garantidos. */
export function generateTemporaryPassword(randomInt) {
  const sets = ['ABCDEFGHJKLMNPQRSTUVWXYZ', 'abcdefghijkmnopqrstuvwxyz', '23456789', '!@#$%&*?'];
  const all = sets.join('');
  const chars = sets.map((set) => set[randomInt(set.length)]);
  while (chars.length < 16) chars.push(all[randomInt(all.length)]);
  for (let index = chars.length - 1; index > 0; index -= 1) {
    const other = randomInt(index + 1);
    [chars[index], chars[other]] = [chars[other], chars[index]];
  }

  return chars.join('');
}
