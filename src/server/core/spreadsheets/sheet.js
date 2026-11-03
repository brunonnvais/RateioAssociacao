// Peças do modelo do Excel interno (E6, docs/planos/e6-saidas-conferencia.md, seção 4): uma aba é uma lista de linhas; a célula é
// texto, número ou fórmula viva com o valor já calculado (o adapter só escreve). Endereços em A1, linhas a partir de 1. Puro.
import { toFixed } from '../money/rational.js';

/** 0 → A, 25 → Z, 26 → AA. */
export function column(index) {
  let text = '';
  let n = index;
  do {
    text = String.fromCharCode(65 + (n % 26)) + text;
    n = Math.floor(n / 26) - 1;
  } while (n >= 0);
  return text;
}

/** Endereço "B7" (coluna a partir de 0, linha a partir de 1); absoluto com fixed = true ("$B$7"). */
export const at = (col, row, fixed = false) => (fixed ? `$${column(col)}$${row}` : `${column(col)}${row}`);

/** Racional exato → número para mostrar (10 casas; o valor de verdade é o do sistema, ao lado). */
export const num = (rational) => Number(toFixed(rational, 10));
export const cents = (value) => Number(BigInt(value)) / 100;

export const FORMAT = Object.freeze({ money: '#,##0.00', pct: '0.00%', rate: '0.0000000000', kwh: '#,##0.00', hours: '0.00' });
/** Fórmula viva com o valor calculado (v) e o formato. */
export const formula = (f, v, z = FORMAT.money) => ({ f, v, z });

/** Aba em construção: add devolve o número da linha (a partir de 1), para as fórmulas. */
export function createSheet(nome, larguras = []) {
  const linhas = [];
  return {
    nome,
    larguras,
    linhas,
    add(row = []) {
      linhas.push(row);
      return linhas.length;
    },
  };
}
