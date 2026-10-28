// Validação e normalização de valores simples (texto, data, CPF), sem dependência externa.
import { ValidationError } from './errors.js';

/** [DECISÃO TÉCNICA DE SEGURANÇA] limite técnico de texto livre; não é regra de negócio. */
export const MAX_TEXT_LENGTH = 200;

/** Remove espaços nas pontas e colapsa espaços internos. */
export function normalizeText(value) {
  return typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : value;
}

/** Texto obrigatório, normalizado. */
export function requireText(value, field) {
  const text = normalizeText(value);
  if (typeof text !== 'string' || text === '') {
    throw new ValidationError('required', `Informe o campo "${field}".`, { field });
  }

  if (text.length > MAX_TEXT_LENGTH) {
    throw new ValidationError('too-long', `O campo "${field}" excede ${MAX_TEXT_LENGTH} caracteres.`, { field });
  }

  return text;
}

/**
 * Chave funcional comparada como no banco (collation utf8mb4_0900_as_ci da chave do colaborador): SEM diferenciar
 * maiúsculas e minúsculas, acentos DIFERENCIADOS. Usada pela memória e pelo importador (repetição dentro do arquivo);
 * teste de contrato contra o MySQL real.
 */
export function caseInsensitiveKey(value) {
  return String(value).normalize('NFC').toUpperCase();
}

/** Comparação tolerante a maiúsculas, acentos e espaços (ex.: função do cadastro × cargo do eSocial). */
export function comparableText(value) {
  return normalizeText(String(value ?? ''))
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toUpperCase();
}

/** true se a data de calendário existe (ex.: 2026-02-30 não existe). */
function isCalendarDate(year, month, day) {
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

/**
 * Data em aaaa-mm-dd ou dd/mm/aaaa → aaaa-mm-dd. Retorna null se inválida.
 * @param {unknown} value
 */
export function parseDate(value) {
  const text = normalizeText(String(value ?? ''));
  let match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  let year, month, day;
  if (match) {
    [, year, month, day] = match.map(Number);
  } else {
    match = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(text);
    if (!match) {
      return null;
    }

    [, day, month, year] = match.map(Number);
  }

  if (!isCalendarDate(year, month, day)) {
    return null;
  }

  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/** Data obrigatória e válida. */
export function requireDate(value, field) {
  const date = parseDate(value);
  if (!date) {
    throw new ValidationError('invalid-date', `O campo "${field}" não é uma data válida (use dd/mm/aaaa).`, { field });
  }

  return date;
}

/** Somente os dígitos do CPF. */
export function cpfDigits(value) {
  return String(value ?? '').replace(/\D/g, '');
}

/** Valida os dígitos verificadores do CPF. Sequências repetidas (000…, 111…) são inválidas. */
export function isValidCpf(value) {
  // Só 11 dígitos ou o formato 000.000.000-00: qualquer outro texto na célula é inválido.
  if (!/^(\d{11}|\d{3}\.\d{3}\.\d{3}-\d{2})$/.test(normalizeText(String(value ?? '')))) {
    return false;
  }

  const digits = cpfDigits(value);
  if (digits.length !== 11 || /^(\d)\1{10}$/.test(digits)) {
    return false;
  }

  const checkDigit = (length) => {
    let sum = 0;
    for (let index = 0; index < length; index += 1) {
      sum += Number(digits[index]) * (length + 1 - index);
    }

    const rest = (sum * 10) % 11;
    return rest === 10 ? 0 : rest;
  };

  return checkDigit(9) === Number(digits[9]) && checkDigit(10) === Number(digits[10]);
}

/** Cópia profunda congelada (registros devolvidos pelo núcleo não podem ser alterados por quem os recebe). */
export function deepFreeze(value) {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const item of Object.values(value)) {
      deepFreeze(item);
    }
  }

  return value;
}

/** Cópia profunda de dados simples (JSON). */
export function clone(value) {
  return value === undefined ? undefined : structuredClone(value);
}

/** CPF de 11 dígitos no formato de exibição 000.000.000-00. */
export function formatCpf(value) {
  const digits = cpfDigits(value);
  return digits.length === 11 ? `${digits.slice(0, 3)}.${digits.slice(3, 6)}.${digits.slice(6, 9)}-${digits.slice(9)}` : null;
}

/**
 * CPF mascarado para quem não tem a permissão de vê-lo: só o miolo aparece (***.456.789-**).
 * [DECISÃO TÉCNICA DE SEGURANÇA] (plano b2). Sem CPF, devolve null.
 */
export function maskCpf(value) {
  const digits = cpfDigits(value);
  return digits.length === 11 ? `***.${digits.slice(3, 6)}.${digits.slice(6, 9)}-**` : null;
}

/**
 * M-01 / M-06 (Meire, 19/10): nome normalizado para comparar com o Alterdata — maiúsculas, sem acento, sem espaço duplo nem
 * nas pontas. Chave do DE → PARA (Departamento) e da checagem do cargo no eSocial.
 */
export const foldedName = (text) =>
  String(text ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/\s+/g, ' ')
    .trim();
