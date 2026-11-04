// Demonstrativo da Energia G1+G2 por cliente (16:240-480): valor do rateio, % do consumo, kWh (o de exibição, DA-22), os
// custos do mês por categoria com o texto para o cliente e o total do grupo (DA-24). Não cita outros clientes. Puro.
import {
  reais,
  exact,
  fileSlug,
  identificationOf,
  numberText,
  pctText,
  shortMonth,
  RODAPE_EMITIDO,
  adjustmentLabel,
} from './document-model.js';
import { toCents } from '../money/rational.js';
import { costOfRow } from '../g1g2/calculation.js';

/**
 * @param {{ month: string, calc: object, snapshot: object, clienteId: string, clientName: string,
 *           categoryLabels: Map<string, string>, adjustments: Array<{ id: string, mostrar: boolean }> }} input
 *   categoryLabels: categoria → texto no demonstrativo (descricaoCliente; senão o nome).
 * @returns {import('./document-model.js').DocumentModel}
 */
export function g1g2Document({ month, calc, snapshot, clienteId, clientName, categoryLabels, adjustments }) {
  const r = calc.resultado;
  const line = r.linhas.find((l) => l.clienteId === clienteId);
  const registry = snapshot.entradas.cadastroClientes.find((c) => c.id === clienteId);
  // DA-23: o custo da categoria é o mesmo do cálculo (na manutenção G1/G2, total do serviço × o %).
  const costs = new Map(snapshot.entradas.entries.custos.map((row) => [row.categoriaId, costOfRow(row)]));
  const shown = new Map(adjustments.map((a) => [a.id, a.mostrar]));
  // Ajuste marcado "mostrar" tem linha própria; os demais entram somados no consumo (como o SIGA faz no G3).
  const consumption = line.componentes.filter((c) => !c.componente.startsWith('ajuste:') || !shown.get(c.componente.slice(7)));
  const visible = line.componentes.filter((c) => c.componente.startsWith('ajuste:') && shown.get(c.componente.slice(7)));
  const sum = (items) => items.reduce((t, c) => t + BigInt(c.centavos), 0n);
  const kwh = line.kwhExibicao ? exact(line.kwhExibicao) : exact(line.kwh);
  return {
    titulo: 'Rateio de energia elétrica — G1+G2',
    subtitulo: 'Centro Logístico VSA Anhanguera',
    referencia: shortMonth(month),
    cliente: clientName,
    identificacao: identificationOf(registry, 'UC'),
    etiqueta: 'Grupo G1+G2',
    valorRotulo: 'Valor total do rateio',
    valor: reais(line.centavos),
    percentual: `${pctText(exact(line.pct))} do consumo total`,
    caixas: [
      { rotulo: 'Consumo (kWh)', valor: numberText(kwh) },
      { rotulo: 'Consumo total G1+G2 (kWh)', valor: numberText(exact(r.totalKwh)) },
    ],
    secoes: [
      {
        titulo: 'Sua parte',
        colunas: ['Descrição', 'Valor'],
        linhas: [
          ['Consumo (kWh × tarifa)', reais(sum(consumption))],
          ...visible.map((c) => [adjustmentLabel(adjustments, c), reais(c.centavos)]),
        ],
        total: ['Total do cliente', reais(line.centavos)],
      },
      {
        titulo: 'O que estamos cobrando (custos do mês)',
        colunas: ['Categoria', 'Valor'],
        linhas: snapshot.entradas.setup.categorias.map((c) => [
          categoryLabels.get(c.id) ?? c.nome,
          reais(costs.has(c.id) ? toCents(costs.get(c.id)) : 0n),
        ]),
        total: ['Total geral do rateio', reais(r.totalCustosCentavos)],
      },
    ],
    rodape: ['Valores calculados pela participação de cada cliente no consumo total do grupo G1+G2.', RODAPE_EMITIDO],
    arquivo: `DEMONSTRATIVO-ENERGIA-G1G2_${fileSlug(clientName)}_${fileSlug(shortMonth(month))}`,
  };
}
