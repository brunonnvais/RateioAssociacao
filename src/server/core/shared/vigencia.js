// Vigência por competência (DA-44): meses AAAA-MM, início incluso, fim opcional (nulo = em aberto). Usada nos cadastros
// (grupos, fiscal e códigos do cliente), nos parâmetros e nas distribuições. Regra pura: sem banco nem relógio.
import { ValidationError } from './errors.js';

export const MONTH = /^(\d{4})-(0[1-9]|1[0-2])$/;

/**
 * Mês (AAAA-MM) de um instante no horário de Brasília (achado B2 da revisão): em UTC, o último dia do mês depois das 21h já
 * seria o mês seguinte. O instante vem do relógio injetado; aqui é só formatação.
 */
export const monthInSaoPaulo = (date) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit' }).format(date);

export const isMonth = (value) => typeof value === 'string' && MONTH.test(value);

/** Mês anterior ("2026-01" → "2025-12"). */
export function previousMonth(month) {
  const [, year, mm] = MONTH.exec(month);
  const m = Number(mm);
  return m === 1 ? `${Number(year) - 1}-12` : `${year}-${String(m - 1).padStart(2, '0')}`;
}

/** Mês seguinte ("2026-12" → "2027-01"). */
export function nextMonth(month) {
  const [, year, mm] = MONTH.exec(month);
  const m = Number(mm);
  return m === 12 ? `${Number(year) + 1}-01` : `${year}-${String(m + 1).padStart(2, '0')}`;
}

/** "2026-09" → "09/2026" (tela). */
export const monthLabel = (month) => (isMonth(month) ? `${month.slice(5)}/${month.slice(0, 4)}` : String(month ?? ''));

/** O período vale no mês? (comparação de texto AAAA-MM = ordem cronológica). */
export const covers = (period, month) => period.inicio <= month && (period.fim === null || period.fim === undefined || month <= period.fim);

/**
 * Confere início/fim e que os períodos de um mesmo grupo não se sobrepõem. Lança ValidationError com o campo e o motivo.
 * @param {{ inicio: string, fim?: string|null }[]} periods
 * @param {(period: object) => string} groupOf chave que separa os períodos que não podem se sobrepor (ex.: o grupo)
 * @param {{ field: string, label: (period: object) => string }} context nome do campo e rótulo de um período para a mensagem
 */
export function assertPeriods(periods, groupOf, { field, label }) {
  for (const period of periods) {
    if (!isMonth(period.inicio)) {
      throw new ValidationError('invalid-month', `${label(period)}: informe o mês de início (AAAA-MM).`, { field });
    }

    if (period.fim !== null && period.fim !== undefined && (!isMonth(period.fim) || period.fim < period.inicio)) {
      throw new ValidationError('invalid-month', `${label(period)}: o fim (AAAA-MM) não pode ser antes do início.`, { field });
    }
  }

  const byGroup = new Map();
  for (const period of periods) {
    const key = groupOf(period);
    if (!byGroup.has(key)) byGroup.set(key, []);
    byGroup.get(key).push(period);
  }

  for (const list of byGroup.values()) {
    const sorted = [...list].sort((a, b) => a.inicio.localeCompare(b.inicio));
    for (let index = 1; index < sorted.length; index += 1) {
      const before = sorted[index - 1];
      if (before.fim === null || before.fim === undefined || before.fim >= sorted[index].inicio) {
        throw new ValidationError(
          'overlapping-periods',
          `${label(sorted[index])}: a vigência se sobrepõe a outra (${monthLabel(before.inicio)} a ${before.fim ? monthLabel(before.fim) : 'em aberto'}).`,
          { field },
        );
      }
    }
  }
}

/** O período que vale no mês, ou null. */
export const effectiveAt = (periods, month) => periods.find((period) => covers(period, month)) ?? null;
