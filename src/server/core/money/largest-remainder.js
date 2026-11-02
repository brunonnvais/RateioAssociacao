// Fechamento de um pool pelo MAIOR RESTO (prompt, regra 4; plano, seção 1). Cada parcela exata vira centavos de modo que a
// soma das parcelas seja EXATAMENTE o total do pool arredondado (meio para cima). Os centavos que faltam vão para as parcelas
// com a maior fração de centavo descartada; empate pela ordem recebida (a do cadastro de clientes). Vale com parcelas
// negativas (ajustes, descontos): o piso é em direção a −∞ e o resto fica sempre em [0, 1).
import { compare, floor, mul, ratio, sub, sum, toCents } from './rational.js';

const HUNDRED = ratio(100n);

/**
 * @param {{ key: string, exact: { n: bigint, d: bigint } }[]} parts parcelas exatas, na ordem de desempate
 * @returns {{ total: bigint, cents: Map<string, bigint> }} total do pool em centavos e cada parcela em centavos
 */
export function largestRemainder(parts) {
  const keys = new Set();
  for (const part of parts) {
    if (keys.has(part.key)) throw new TypeError(`Parcela repetida no pool: ${part.key}`);
    keys.add(part.key);
  }

  const total = toCents(sum(parts.map((part) => part.exact)));
  const rows = parts.map((part, index) => {
    const scaled = mul(part.exact, HUNDRED);
    const base = floor(scaled);
    return { key: part.key, index, base, remainder: sub(scaled, ratio(base)) };
  });
  let missing = total - rows.reduce((acc, row) => acc + row.base, 0n);
  // 0 ≤ missing ≤ quantidade de parcelas (o total é o arredondamento da soma; a soma dos pisos é ≤ o piso da soma).
  const order = [...rows].sort((a, b) => compare(b.remainder, a.remainder) || a.index - b.index);
  const cents = new Map(rows.map((row) => [row.key, row.base]));
  for (const row of order) {
    if (missing <= 0n) break;
    cents.set(row.key, cents.get(row.key) + 1n);
    missing -= 1n;
  }

  return { total, cents };
}

/**
 * Maior resto para um total JÁ DADO (ex.: o total do cliente que saiu do pool geral, e as colunas dele precisam somar
 * exatamente isso). Os centavos que faltam vão para as maiores frações; os que sobram saem das menores. Desempate pela ordem
 * recebida.
 * @param {bigint} target total em centavos
 * @param {{ key: string, exact: { n: bigint, d: bigint } }[]} parts
 * @returns {Map<string, bigint>}
 */
export function largestRemainderTo(target, parts) {
  const rows = parts.map((part, index) => {
    const scaled = mul(part.exact, HUNDRED);
    const base = floor(scaled);
    return { key: part.key, index, base, remainder: sub(scaled, ratio(base)) };
  });
  const cents = new Map(rows.map((row) => [row.key, row.base]));
  if (rows.length === 0) return cents;
  let missing = target - rows.reduce((acc, row) => acc + row.base, 0n);
  const up = [...rows].sort((a, b) => compare(b.remainder, a.remainder) || a.index - b.index);
  const down = [...up].reverse();
  for (let i = 0; missing > 0n; i += 1, missing -= 1n) {
    const row = up[i % up.length];
    cents.set(row.key, cents.get(row.key) + 1n);
  }

  for (let i = 0; missing < 0n; i += 1, missing += 1n) {
    const row = down[i % down.length];
    cents.set(row.key, cents.get(row.key) - 1n);
  }

  return cents;
}
