// Demonstrativo da Energia G3 por cliente (15:451-746): composição do valor, resumo dos custos [A]/[B]/[C]/total e consumo por
// câmara (SEM 1-5), numa página A4. Correções do plano: os relógios internos de OUTROS clientes saem agrupados numa linha (DA-03,
// parâmetro g3.relogios_outros_clientes_no_pdf; os rótulos do SIGA traziam o nome de outros inquilinos), o resumo da
// manutenção vale para o cliente do parâmetro, não por nome (DA-12), e a UC vem do cadastro (não da posição). Puro.
import {
  brl,
  exact,
  fileSlug,
  identificationOf,
  numberText,
  pctText,
  reais,
  shortMonth,
  RODAPE_EMITIDO,
  adjustmentLabel,
} from './document-model.js';
import { add, div, fromDecimal, isZero, ZERO } from '../money/rational.js';

const dec = (text) => (text === null || text === undefined ? ZERO : fromDecimal(text));
export const RELOGIOS_NO_PDF = Object.freeze({ AGRUPADOS: 'AGRUPADOS', NOMINAIS: 'NOMINAIS' });

/**
 * @param {{ month: string, calc: object, snapshot: object, clienteId: string, clientName: string,
 *           adjustments: Array<{ id: string, mostrar: boolean }>, relogiosNoPdf: string }} input
 * @returns {import('./document-model.js').DocumentModel}
 */
