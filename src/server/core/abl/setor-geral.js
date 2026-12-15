// NSI-34 (SIGA v39.46): o "Setor Geral" automático. A área de cada cliente no grupo do Setor Geral deixa de ser digitada e
// passa a ser a SOMA das áreas dele nos grupos somados (no SIGA: G1 + G2 + G2 ADM + G3 + Diversos), só leitura. Quais grupos
// são o Setor Geral e os somados vêm de parâmetros com vigência (zero constante de negócio no código); sem os dois
// parâmetros, nada muda (a área digitada vale, como antes). A regra DA-21 continua: um grupo de origem por cliente em cada
// lançamento — aqui só se calcula a área do cliente NO grupo do Setor Geral. Puro: sem banco, rede nem relógio.
import { add, compare, fromDecimal, toFixed, ZERO } from '../money/rational.js';

export const SETOR_GERAL_KEYS = Object.freeze({
  grupo: 'abl.setor_geral_grupo',
  somados: 'abl.setor_geral_grupos_somados',
});

/** Texto decimal canônico (sem zeros à direita), como as áreas gravadas ("1234.5"). */
function decimalText(value) {
  const fixed = toFixed(value, 6);
  return fixed.includes('.') ? fixed.replace(/0+$/, '').replace(/\.$/, '') : fixed;
}

const codes = (text) =>
  String(text ?? '')
    .split(/[,;+]/)
    .map((code) => code.trim().toUpperCase())
    .filter(Boolean);

/**
 * A regra do mês a partir dos parâmetros (códigos dos grupos) e dos grupos cadastrados, ou null (desligada).
 * @param {{ grupo: string|null, somados: string|null }} values  os valores dos parâmetros no mês
 * @param {Array<{ id: string, code: string, name?: string }>} groups
 * @returns {{ grupoId: string, somados: string[], rotulo: string, faltando: string[] } | null}
 */
export function setorGeralRule(values, groups) {
  const [grupoCode] = codes(values?.grupo);
  const somadosCodes = codes(values?.somados);
  if (!grupoCode || somadosCodes.length === 0) return null;
  const byCode = new Map(groups.map((g) => [String(g.code).toUpperCase(), g]));
  const grupo = byCode.get(grupoCode);
  if (!grupo) return null;
  const somados = somadosCodes.filter((code) => code !== grupoCode && byCode.has(code)).map((code) => byCode.get(code));
  if (somados.length === 0) return null;
  return {
    grupoId: grupo.id,
    somados: somados.map((g) => g.id),
    rotulo: somados.map((g) => (g.name && String(g.name).trim()) || g.code).join(' + '),
    faltando: somadosCodes.filter((code) => code !== grupoCode && !byCode.has(code)),
  };
}

/**
 * Troca as áreas digitadas no grupo do Setor Geral pela soma das áreas do cliente nos grupos somados.
 * - % fixo digitado no Setor Geral continua valendo (não é área: não se soma).
 * - Cliente com área nos somados e sem linha no Setor Geral entra com a soma (a linha é calculada).
 * - Área digitada antes que não bate com a soma vira aviso (vale a soma); digitada sem área nos somados, também (sai).
 * - Desmarcado por padrão (vacância, "Outros", DA-21) se qualquer área somada dele estiver desmarcada.
 * @param {object[]} areas as áreas vigentes no mês (cadastro do ABL)
 * @param {ReturnType<typeof setorGeralRule>} rule
 * @returns {{ areas: object[], avisos: Array<{ clienteId: string, digitada: string|null, soma: string }> }}
 */
export function applySetorGeral(areas, rule) {
  if (!rule) return { areas, avisos: [] };
  const somados = new Set(rule.somados);
  const sums = new Map(); // clienteId → { total, marcado }
  for (const area of areas) {
    if (!somados.has(area.grupoId) || area.ativo === false || area.areaM2 === null || area.areaM2 === undefined) continue;
    const current = sums.get(area.clienteId) ?? { total: ZERO, marcado: true };
    current.total = add(current.total, fromDecimal(String(area.areaM2)));
    current.marcado = current.marcado && area.marcadoPorPadrao !== false;
    sums.set(area.clienteId, current);
  }

  const out = [];
  const avisos = [];
  const typed = new Map();
  for (const area of areas) {
    if (area.grupoId !== rule.grupoId) {
      out.push(area);
      continue;
    }

    if (area.pctFixo !== null && area.pctFixo !== undefined) {
      out.push(area); // % fixo: fica como está
      typed.set(area.clienteId, 'fixo');
      continue;
    }

    typed.set(area.clienteId, area);
  }

  for (const [clienteId, sum] of sums) {
    const own = typed.get(clienteId);
    if (own === 'fixo') continue;
    const soma = decimalText(sum.total);
    if (own && compare(fromDecimal(String(own.areaM2)), sum.total) !== 0) {
      avisos.push({ clienteId, digitada: decimalText(fromDecimal(String(own.areaM2))), soma });
    }

    out.push({
      ...(own ?? { id: `setor-geral:${clienteId}`, vigenciaId: null, clienteId, grupoId: rule.grupoId, ordem: 1, ativo: true }),
      areaM2: soma,
      pctFixo: null,
      marcadoPorPadrao: sum.marcado && (own ? own.marcadoPorPadrao !== false : true),
      calculada: true,
    });
  }

  for (const [clienteId, own] of typed) {
    if (own !== 'fixo' && !sums.has(clienteId)) {
      avisos.push({ clienteId, digitada: decimalText(fromDecimal(String(own.areaM2))), soma: '0' });
    }
  }

  return { areas: out, avisos };
}
