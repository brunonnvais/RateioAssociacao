// Login próprio (base: PeopleFlow F-01): hash de senha com scrypt (biblioteca padrão do Node), sal aleatório por senha,
// comparação em tempo constante. Formato armazenado: scrypt$N$r$p$<sal base64>$<hash base64>.
// [DECISÃO TÉCNICA DE SEGURANÇA] parâmetros e política mínima de senha (a casa não informou política).
import { randomBytes, scrypt as scryptCallback, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { ValidationError } from '../shared/errors.js';

const scrypt = promisify(scryptCallback);
const PARAMS = Object.freeze({ N: 2 ** 15, r: 8, p: 1, keyLength: 64 });
const MAX_MEMORY = 64 * 1024 * 1024;

export const PASSWORD_MIN_LENGTH = 12;
export const PASSWORD_MAX_LENGTH = 200;

/** Política mínima ao DEFINIR senha (não se aplica à tentativa de login, que só falha genericamente). */
export function assertPasswordPolicy(password) {
  if (typeof password !== 'string' || password.length < PASSWORD_MIN_LENGTH || password.length > PASSWORD_MAX_LENGTH) {
    throw new ValidationError('weak-password', `A senha deve ter de ${PASSWORD_MIN_LENGTH} a ${PASSWORD_MAX_LENGTH} caracteres.`, {
      field: 'senha',
    });
  }
}

export async function hashPassword(password) {
  assertPasswordPolicy(password);
  const salt = randomBytes(16);
  const hash = await scrypt(password.normalize('NFC'), salt, PARAMS.keyLength, {
    N: PARAMS.N,
    r: PARAMS.r,
    p: PARAMS.p,
    maxmem: MAX_MEMORY,
  });
  return ['scrypt', PARAMS.N, PARAMS.r, PARAMS.p, salt.toString('base64'), hash.toString('base64')].join('$');
}

/** true se a senha confere com o hash armazenado. Formato inválido ou senha não textual → false (nunca lança). */
export async function verifyPassword(password, stored) {
  if (typeof password !== 'string' || password.length > PASSWORD_MAX_LENGTH || typeof stored !== 'string') {
    return false;
  }

  const [scheme, n, r, p, saltText, hashText] = stored.split('$');
  if (scheme !== 'scrypt' || !saltText || !hashText) {
    return false;
  }

  const expected = Buffer.from(hashText, 'base64');
  try {
    const actual = await scrypt(password.normalize('NFC'), Buffer.from(saltText, 'base64'), expected.length, {
      N: Number(n),
      r: Number(r),
      p: Number(p),
      maxmem: MAX_MEMORY,
    });
    return actual.length === expected.length && timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}
