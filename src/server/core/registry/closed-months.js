// DA-47 (Bruno, 29/10/2026): o que valeu num mês FECHADO não muda. Grupo, imposto/NF e códigos do cliente entram no cálculo
// e têm vigência; uma alteração só passa se, em cada mês fechado, o valor vigente antes e depois for o MESMO. Assim valem
// a linha nova a partir do mês aberto e o encerramento de uma vigência com fim num mês aberto, e é recusado o que
// reescreveria um mês fechado (linha nova, alterada ou removida que o cubra). Função pura: os meses fechados vêm de fora.
import { covers } from '../shared/vigencia.js';

/** Valor vigente de uma família de linhas num mês, em texto comparável (várias linhas ao mesmo tempo: em ordem). */
const valueAt = (lines, month, keyOf) =>
  lines
    .filter((line) => covers(line, month))
    .map(keyOf)
    .sort()
    .join(';');

/**
 * Famílias de atributos do cliente que entram no cálculo. `rateios`: em que rateios o valor conta ('TODOS' = todos os que
 * cobram o cliente; ou só o rateio da própria linha, como o código CV/UC).
 */
const FAMILIES = Object.freeze([
  { field: 'grupos', label: 'O grupo do cliente', lines: (c) => c.grupos, key: (p) => p.grupoId, scope: 'TODOS' },
  { field: 'fiscal', label: 'O imposto/NF do cliente', lines: (c) => c.fiscal, key: (p) => `${p.emiteNf}|${p.pctImposto}`, scope: 'TODOS' },
  {
    field: 'codigos',
    label: 'O código CV/UC do cliente',
    lines: (c) => c.codigos,
    key: (p) => `${p.tipo}|${p.codigo}`,
    scope: 'LINHA',
  },
]);

/**
 * Primeira mudança que reescreveria um mês fechado, ou null.
 * @param {{ grupos: object[], fiscal: object[], codigos: object[] } | null} before cliente atual (null = cliente novo)
 * @param {{ grupos: object[], fiscal: object[], codigos: object[] }} after
 * @param {Array<{ mes: string, rateio: string }>} closed rateios fechados, por mês
 * @returns {{ field: string, label: string, mes: string, rateio: string } | null}
 */
export function closedMonthViolation(before, after, closed) {
  const empty = { grupos: [], fiscal: [], codigos: [] };
  const old = before ?? empty;
  for (const { mes, rateio } of [...closed].sort((a, b) => a.mes.localeCompare(b.mes) || a.rateio.localeCompare(b.rateio))) {
    for (const family of FAMILIES) {
      const pick = (client) => family.lines(client).filter((line) => family.scope === 'TODOS' || line.rateio === rateio);
      if (valueAt(pick(old), mes, family.key) !== valueAt(pick(after), mes, family.key)) {
        return { field: family.field, label: family.label, mes, rateio };
      }
    }
  }

  return null;
}