export function g3Document({ month, calc, snapshot, clienteId, clientName, adjustments, relogiosNoPdf }) {
  const r = calc.resultado;
  const { setup, entries } = snapshot.entradas;
  const line = r.linhas.find((l) => l.clienteId === clienteId);
  const registry = snapshot.entradas.cadastroClientes.find((c) => c.id === clienteId);
  const shown = new Map(adjustments.map((a) => [a.id, a.mostrar]));
  const meters = new Map(setup.relogios.map((m) => [m.id, m]));
  const meterResults = new Map(r.relogios.map((m) => [m.id, m]));
  const consumo = entries.consumos.find((row) => row.clienteId === clienteId);

  // Composição do valor: a energia (com os ajustes não mostrados somados, como o SIGA), VUC, manutenção, relógios, ajustes.
  const sum = (items) => items.reduce((t, c) => t + BigInt(c.centavos), 0n);
  const isHiddenAdjustment = (c) => c.componente.startsWith('ajuste:') && !shown.get(c.componente.slice(7));
  const energy = line.componentes.filter((c) => c.componente === 'consumo' || isHiddenAdjustment(c));
  const composition = [['Energia do mês (consumo × tarifa)', reais(sum(energy))]];
  for (const c of line.componentes) {
    if (c.componente === 'vuc') composition.push(['Tomadas de carro elétrico (VUC)', reais(c.centavos)]);
    else if (c.componente === 'manutencao_designada') composition.push(['Manutenção designada', reais(c.centavos)]);
    else if (c.componente.startsWith('relogio:')) {
      const meter = meters.get(c.componente.slice(8));
      // O relógio do próprio cliente pelo nome; o de uso comum rateado, pelo nome do cadastro (sem cliente).
      composition.push([
        meter?.destino === 'CLIENTE' ? `Seu relógio interno (${meter.nome})` : `Relógio rateado (${meter?.nome ?? '—'})`,
        reais(c.centavos),
      ]);
    } else if (c.componente.startsWith('ajuste:') && shown.get(c.componente.slice(7)))
      composition.push([adjustmentLabel(adjustments, c), reais(c.centavos)]);
  }

  // Resumo dos custos de energia do G3: [A], as deduções [B], [C] = A − B, adicionais e total geral.
  const costs = new Map(entries.custos.map((row) => [row.categoriaId, dec(row.valor)]));
  const summary = setup.categorias.filter((c) => c.entraEmA).map((c) => [c.nome, brl(costs.get(c.id) ?? ZERO)]);
  summary.push(['Total [A]', brl(exact(r.A))]);
  const charged = setup.relogios.filter((m) => m.destino !== 'NAO_COBRADO' && meterResults.get(m.id)?.cobrado);
  const own = charged.filter((m) => m.destino === 'CLIENTE' && m.clienteId === clienteId);
  const others = charged.filter((m) => !own.includes(m));
  for (const m of own) summary.push([`(−) Seu relógio interno (${m.nome})`, brl(exact(meterResults.get(m.id).valor))]);
  if (relogiosNoPdf === RELOGIOS_NO_PDF.NOMINAIS) {
    for (const m of others) summary.push([`(−) ${m.nome}`, brl(exact(meterResults.get(m.id).valor))]);
  } else if (others.length > 0) {
    const total = others.reduce((t, m) => add(t, exact(meterResults.get(m.id).valor)), ZERO);
    summary.push(['(−) Relógios internos de outros clientes', brl(total)]);
  }

  summary.push(['Total [B]', brl(exact(r.B))], ['[C] = A − B', brl(exact(r.C))]);
  // DA-12: a base "C − manutenção 85%" só aparece no documento do cliente do parâmetro.
  if (snapshot.entradas.params.clienteBaseMenos85 === clienteId && !isZero(exact(r.manutencao85))) {
    summary.push(
      ['(−) Manutenção 85% G3 (subestação)', brl(exact(r.manutencao85))],
      ['Sua base [C − manutenção]', brl(exact(r.baseMenos85))],
    );
  }

  if (!isZero(exact(r.vuc.valor))) summary.push(['Tomadas de carro elétrico (VUC)', brl(exact(r.vuc.valor))]);
  if (!isZero(exact(r.manutencaoDesignada))) summary.push(['Manutenção designada', brl(exact(r.manutencaoDesignada))]);

  // Consumo por câmara (SEM 1-5) e a área de apoio.
  const chambers = entries.camaras.filter((row) => row.clienteId === clienteId);
  const weeks = (list) => Array.from({ length: 5 }, (_, i) => (list?.[i] ? numberText(dec(list[i]), 0) : '—'));
  const cm = dec(consumo?.cmKwh);
  const support = dec(consumo?.apoioKwh);
  const supportTotal = entries.consumos.reduce((t, row) => add(t, dec(row.apoioKwh)), ZERO);
  return {
    titulo: 'Rateio de energia elétrica — G3',
    subtitulo: 'Centro Logístico VSA Anhanguera',
    referencia: shortMonth(month),
    cliente: clientName,
    identificacao: identificationOf(registry, 'UC'),
    etiqueta: 'Grupo G3',
    valorRotulo: 'Valor total do mês',
    valor: reais(line.centavos),
    percentual: `Câmara: ${line.pctOficial ? pctText(exact(line.pctOficial)) : '—'} · Apoio: ${isZero(supportTotal) ? '—' : pctText(div(support, supportTotal))}`,
    caixas: [
      { rotulo: 'Câmaras (kWh)', valor: numberText(cm) },
      { rotulo: 'Apoio (kWh)', valor: numberText(support) },
      // C1 (E9.1; SIGA v39.45): com o kWh de exibição do mês, o total mostrado é ele (o R$ e o % seguem o kWh real). O rótulo
      // não muda, como no SIGA e no G1+G2 (revisão da E9.1, M2): a marca de exibição fica só na tela interna.
      { rotulo: 'Consumo total (kWh)', valor: numberText(line.kwhExibicao ? exact(line.kwhExibicao) : add(cm, support)) },
    ],
    secoes: [
      { titulo: 'Composição do valor', colunas: ['Descrição', 'Valor'], linhas: composition, total: ['Total', reais(line.centavos)] },
      {
        titulo: 'Resumo dos custos de energia (G3)',
        coluna: 'esquerda', // lado a lado com as câmaras, como no SIGA
        colunas: ['Item', 'Valor'],
        linhas: summary,
        total: ['Total geral', brl(exact(r.custoTotal))],
      },
      {
        titulo: 'Consumo por câmara (kWh)',
        coluna: 'direita',
        colunas: ['Câmara', 'kWh', 'SEM 1', 'SEM 2', 'SEM 3', 'SEM 4', 'SEM 5'],
        linhas: [
          ...chambers.map((row) => [row.codigo, numberText(dec(row.kwh)), ...weeks(row.semanas)]),
          ['Área de apoio', numberText(support), ...weeks(consumo?.semanas)],
        ],
      },
    ],
    rodape: ['Valores calculados pela participação de cada cliente no consumo das câmaras e da área de apoio do G3.', RODAPE_EMITIDO],
    arquivo: `DEMONSTRATIVO-ENERGIA-G3_${fileSlug(clientName)}_${fileSlug(shortMonth(month))}`,
  };
}
