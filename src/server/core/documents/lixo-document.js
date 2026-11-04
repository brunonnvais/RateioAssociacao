// Extrato do lixo por cliente (07:267-396): a sua parte em três linhas — (A) destinação final, (B) a parcela da Via e (C) ADM
// com o ajuste do contrato fixo embutido (o SIGA não anuncia o ajuste, 07:260) —, os custos do mês e a participação com letras
// SORTEADAS (DA-26). O cliente do contrato vê só o valor do contrato, os ajustes dele e o total (DA-63). Os rótulos são os da
// DA-18b. Cliente com total zero não tem documento (DA-18c). Puro.
import { brl, exact, fileSlug, identificationOf, pctText, reais, shortMonth, RODAPE_EMITIDO, adjustmentLabel } from './document-model.js';
import { lettered } from './participation.js';
import { add, div, fromDecimal, isZero } from '../money/rational.js';

export const LIXO_ROTULOS = Object.freeze({
  lixo: 'Lixo orgânico – destinação final',
  via: 'Coleta (parcela da Via)',
  adm: 'Custos ADM e preservação',
  contrato: 'Valor do contrato fixo',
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

  const isShown = (c) => shownAdjustments.get(c.componente.slice(7));
  let parts;
  if (line.papel === 'CONTRATO') {
    // DA-63 (item 11): só o valor do contrato. O saldo (cálculo − contrato) fica com os demais clientes, como no cálculo. Um
    // ajuste manual do mês sai sempre em linha própria: somado, a linha deixaria de mostrar o valor do contrato.
    parts = [[LIXO_ROTULOS.contrato, reais(ruleCents)], ...manual.map((c) => [adjustmentLabel(adjustments, c), reais(c.centavos)])];
  } else {
    // (A), (B), (C + ajuste do contrato). Revisão da E6 (A1): quem só tem ajuste em R$ no mês (fora do bloco, papel nulo) não
    // tem as colunas da regra: zero.
    const centsOf = (name) => BigInt(component(name)?.centavos ?? 0);
    const cents = [centsOf('lixo'), centsOf('via'), centsOf('adm') + centsOf('contrato')];
    // Ajuste manual não mostrado: somado em (C), como o SIGA soma os ocultos na energia; o mostrado tem linha própria.
    cents[2] += manual.filter((c) => !isShown(c)).reduce((t, c) => t + BigInt(c.centavos), 0n);
    parts = [LIXO_ROTULOS.lixo, LIXO_ROTULOS.via, LIXO_ROTULOS.adm].map((label, index) => [label, reais(cents[index])]);
    for (const c of manual.filter(isShown)) parts.push([adjustmentLabel(adjustments, c), reais(c.centavos)]);
  }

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
  // DA-63 (Bruno, 04/11/2026): para o cliente do contrato, "só o valor do contrato" vale para o documento inteiro — sem os
  // custos do mês, sem o % e sem a participação com letras. Ficam o contrato, os ajustes e o total.
  const contract = line.papel === 'CONTRATO';
  const yourPart = {
    titulo: 'Sua parte',
    colunas: ['Descrição', 'Valor'],
    linhas: parts,
    total: ['Total do cliente', reais(line.centavos)],
  };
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
      percentual: contract ? LIXO_ROTULOS.contrato : `${pctText(div(exact(line.exato), total))} do total rateado`,
      caixas: [],
      secoes: contract
        ? [yourPart]
        : [
            yourPart,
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
      participacao: contract ? [] : participacao,
      rodape: contract
        ? [RODAPE_EMITIDO]
        : ['Valores calculados pela participação de cada cliente no total de custos do período.', RODAPE_EMITIDO],
      arquivo: `EXTRATO-LIXO-ORGANICO_${fileSlug(clientName)}_${fileSlug(shortMonth(month))}`,
    },
    letras: contract ? undefined : letras,
  };
}
