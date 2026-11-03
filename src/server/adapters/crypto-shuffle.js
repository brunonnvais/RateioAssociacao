// Sorteio das letras dos demonstrativos (DA-26): embaralhamento de Fisher–Yates com o gerador criptográfico do Node. Fica num
// adapter porque o núcleo não usa aleatório (teste de arquitetura): a emissão recebe esta função pronta.
import { randomInt } from 'node:crypto';

/** @template T @param {T[]} items @returns {T[]} uma cópia embaralhada */
export function cryptoShuffle(items) {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = randomInt(i + 1);
    [out[i], out[j]] = [out[j], out[i]];
  }

  return out;
}
