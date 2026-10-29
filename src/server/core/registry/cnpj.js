// CNPJ do cliente (base: PeopleFlow A15): dígitos verificadores, aceitando o CNPJ alfanumérico (IN RFB 2.229/2024) — os 12
// primeiros caracteres podem ser letras maiúsculas ou números; os 2 últimos (dígitos verificadores) são números.

/** Só letras e números, em maiúsculas (pontuação e espaços saem). */
export const cnpjChars = (value) =>
  String(value ?? '')
    .replace(/[^\p{L}\p{N}]/gu, '')
    .replace(/[a-z]/g, (char) => char.toUpperCase());

export const CNPJ_PATTERN = /^[0-9A-Z]{12}\d{2}$/;
const repeated = (chars) => /^(.)\1+$/.test(chars);
/** Valor do caractere no cálculo do dígito: código ASCII − 48 (0–9 → 0–9; A → 17 … Z → 42). */
const charValue = (char) => char.charCodeAt(0) - 48;

function mod11(chars, weights) {
  const total = weights.reduce((acc, weight, index) => acc + charValue(chars[index]) * weight, 0);
  const rest = total % 11;
  return rest < 2 ? 0 : 11 - rest;
}

const WEIGHTS_1 = [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
const WEIGHTS_2 = [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];

/** Os 2 dígitos verificadores para uma base de 12 caracteres. */
export function cnpjCheckDigits(base12) {
  const first = mod11(base12, WEIGHTS_1);
  return `${first}${mod11(`${base12}${first}`, WEIGHTS_2)}`;
}

export function isValidCnpj(value) {
  const chars = cnpjChars(value);
  return CNPJ_PATTERN.test(chars) && !repeated(chars) && chars.slice(12) === cnpjCheckDigits(chars.slice(0, 12));
}

/** "12345678000195" → "12.345.678/0001-95" (também alfanumérico). */
export const formatCnpj = (chars) =>
  CNPJ_PATTERN.test(chars)
    ? `${chars.slice(0, 2)}.${chars.slice(2, 5)}.${chars.slice(5, 8)}/${chars.slice(8, 12)}-${chars.slice(12)}`
    : chars;
