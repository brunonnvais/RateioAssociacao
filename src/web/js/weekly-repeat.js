// C2 (fluxo do Pedro; E9.1): "+ Repetir semanal" no gerador. A partir de uma ocorrência (queda e retorno com data e hora),
// as seguintes a cada 7 dias, com a mesma hora e a mesma duração, SÓ enquanto a queda cair no mês aberto (DA-17: a
// ocorrência entra no mês pela data da queda; o SIGA criava datas de outro mês). Só sugere linhas na tela: a pessoa revê e
// grava; o servidor confere tudo de novo. Sem DOM (testável no node:test).

// segundos zerados são aceitos (navegadores de celular mandam :00, e o servidor aceita; revisão da E9.1, B3)
const LOCAL = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::00(?:\.0+)?)?$/;
const minutes = (value) => String(value ?? '').slice(0, 16);

/** "AAAA-MM-DDTHH:MM" → milissegundos (UTC como relógio de parede: sem horário de verão no meio da conta). */
function toWall(value) {
  const match = LOCAL.exec(String(value ?? ''));
  if (!match) return null;
  const [, y, mo, d, h, mi] = match.map(Number);
  const ms = Date.UTC(y, mo - 1, d, h, mi);
  const back = new Date(ms);
  // recusa datas que o navegador não geraria (ex.: 31/02)
  return back.getUTCDate() === d && back.getUTCMonth() === mo - 1 ? ms : null;
}

const fromWall = (ms) => new Date(ms).toISOString().slice(0, 16);
const WEEK = 7 * 24 * 3_600_000;

/**
 * @param {{ queda: string, retorno: string }} occurrence a ocorrência de origem (datetime-local)
 * @param {string} month AAAA-MM, o mês aberto da tela
 * @param {string[]} [existing] quedas que já estão na lista (não repete a mesma data e hora)
 * @returns {{ ok: true, rows: Array<{ queda: string, retorno: string }> } | { ok: false, reason: string }}
 */
export function weeklyRepeats(occurrence, month, existing = []) {
  const start = toWall(occurrence?.queda);
  const end = toWall(occurrence?.retorno);
  if (start === null || end === null) return { ok: false, reason: 'Preencha a queda e o retorno (data e hora) antes de repetir.' };
  if (end <= start) return { ok: false, reason: 'O retorno precisa ser depois da queda.' };
  if (!minutes(occurrence.queda).startsWith(`${month}-`)) {
    return { ok: false, reason: 'A queda de origem precisa estar no mês desta tela.' };
  }

  const taken = new Set(existing.map(minutes));
  const rows = [];
  for (let at = start + WEEK; fromWall(at).startsWith(`${month}-`); at += WEEK) {
    const queda = fromWall(at);
    if (!taken.has(queda)) rows.push({ queda, retorno: fromWall(at + (end - start)) });
  }

  return rows.length > 0 ? { ok: true, rows } : { ok: false, reason: 'Não há próxima semana dentro deste mês.' };
}
