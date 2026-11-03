// Extrato do gerador por cliente (07:525-709): a sua parte (kW e litros), o total da usina, o que estamos cobrando (diesel,
// manutenção e depreciação por kW), as quedas do mês e a participação com letras SORTEADAS a cada documento (DA-26). A CV vem do
// cadastro (com vigência), não da posição. Puro.
import { brl, exact, fileSlug, identificationOf, numberText, pctText, reais, shortMonth } from './document-model.js';
import { lettered } from './participation.js';
import { add, div, fromDecimal, isZero, mul, ratio, ZERO } from '../money/rational.js';

const MAX_OCORRENCIAS = 14; // como o SIGA: depois disso, "+N"
const shown = (value) => `${value.slice(8, 10)}/${value.slice(5, 7)} ${value.slice(11)}`;
const hoursText = (rational) => {
  const scaled = mul(rational, ratio(60n));
  const minutes = Number(scaled.n / scaled.d); // a duração é de minutos inteiros (DA-17)
  return `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, '0')}`;
};

/**
 * @param {{ month: string, calc: object, snapshot: object, clienteId: string, clientName: string, clientNames: Map<string, string>,
 *           adjustments: Array<{ id: string, mostrar: boolean }>, shuffle: (ids: string[]) => string[] }} input
 */
export function geradorDocument({ month, calc, snapshot, clienteId, clientName, adjustments, shuffle }) {
  const r = calc.resultado;
  const params = snapshot.entradas.params;
  const line = r.linhas.find((l) => l.clienteId === clienteId);
  const registry = snapshot.entradas.cadastroClientes.find((c) => c.id === clienteId);
  const shownAdjustments = new Map(adjustments.map((a) => [a.id, a.mostrar]));
  const totalKw = exact(r.totalKw);
  const hours = r.ocorrencias.reduce((t, o) => add(t, exact(o.horas)), ZERO);
  const share = div(exact(line.pct), ratio(100n));
  const sum = (items) => items.reduce((t, c) => t + BigInt(c.centavos), 0n);
  const hidden = (c) => c.componente === 'gerador' || (c.componente.startsWith('ajuste:') && !shownAdjustments.get(c.componente.slice(7)));
  const visible = line.componentes.filter((c) => !hidden(c));
  const occurrences = r.ocorrencias
    .slice(0, MAX_OCORRENCIAS)
    .map((o) => [`${shown(o.queda)} → ${shown(o.retorno)}`, hoursText(exact(o.horas)), numberText(exact(o.kw))]);
  if (r.ocorrencias.length > MAX_OCORRENCIAS) occurrences.push([`+${r.ocorrencias.length - MAX_OCORRENCIAS} ocorrência(s)`, '', '']);
  const { participacao, letras } = lettered({
    clienteId,
    clientName,
    // Revisão da E6 (A1): só quem tem parte na divisão; o cliente só com ajuste em R$ (0%) não vira letra com 0,00%.
    participants: r.linhas
      .filter((l) => BigInt(l.centavos) > 0n && !isZero(exact(l.pct)))
      .map((l) => ({ clienteId: l.clienteId, pct: pctText(div(exact(l.pct), ratio(100n))) })),
    shuffle,
  });
  return {
    model: {
      titulo: 'Rateio da usina de geradores — G3',
      subtitulo: 'Centro Logístico VSA Anhanguera',
      referencia: shortMonth(month),
      cliente: clientName,
      identificacao: identificationOf(registry, 'CV'),
      etiqueta: 'Usina G3',
      valorRotulo: 'Valor do rateio do gerador',
      valor: reais(line.centavos),
      percentual: `${pctText(share)} do rateio do gerador`,
      caixas: [
        { rotulo: 'Sua parte (kW)', valor: numberText(exact(line.kw)) },
        { rotulo: 'Sua parte (litros)', valor: numberText(exact(line.litros)) },
        { rotulo: 'Total da usina (kW)', valor: numberText(totalKw) },
        { rotulo: 'Horas de operação', valor: hoursText(hours) },
      ],
      secoes: [
        {
          titulo: 'Sua parte',
          colunas: ['Descrição', 'Valor'],
          linhas: [
            ['Gerador (total × sua participação)', reais(sum(line.componentes.filter(hidden)))],
            ...visible.map((c) => ['Ajuste do mês', reais(c.centavos)]),
          ],
          total: ['Total do cliente', reais(line.centavos)],
        },
        {
          titulo: 'O que estamos cobrando',
          colunas: ['Item', 'Valor'],
          linhas: [
            ['Diesel (kW gerados × diesel por kW)', brl(mul(totalKw, exact(r.dieselKw)))],
            ['Manutenção (kW gerados × manutenção por kW)', brl(mul(totalKw, fromDecimal(params.manutencaoKw)))],
            ['Depreciação (kW gerados × depreciação por kW)', brl(mul(totalKw, fromDecimal(params.depreciacaoKw)))],
          ],
          total: ['Total geral', brl(exact(r.total))],
        },
        {
          titulo: 'Quedas e testes no mês',
          colunas: ['Queda → retorno', 'Horas', 'kW'],
          linhas: occurrences.length ? occurrences : [['Nenhuma ocorrência no mês.', '', '']],
        },
      ],
      participacao,
      rodape: [
        `Valor do kW: R$ ${numberText(exact(r.valorKw), 4)} (diesel + manutenção + depreciação). Cada cliente paga a sua participação.`,
        'Documento gerado pelo sistema Rateio da Associação a partir do cálculo do mês fechado.',
      ],
      arquivo: `EXTRATO-GERADOR_${fileSlug(clientName)}_${fileSlug(shortMonth(month))}`,
    },
    letras,
  };
}
