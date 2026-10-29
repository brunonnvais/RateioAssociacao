// Aritmética EXATA para os rateios (plano, seção 1; prompt, regra 4): racional em BigInt (numerador/denominador), sem ponto
// flutuante. Entra como decimal em texto (o que vem do banco e do leitor pt-BR) e sai em centavos (BigInt), arredondando
// SÓ na linha final — meio para cima, afastando do zero, como o ARRED do Excel (DA-25). O resíduo de centavos de um pool é
// distribuído pelo maior resto (largest-remainder.js), para que linhas, total do cliente e total geral sempre fechem.

const DECIMAL = /^(-)?(\d+)(?:\.(\d+))?$/;

const abs = (value) => (value < 0n ? -value : value);
function gcd(a, b) {
  let x = abs(a);
  let y = abs(b);
  while (y !== 0n) [x, y] = [y, x % y];
  return x;
}

/** Racional normalizado (denominador > 0, fração irredutível). Imutável. */
export function ratio(numerator, denominator = 1n) {
  let n = BigInt(numerator);
  let d = BigInt(denominator);
  if (d === 0n) throw new RangeError('Divisão por zero.');
  if (d < 0n) [n, d] = [-n, -d];
  const g = n === 0n ? d : gcd(n, d);
  return Object.freeze({ n: n / g, d: d / g });
}

export const ZERO = ratio(0n);
export const ONE = ratio(1n);

/** Decimal canônico em texto ("1234.56", "-0.5", "40") → racional exato. Recusa Number e notação científica. */
export function fromDecimal(text) {
  if (typeof text !== 'string') throw new TypeError('Valor decimal deve vir em texto (nunca Number).');
  const match = DECIMAL.exec(text.trim());
  if (!match) throw new RangeError(`Decimal inválido: "${text}".`);
  const [, sign, integer, fraction = ''] = match;
  const n = BigInt(integer + fraction) * (sign ? -1n : 1n);
  return ratio(n, 10n ** BigInt(fraction.length));
}

/** Centavos (BigInt ou inteiro) → racional em reais. */
export const fromCents = (cents) => ratio(BigInt(cents), 100n);

export const add = (a, b) => ratio(a.n * b.d + b.n * a.d, a.d * b.d);
export const sub = (a, b) => ratio(a.n * b.d - b.n * a.d, a.d * b.d);
export const mul = (a, b) => ratio(a.n * b.n, a.d * b.d);
export const div = (a, b) => {
  if (b.n === 0n) throw new RangeError('Divisão por zero.');
  return ratio(a.n * b.d, a.d * b.n);
};
export const neg = (a) => ratio(-a.n, a.d);
export const isZero = (a) => a.n === 0n;
/** -1, 0 ou 1. */
export const compare = (a, b) => {
  const left = a.n * b.d;
  const right = b.n * a.d;
  return left < right ? -1 : left > right ? 1 : 0;
};
export const sum = (values) => values.reduce(add, ZERO);

/** Arredonda para inteiro, meio para cima afastando do zero (2,5 → 3; −2,5 → −3), como o ARRED do Excel. */
export function roundHalfAwayFromZero(value) {
  const negative = value.n < 0n;
  const n = abs(value.n);
  const quotient = n / value.d;
  const remainder = n % value.d;
  const rounded = remainder * 2n >= value.d ? quotient + 1n : quotient;
  return negative ? -rounded : rounded;
}

/** Reais exatos → centavos (BigInt), meio para cima. */
export const toCents = (value) => roundHalfAwayFromZero(mul(value, ratio(100n)));

/** Piso (em direção a −∞) de um racional. */
export function floor(value) {
  const q = value.n / value.d; // BigInt trunca em direção a zero
  return value.n < 0n && q * value.d !== value.n ? q - 1n : q;
}

/** Decimal em texto com `places` casas, arredondado meio para cima (para exibir e para o Excel). */
export function toFixed(value, places) {
  const scaled = roundHalfAwayFromZero(mul(value, ratio(10n ** BigInt(places))));
  const negative = scaled < 0n;
  const digits = abs(scaled)
    .toString()
    .padStart(places + 1, '0');
  const integer = digits.slice(0, digits.length - places);
  const fraction = places > 0 ? `.${digits.slice(-places)}` : '';
  return `${negative ? '-' : ''}${integer}${fraction}`;
}

/** Centavos (BigInt) → "1234.56". */
export const centsToDecimal = (cents) => toFixed(fromCents(cents), 2);
