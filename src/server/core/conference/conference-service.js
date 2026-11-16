// Painel de conferência (docs/planos/e6-saidas-conferencia.md, seção 1; plano 3.8 — aqui vale o prompt): os sinais de cada
// rateio do mês, com nível ERRO (bloqueia o fechamento, pela porta conference.errorsOf da competência), ALERTA ou INFO.
// O cálculo do mês é refeito ao vivo com as MESMAS funções puras do cálculo gravado: um controle que recusa o cálculo (soma
// ≠ 100%, controles do lixo, sem tarifa) vira ERRO; os avisos do cálculo viram ALERTA ou INFO. A comparação com o mês anterior
// é pelo calendário (o SIGA usava a posição, 04:162).
import { ValidationError } from '../shared/errors.js';
import { isMonth, monthLabel, previousMonth } from '../shared/vigencia.js';
import { canonicalJson } from '../shared/calculation-record.js';
import { compare, div, fromCents, fromDecimal, mul, ratio, sub, toFixed } from '../money/rational.js';
import { formatarNumeroPtBr } from '../../../shared/numero-ptbr.js';
import { RATEIOS } from '../shared/rateios.js';

export const NIVEIS = Object.freeze({ ERRO: 'ERRO', ALERTA: 'ALERTA', INFO: 'INFO' });
const ORDER = Object.freeze({ ERRO: 0, ALERTA: 1, INFO: 2 });
const reais = (cents) => `R$ ${formatarNumeroPtBr(toFixed(fromCents(cents), 2), { casas: 2 })}`;
/**
 * Avisos do cálculo → nível do painel (plano 3.8: categoria zerada é ALERTA, embora o cálculo do G1+G2 a dê como INFO).
 * Revisão técnica de 07/11/2026 (2.3): valor lançado em item fora do cadastro do mês é ERRO no G3 e no G1+G2 — bloqueia o
 * fechamento até regravar a seção ou zerar o valor de propósito.
 */
const NIVEL_DO_AVISO = Object.freeze({
  'categoria-sem-valor': NIVEIS.ALERTA,
  'item-fora-do-cadastro': NIVEIS.ERRO,
  'custo-fora-do-cadastro': NIVEIS.ERRO,
});
const levelOf = (aviso) => NIVEL_DO_AVISO[aviso.codigo] ?? (aviso.nivel === 'INFO' ? NIVEIS.INFO : NIVEIS.ALERTA);

/**
 * @param {{ authorizer: object, competences: { adjustmentsAt(month: string, rateio: string): Promise<object[]>, get?: Function },
 *           clients: { getClient(id: string): Promise<object|null> },
 *           parameters: { valueAt(key: string, month: string): Promise<string|null> },
 *           calcStore: { latestCalc(month: string, rateio: string): Promise<object|null> },
 *           rateios: Record<string, { gather?(month: string): Promise<object>, calculate?(input: object): object,
 *                                       entriesAt?(month: string): Promise<object>, sameAsPrevious?: Record<string, string>,
 *                                       shareOf?(input: object, clientId: string): object|null,
 *                                       signals?(month: string): Promise<object[]> }> }} deps
 *   sameAsPrevious: seção das entradas → rótulo (ex.: { custos: 'Custos' }); shareOf: a participação contratada do cliente
 *   (0% numa divisão não é "total zero" de erro: é ALERTA, valor zero no mês, sem bloquear o fechamento).
 */
