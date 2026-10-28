// Geradores de dados SINTÉTICOS para testes. Nenhum dado real.

/** CPF com dígitos verificadores corretos, gerado a partir de 9 dígitos de teste (nunca um CPF real conhecido). */
export function syntheticCpf(base9) {
  const digits = String(base9).padStart(9, '0').split('').map(Number);
  for (const length of [9, 10]) {
    let sum = 0;
    for (let index = 0; index < length; index += 1) {
      sum += digits[index] * (length + 1 - index);
    }

    const rest = (sum * 10) % 11;
    digits.push(rest === 10 ? 0 : rest);
  }

  return digits.join('');
}

/** Relógio fixo para testes determinísticos. */
export const fixedClock = () => new Date('2026-10-07T12:00:00Z');

/** Gerador sequencial de ids. */
export function sequentialIds(prefix = 'id') {
  let sequence = 0;
  return () => `${prefix}-${(sequence += 1)}`;
}
