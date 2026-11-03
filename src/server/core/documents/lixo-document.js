// Extrato do lixo por cliente (07:267-396): a sua parte em três linhas — (A) destinação final, (B) a parcela da Via e (C) ADM
// com o ajuste do contrato fixo embutido (o SIGA não anuncia o ajuste, 07:260); para o cliente do contrato, as três linhas são
// proporcionais ao valor do contrato (lixoVisaoCliente) —, os custos do mês e a participação com letras SORTEADAS (DA-26). Os
// rótulos são os da DA-18b, para validar com o gestor. Cliente com total zero não tem documento (DA-18c). Puro.
import { brl, exact, fileSlug, identificationOf, pctText, reais, shortMonth } from './document-model.js';
import { lettered } from './participation.js';
import { largestRemainderTo } from '../money/largest-remainder.js';
import { add, div, fromCents, fromDecimal, isZero, mul, ZERO } from '../money/rational.js';

export const LIXO_ROTULOS = Object.freeze({
  lixo: 'Lixo orgânico – destinação final',
  via: 'Coleta (parcela da Via)',
  adm: 'Custos ADM e preservação',
});

/**
 * @param {{ month: string, calc: object, snapshot: object, clienteId: string, clientName: string,
 *           adjustments: Array<{ id: string, mostrar: boolean }>, shuffle: (ids: string[]) => string[] }} input
 */
export function lixoDocument({ month, calc, snapshot, clienteId, clientName, adjustments, shuffle }) {
  const r = calc.resultado;
  const { params, entries } = snapshot.entradas;
  const line = r.linhas.find((l) => l.clienteId === clienteId);
  const registry = snapshot.entradas.cadastroClientes.find((c) => c.id === clienteId);
  const shownAdjustments = new Map(adjustments.map((a) => [a.id, a.mostrar]));
  const component = (name) => line.componentes.find((c) => c.componente === name);
  const manual = line.componentes.filter((c) => c.componente.startsWith('ajuste:'));
  const ruleCents = ['lixo', 'via', 'adm', 'contrato'].reduce((t, name) => t + BigInt(component(name)?.centavos ?? 0), 0n);

  // A sua parte em centavos: (A), (B), (C + ajuste do contrato); o cliente do contrato, proporcional ao contrato.
  let cents;
  if (line.papel === 'CONTRATO') {
    const exacts = ['lixo', 'via', 'adm'].map((name) => exact(component(name).exato));
    const base = exacts.reduce(add, ZERO);
    cents = isZero(base)
      ? [0n, 0n, ruleCents]
      : (() => {
          // fração de cada linha × o valor do contrato (em reais), fechando exatamente no contrato.
          const split = largestRemainderTo(
            ruleCents,
            exacts.map((value, index) => ({ key: String(index), exact: mul(div(value, base), fromCents(ruleCents)) })),
          );
          return [0, 1, 2].map((index) => split.get(String(index)));
        })();
  } else {
    // Revisão da E6 (A1): quem só tem ajuste em R$ no mês (fora do bloco, papel nulo) não tem as colunas da regra: zero.
    const centsOf = (name) => BigInt(component(name)?.centavos ?? 0);
    cents = [centsOf('lixo'), centsOf('via'), centsOf('adm') + centsOf('contrato')];
  }

  // Ajuste manual não mostrado: somado em (C), como o SIGA soma os ocultos na energia; o mostrado tem linha própria.
  const isShown = (c) => shownAdjustments.get(c.componente.slice(7));
  cents[2] += manual.filter((c) => !isShown(c)).reduce((t, c) => t + BigInt(c.centavos), 0n);
  const parts = [LIXO_ROTULOS.lixo, LIXO_ROTULOS.via, LIXO_ROTULOS.adm].map((label, index) => [label, reais(cents[index])]);
  for (const c of manual.filter(isShown)) parts.push(['Ajuste do mês', reais(c.centavos)]);

  const total = exact(r.total);
  const { participacao, letras } = lettered({
    clienteId,
    clientName,
    participants: r.linhas
      .filter((l) => l.papel && BigInt(l.centavos) > 0n)
      .map((l) => ({ clienteId: l.clienteId, pct: pctText(div(exact(l.exato), total)) })),
    shuffle,
  });
  const cadri = fromDecimal(entries.cadri ?? '0');
  return {
    model: {
      titulo: 'Rateio de coleta de lixo orgânico e controle de pragas',
      subtitulo: 'Centro Logístico VSA Anhanguera',
      referencia: shortMonth(month),
      cliente: clientName,
      identificacao: identificationOf(registry, 'CV'),
      etiqueta: 'Lixo orgânico',
      valorRotulo: 'Valor total do rateio',
      valor: reais(line.centavos),
      percentual: `${pctText(div(exact(line.exato), total))} do total rateado`,
      caixas: [],
      secoes: [
        { titulo: 'Sua parte', colunas: ['Descrição', 'Valor'], linhas: parts, total: ['Total do cliente', reais(line.centavos)] },
        {
          titulo: 'O que estamos cobrando (custos do mês)',
          colunas: ['Item', 'Valor'],
          linhas: [
            [LIXO_ROTULOS.lixo, brl(exact(r.lixo))],
            ['Caminhão (coleta)', brl(fromDecimal(params.caminhao))],
            [LIXO_ROTULOS.adm, brl(add(fromDecimal(params.pragas), exact(r.admValor)))],
            ...(isZero(cadri) ? [] : [['Taxa da prefeitura (CADRI)', brl(cadri)]]),
          ],
          total: ['Total geral do rateio', brl(total)],
        },
      ],
      participacao,
      rodape: [
        'Valores calculados pela participação de cada cliente no total de custos do período.',
        'Documento gerado pelo sistema Rateio da Associação a partir do cálculo do mês fechado.',
      ],
      arquivo: `EXTRATO-LIXO-ORGANICO_${fileSlug(clientName)}_${fileSlug(shortMonth(month))}`,
    },
    letras,
  };
}