export function createConferenceService({ authorizer, competences, clients, parameters, calcStore, rateios }) {
  const name = async (id) => (await clients.getClient(id))?.shortName ?? '(cliente removido)';

  async function signalsOf(month, rateio) {
    const config = rateios[rateio];
    if (!config) return [];
    if (config.signals) return [...(await config.signals(month)), ...(await adjustmentSignals(month, rateio))];
    const out = [];

    // 1. O cálculo ao vivo: recusa → ERRO (cada motivo); senão, os avisos e o total de cada cliente.
    let input;
    let result = null;
    try {
      input = await config.gather(month);
      result = config.calculate(input);
    } catch (error) {
      if (!(error instanceof ValidationError)) throw error;
      const reasons = Array.isArray(error.details.erros) && error.details.erros.length > 0 ? error.details.erros : [error.message];
      for (const texto of reasons) out.push({ codigo: 'calculo-recusado', nivel: NIVEIS.ERRO, texto: await withNames(texto) });
    }

    if (result) {
      for (const aviso of result.avisos) {
        const prefix = aviso.clienteId ? `${await name(aviso.clienteId)}: ` : '';
        out.push({ codigo: aviso.codigo, nivel: levelOf(aviso), texto: `${prefix}${aviso.texto}` });
      }

      // QA da E6 (parte 2): mês sem nada a cobrar (o gerador sem queda: aviso INFO "sem-ocorrencias") não é erro — os
      // clientes ficam com zero e o mês fecha. Com ocorrências, o cliente zerado segue as regras abaixo (DA-59).
      const nothingToCharge = result.avisos.some((aviso) => aviso.codigo === 'sem-ocorrencias');
      for (const line of result.linhas) {
        if (line.centavos > 0n || (nothingToCharge && line.centavos === 0n)) continue;
        const share = config.shareOf?.(input, line.clienteId);
        if (line.centavos === 0n && share && share.n === 0n) {
          // Bruno, aprovação da E6: ALERTA (amarelo), como o SIGA fazia com "cliente com valor zero"; não bloqueia o fechamento.
          out.push({ codigo: 'sem-participacao', nivel: NIVEIS.ALERTA, texto: `${await name(line.clienteId)} com 0% no mês: valor zero.` });
        } else {
          out.push({
            codigo: 'total-nao-positivo',
            nivel: NIVEIS.ERRO,
            texto: `${await name(line.clienteId)} com total ${reais(line.centavos)}.`,
          });
        }
      }
    }

    // 2. Mês anterior pelo calendário: entradas iguais (ALERTA) e variação do total de cada cliente (ALERTA).
    const previous = previousMonth(month);
    if (config.entriesAt && config.sameAsPrevious) {
      const [now, before] = [await config.entriesAt(month), await config.entriesAt(previous)];
      for (const [section, label] of Object.entries(config.sameAsPrevious)) {
        if (now[section]?.length > 0 && canonicalJson(now[section]) === canonicalJson(before[section])) {
          out.push({ codigo: 'igual-ao-anterior', nivel: NIVEIS.ALERTA, texto: `${label} iguais aos de ${monthLabel(previous)}.` });
        }
      }
    }

    const previousCalc = await calcStore.latestCalc(previous, rateio);
    if (!previousCalc) {
      out.push({ codigo: 'sem-mes-anterior', nivel: NIVEIS.INFO, texto: `Sem cálculo de ${monthLabel(previous)} para comparar.` });
    } else if (result) {
      const limit = await parameters.valueAt('conferencia.variacao_max', month);
      if (limit !== null) {
        const before = new Map(previousCalc.resultado.linhas.map((line) => [line.clienteId, BigInt(line.centavos)]));
        for (const line of result.linhas) {
          const old = before.get(line.clienteId);
          if (!old || old <= 0n) continue;
          const change = div(sub(fromCents(line.centavos), fromCents(old)), fromCents(old));
          const abs = change.n < 0n ? { n: -change.n, d: change.d } : change;
          if (compare(mul(abs, ratio(100n)), fromDecimal(limit)) > 0) {
            const pct = formatarNumeroPtBr(toFixed(mul(change, ratio(100n)), 1));
            out.push({
              codigo: 'variacao',
              nivel: NIVEIS.ALERTA,
              texto: `${await name(line.clienteId)}: ${reais(line.centavos)}, ${pct}% em relação a ${monthLabel(previous)} (${reais(old)}).`,
            });
          }
        }
      }
    }

    return [...out, ...(await adjustmentSignals(month, rateio))];
  }

  /**
   * Ajustes ativos do mês, com a justificativa (INFO). Revisão de 07/11/2026 (1.2): num rateio cujo cálculo não usa ajuste (o
   * ABL, até a DA-74), um ajuste lançado antes da correção é ALERTA: ele não entra em nenhum valor.
   */
  async function adjustmentSignals(month, rateio) {
    const applied = competences.adjustmentsApply?.(rateio) ?? true;
    const out = [];
    for (const a of await competences.adjustmentsAt(month, rateio)) {
      const valor =
        a.valorCentavos !== null && a.valorCentavos !== undefined ? reais(a.valorCentavos) : `${formatarNumeroPtBr(a.kwh ?? '0')} kWh`;
      const texto = `Ajuste de ${valor} para ${await name(a.clienteId)}: ${a.justificativa}`;
      out.push(
        applied
          ? { codigo: 'ajuste', nivel: NIVEIS.INFO, texto }
          : {
              codigo: 'ajuste-nao-aplicado',
              nivel: NIVEIS.ALERTA,
              texto: `${texto}. NÃO entra no valor: este rateio não usa ajuste (exclua o ajuste ou corrija o lançamento).`,
            },
      );
    }

    return out;
  }

  /** As mensagens do cálculo puro marcam o cliente como «cliente:id» (DA-56): aqui viram o nome curto. */
  async function withNames(text) {
    let out = text;
    for (const [token, id] of [...text.matchAll(/«cliente:([^»]+)»/g)]) out = out.replaceAll(token, await name(id));
    return out;
  }

  /**
   * QA da E6 (parte 1): rateio FECHADO não se reconfere com os parâmetros de hoje — vale a foto do fechamento. O cálculo ao vivo
   * entra só como, no máximo, UM alerta (o parâmetro ou o cadastro mudou depois); nunca como erro.
   */
  async function closedSignals(month, rateio) {
    const snapshot = await calcStore.latestSnapshot(month, rateio);
    const out = [];
    if (!snapshot) {
      out.push({ codigo: 'fechado-sem-foto', nivel: NIVEIS.ALERTA, texto: 'Fechado, mas sem a foto do fechamento.' });
    } else {
      const when = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo' }).format(new Date(snapshot.criadoEm));
      const version = snapshot.calculoVersao ? ` (cálculo versão ${snapshot.calculoVersao})` : '';
      out.push({ codigo: 'fechado', nivel: NIVEIS.INFO, texto: `Fechado em ${when}: conferido pela foto do fechamento${version}.` });
      if (rateio !== 'ABL' && !snapshot.calculoId) {
        // QA da E6 (parte 2): fechamento de versão antiga, de antes da trava do fechamento (DA-54, 30/10/2026), sem cálculo.
        out.push({
          codigo: 'fechado-sem-calculo',
          nivel: NIVEIS.ALERTA,
          texto:
            'Fechado sem cálculo gravado (fechamento de versão antiga, anterior à trava do fechamento, DA-54): não há cálculo para conferir com a foto, e o mês fechado não reabre (DA-69). Os documentos deste mês não podem ser emitidos: avise o responsável pelo sistema.',
        });
      } else if (rateio !== 'ABL' && !snapshot.calculoConfere) {
        out.push({ codigo: 'foto-nao-confere', nivel: NIVEIS.ALERTA, texto: 'A foto do fechamento não confere com o cálculo gravado.' });
      }
    }

    const live = await signalsOf(month, rateio).catch(() => []);
    const firstError = live.find((s) => s.nivel === NIVEIS.ERRO);
    if (firstError && !out.some((s) => s.nivel === NIVEIS.ALERTA)) {
      out.push({
        codigo: 'mudou-depois-do-fechamento',
        nivel: NIVEIS.ALERTA,
        texto: `Com os parâmetros e cadastros de hoje o cálculo não fecharia (${firstError.texto}). O mês fechado vale pela foto; para corrigir, use um ajuste no mês seguinte, com a referência a este mês (DA-69).`,
      });
    }

    return out;
  }

  const sorted = (signals) => [...signals].sort((a, b) => ORDER[a.nivel] - ORDER[b.nivel]);
  const lightOf = (signals) =>
    signals.some((s) => s.nivel === NIVEIS.ERRO) ? 'vermelho' : signals.some((s) => s.nivel === NIVEIS.ALERTA) ? 'amarelo' : 'verde';

  return Object.freeze({
    /** Para a competência (porta do fechamento): os textos dos sinais ERRO do rateio no mês. */
    async errorsOf(month, rateio) {
      return (await signalsOf(month, rateio)).filter((s) => s.nivel === NIVEIS.ERRO).map((s) => s.texto);
    },

    /** O painel do mês: um cartão por rateio, com a luz (o pior sinal) e os sinais, ERRO primeiro. */
    async get(identity, month) {
      await authorizer.ensure(identity, 'competences', 'view');
      if (!isMonth(month)) throw new ValidationError('invalid-month', 'Mês inválido (AAAA-MM).', { field: 'mes' });
      const out = [];
      for (const rateio of Object.keys(rateios)) {
        const fechado = (await competences.stateOf(month, rateio)) === 'FECHADO';
        let signals;
        try {
          signals = sorted(fechado ? await closedSignals(month, rateio) : await signalsOf(month, rateio));
        } catch (error) {
          if (error?.code !== 'not-found') throw error;
          signals = [{ codigo: 'sem-competencia', nivel: NIVEIS.INFO, texto: 'O mês não está aberto na competência.' }];
        }

        out.push({ rateio, rotulo: RATEIOS[rateio], luz: lightOf(signals), fechado, sinais: signals });
      }

      return { mes: month, rateios: out };
    },
  });
}

/** Participação contratada de um cliente numa lista { clienteId, pct } (gerador, lixo), para o shareOf; null se não está. */
export function shareFromList(list, clientId) {
  const item = (list ?? []).find((entry) => entry.clienteId === clientId);
  return item ? fromDecimal(item.pct) : null;
}
