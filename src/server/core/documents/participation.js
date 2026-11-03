// Participação no rateio com letras sorteadas (DA-26; achado M04 do SIGA, que usava a posição fixa): a cada documento, os OUTROS
// participantes recebem as letras A, B, C… numa ordem sorteada (o sorteio é injetado: o núcleo não usa aleatório); a lista sai
// em ordem de letra, para a posição não revelar ninguém; o próprio cliente aparece pelo nome, "(você)". O mapa letra → cliente
// volta para o registro interno da emissão. Puro.
const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';

/**
 * @param {{ clienteId: string, clientName: string, participants: Array<{ clienteId: string, pct: string }>,
 *           shuffle: (ids: string[]) => string[] }} input  pct já formatado
 * @returns {{ participacao: Array<{ nome: string, pct: string, voce: boolean }>, letras: Record<string, string> }}
 */
export function lettered({ clienteId, clientName, participants, shuffle }) {
  const others = participants.filter((p) => p.clienteId !== clienteId);
  const order = shuffle(others.map((p) => p.clienteId));
  const letterOf = new Map(order.map((id, index) => [id, letterAt(index)]));
  const self = participants.find((p) => p.clienteId === clienteId);
  return {
    participacao: [
      ...(self ? [{ nome: clientName, pct: self.pct, voce: true }] : []),
      ...others.map((p) => ({ nome: letterOf.get(p.clienteId), pct: p.pct, voce: false })).sort((a, b) => a.nome.localeCompare(b.nome)),
    ],
    letras: Object.fromEntries(order.map((id) => [letterOf.get(id), id])),
  };
}

/** A, B, …, Z, AA, AB… (mais de 26 participantes). */
function letterAt(index) {
  let text = '';
  let n = index;
  do {
    text = LETTERS[n % 26] + text;
    n = Math.floor(n / 26) - 1;
  } while (n >= 0);
  return text;
}
