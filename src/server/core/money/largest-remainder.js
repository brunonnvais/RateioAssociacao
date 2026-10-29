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
