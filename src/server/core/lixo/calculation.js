// Cálculo do lixo orgânico (docs/regras/lixo.md), reprodução de lixoCalc do SIGA v39.30 (07:51-87): os passos e os nomes
// (K, L, AB14, excedente, Og) são os da regra. Correções do plano: os controles do SIGA (só avisos) recusam o cálculo, e os
// centavos fecham pelo maior resto — um pool com o total de cada pagador e as colunas de cada um dentro do total dele (regras,
// seção 5). Função PURA: recebe as entradas do mês, os parâmetros vigentes e os ajustes já resolvidos. Racional exato.
import { ValidationError } from '../shared/errors.js';
import { largestRemainder, largestRemainderTo } from '../money/largest-remainder.js';
import { byClientOrder } from '../shared/calculation-record.js';
import { ONE, ZERO, add, compare, div, fromCents, fromDecimal, isZero, mul, neg, ratio, sub, sum, toFixed } from '../money/rational.js';
import { formatarNumeroPtBr } from '../../../shared/numero-ptbr.js';

const HUNDRED = ratio(100n);
const pct = (text) => div(fromDecimal(text ?? '0'), HUNDRED); // percentual guardado em % ("13.5") → fração
const amount = (text) => fromDecimal(text ?? '0');
const pp = (rational) => formatarNumeroPtBr(toFixed(rational, 4).replace(/\.?0+$/, ''));

/** Papéis de quem paga (regras, seção 1). */
export const PAPEIS = Object.freeze({ G1G2: 'G1G2', DIVIDIDO: 'DIVIDIDO', CONTRATO: 'CONTRATO' });
const COLUNAS = Object.freeze(['lixo', 'via', 'adm', 'contrato']); // (A), (B), (C) e o ajuste do contrato

/**
 * @param {{ entries: { lixoG12: string, lixoG3: string, cadri: string },
 *           params: { admPct: string, caminhao: string, pragas: string, pesagemG12: string, pesagemDividido: string,
 *                     pesagemContrato: string, pesagemVia: string, ajustePesoG12: string, ajustePesoDividido: string,
 *                     divididoPctG12: string, divididoParteG2: string, contratoValor: string, contratoParteG12: string,
 *                     clienteDividido: string, clienteContrato: string },
 *           clientes: Array<{ clienteId: string, pct: string, ajusteAdm: string }>,
 *           ajustes?: Array<{ id: string, clienteId: string, tipo: string, valorCentavos: string|null }>,
 *           ordemClientes?: string[] }} input
 */
export function calculateLixo({ entries, params, clientes, ajustes = [], ordemClientes, faltando }) {
  const missing = (faltando ?? []).map((label) => `Falta o parâmetro "${label}" vigente no mês.`);
  if (missing.length > 0) throw new ValidationError('calculation-blocked', `O cálculo não fecha: ${missing.join(' ')}`, { erros: missing });
  // Controles (regras, seção 6): no SIGA só avisam (07:136-139); aqui recusam.
  const erros = [];
  const divided = params.clienteDividido;
  const contract = params.clienteContrato;
  if (divided && divided === contract) erros.push('O cliente dividido G2/G3 e o cliente do contrato fixo são o mesmo cliente.');
  // Revisão da E5 (B4): o cálculo puro também recusa valor negativo (a entrada e o catálogo já recusam).
  const negativos = [
    ['lixo G1/G2', entries.lixoG12],
    ['lixo G3', entries.lixoG3],
    ['CADRI', entries.cadri],
    ['caminhão', params.caminhao],
    ['pragas', params.pragas],
    ['taxa adm.', params.admPct],
    ['valor do contrato', params.contratoValor],
  ].filter(([, value]) => compare(fromDecimal(value ?? '0'), ZERO) < 0);
  for (const [label] of negativos) erros.push(`Valor negativo: ${label}.`);
  for (const id of [divided, contract]) {
    if (id && clientes.some((c) => c.clienteId === id))
      erros.push('O cliente dividido G2/G3 ou o do contrato fixo também está no bloco G1/G2.');
  }

  const xp = pct(params.divididoPctG12);
  const somaPct = add(sum(clientes.map((c) => fromDecimal(c.pct))), fromDecimal(params.divididoPctG12));
  if (compare(somaPct, HUNDRED) !== 0) erros.push('A soma dos % do bloco G1/G2 com a parte do cliente dividido G2/G3 não dá 100%.');
  const somaAjustesAdm = sum(clientes.map((c) => fromDecimal(c.ajusteAdm ?? '0')));
  if (!isZero(somaAjustesAdm)) erros.push('A soma dos ajustes de ADM dos clientes G1/G2 não dá zero.');

  // 5. Pesos usados (07:56). DA-55 (Bruno, 02/11/2026): a pesagem em kg do Estudo Base; o peso de cada grupo é a fração exata
  // kg ÷ total (como 1980/10100 no SIGA). G1/G2 e o cliente dividido somam o ajuste em p.p.; o do contrato e a Via, não.
  const kg = [params.pesagemG12, params.pesagemDividido, params.pesagemContrato, params.pesagemVia].map(amount);
  const totalKg = sum(kg);
  const fraction = (value) => (isZero(totalKg) ? ZERO : div(value, totalKg));
  if (isZero(totalKg)) erros.push('A pesagem do lixo é zero.');
  const ajustesPeso = add(pct(params.ajustePesoG12), pct(params.ajustePesoDividido));
  if (!isZero(ajustesPeso))
    erros.push('Os ajustes de peso do bloco G1/G2 e do cliente dividido precisam somar zero (os pesos somam 100%).');
  const pg = add(fraction(kg[0]), pct(params.ajustePesoG12));
  const px = add(fraction(kg[1]), pct(params.ajustePesoDividido));
  const ps = fraction(kg[2]);
  const pv = fraction(kg[3]);
  const s3 = sum([pg, px, ps]);
  if (isZero(s3)) erros.push('Os pesos do bloco G1/G2, do cliente dividido e do cliente do contrato são todos zero.');
  if (erros.length > 0) throw new ValidationError('calculation-blocked', `O cálculo não fecha: ${erros.join(' ')}`, { erros });

  // 1-4. Lixo, taxa adm. (sem o CADRI, DA-18a), pool ADM e total (07:52-55).
  const lixo = add(amount(entries.lixoG12), amount(entries.lixoG3));
  const caminhao = amount(params.caminhao);
  const pragas = amount(params.pragas);
  const admValor = mul(sum([lixo, caminhao, pragas]), pct(params.admPct));
  const pool = sum([caminhao, pragas, admValor, amount(entries.cadri)]);
  const total = add(lixo, pool);

  // 5. Fatia da Via de cada grupo (07:57-58).
  const dv = { g12: div(pg, s3), dividido: div(px, s3), contrato: div(ps, s3) };

  // 7-8. (A) lixo e (B) distribuição da Via (07:60-62); os 5% do bloco G1/G2 vão ao cliente dividido na coluna (B).
  const K = { g12: mul(lixo, pg), dividido: mul(lixo, px), contrato: mul(lixo, ps), via: mul(lixo, pv) };
  const viaOf = (fatia) => mul(mul(lixo, pv), fatia);
  const L = { g12: viaOf(dv.g12), contrato: viaOf(dv.contrato) };
  L.dividido = add(viaOf(dv.dividido), mul(add(K.g12, L.g12), xp));

  // 9. (C) ADM (07:63-65): AB de cada cliente G1/G2 e AB14, o ADM dos 95% do bloco.
  const AB = clientes.map((c) => mul(mul(pool, dv.g12), pct(c.pct)));
  const AB14 = sum(AB);
  const M = { dividido: add(mul(mul(pool, dv.g12), xp), mul(pool, dv.dividido)), contrato: mul(pool, dv.contrato) };

  // 11. Contrato fixo (07:66-68, 07:78, 07:81; DA-14, DA-15).
  const contratoValor = amount(params.contratoValor);
  const hasContract = compare(contratoValor, ZERO) > 0;
  const calculadoContrato = sum([K.contrato, L.contrato, M.contrato]);
  const excedente = hasContract ? sub(calculadoContrato, contratoValor) : ZERO;
  const parteG12 = pct(params.contratoParteG12);
  const Og = mul(excedente, parteG12);

  // 10 e 12. Cada pagador com as quatro colunas (exatas).
  const payers = clientes.map((c, index) => {
    const j = pct(c.pct);
    const fatiaAdm = isZero(AB14) ? ZERO : add(div(AB[index], AB14), pct(c.ajusteAdm ?? '0'));
    return {
      clienteId: c.clienteId,
      papel: PAPEIS.G1G2,
      pct: fromDecimal(c.pct),
      ajusteAdm: fromDecimal(c.ajusteAdm ?? '0'),
      fatiaAdm,
      colunas: { lixo: mul(K.g12, j), via: mul(L.g12, j), adm: mul(AB14, fatiaAdm), contrato: mul(Og, j) },
    };
  });
  if (divided) {
    const ajuste = add(mul(excedente, sub(ONE, parteG12)), mul(Og, xp));
    payers.push({
      clienteId: divided,
      papel: PAPEIS.DIVIDIDO,
      pct: fromDecimal(params.divididoPctG12),
      colunas: { lixo: K.dividido, via: L.dividido, adm: M.dividido, contrato: ajuste },
    });
  }

  if (contract) {
    payers.push({
      clienteId: contract,
      papel: PAPEIS.CONTRATO,
      colunas: { lixo: K.contrato, via: L.contrato, adm: M.contrato, contrato: neg(excedente) },
    });
  }

  const exactOf = (payer) => sum(COLUNAS.map((col) => payer.colunas[col]));
  if (compare(sum(payers.map(exactOf)), total) !== 0) {
    throw new ValidationError('calculation-blocked', 'O cálculo não fecha: o total cobrado é diferente do total a ratear.', {
      erros: ['Cobrado ≠ total.'],
    });
  }

  // DA-56 (Bruno, 02/11/2026): total negativo de um cliente RECUSA o cálculo, dizendo o cliente e o ajuste que causou. Crédito,
  // se um dia for necessário, entra como ajuste em R$ com justificativa (fora do pool). O nome do cliente vem do serviço: a
  // mensagem leva a marca «cliente:id».
  const negativeTotals = payers
    .filter((payer) => compare(exactOf(payer), ZERO) < 0)
    .map((payer) => {
      const causes = [];
      if (payer.fatiaAdm && compare(payer.fatiaAdm, ZERO) < 0) causes.push(`do ajuste de ADM (${pp(payer.ajusteAdm)} p.p.)`);
      if (payer.papel === PAPEIS.G1G2 && compare(pg, ZERO) < 0) {
        causes.push(`do ajuste de peso do bloco G1/G2 (${pp(fromDecimal(params.ajustePesoG12))} p.p., maior que a pesagem)`);
      }

      if (payer.papel === PAPEIS.DIVIDIDO && compare(px, ZERO) < 0) {
        causes.push(`do ajuste de peso do cliente dividido (${pp(fromDecimal(params.ajustePesoDividido))} p.p., maior que a pesagem)`);
      }

      if (compare(payer.colunas.contrato, ZERO) < 0) causes.push('do desconto do contrato fixo (DA-15)');
      const value = formatarNumeroPtBr(toFixed(exactOf(payer), 2), { casas: 2 });
      return `O total do mês de «cliente:${payer.clienteId}» ficaria negativo (R$ ${value}), por causa ${causes.join(' e ') || 'dos ajustes do mês'}.`;
    });
  if (negativeTotals.length > 0) {
    throw new ValidationError('calculation-blocked', `O cálculo não fecha: ${negativeTotals.join(' ')}`, { erros: negativeTotals });
  }

  // Centavos (regras, seção 5): um pool com o total de cada pagador; as colunas de cada um fecham no total dele.
  // DA-52/53: desempate (e ordem das linhas) pelo código do cliente.
  const compareClients = byClientOrder(ordemClientes);
  const sorted = [...payers].sort((a, b) => compareClients(a.clienteId, b.clienteId));
  const totals = largestRemainder(sorted.map((p) => ({ key: p.clienteId, exact: exactOf(p) })));
  const lines = new Map();
  for (const { colunas, ...payer } of sorted) {
    const cents = largestRemainderTo(
      totals.cents.get(payer.clienteId),
      COLUNAS.map((col) => ({ key: col, exact: colunas[col] })),
    );
    lines.set(payer.clienteId, {
      ...payer,
      componentes: COLUNAS.map((col) => ({ clienteId: payer.clienteId, componente: col, exato: colunas[col], centavos: cents.get(col) })),
    });
  }

  // 13. Divisão G2/G3 do cliente dividido: só informativa (DA-16).
  let divisaoDividido = null;
  if (divided) {
    const exato = exactOf(payers.find((p) => p.papel === PAPEIS.DIVIDIDO));
    const g2 = mul(exato, pct(params.divididoParteG2));
    const cents = largestRemainderTo(totals.cents.get(divided), [
      { key: 'g2', exact: g2 },
      { key: 'g3', exact: sub(exato, g2) },
    ]);
    divisaoDividido = { g2: { exato: g2, centavos: cents.get('g2') }, g3: { exato: sub(exato, g2), centavos: cents.get('g3') } };
  }

  // Ajustes em R$ da competência (DA-42) fora do pool, como no G1+G2.
  for (const a of ajustes.filter((item) => item.tipo === 'VALOR' && item.valorCentavos !== null)) {
    if (!lines.has(a.clienteId)) lines.set(a.clienteId, { clienteId: a.clienteId, papel: null, componentes: [] });
    lines.get(a.clienteId).componentes.push({
      clienteId: a.clienteId,
      componente: `ajuste:${a.id}`,
      exato: fromCents(a.valorCentavos),
      centavos: BigInt(a.valorCentavos),
    });
  }

  const avisos = [];

  // Revisão da E5 (M2; DA-56, aberta): peso usado negativo ou total negativo de um cliente saem como AVISO (o SIGA não avisa).
  if ([pg, px, ps, pv].some((p) => compare(p, ZERO) < 0)) {
    avisos.push({ codigo: 'peso-negativo', nivel: 'AVISO', texto: 'Um peso do lixo, com o ajuste, ficou negativo (DA-56).' });
  }

  if (compare(excedente, ZERO) < 0) {
    avisos.push({
      codigo: 'contrato-acima-do-calculado',
      nivel: 'AVISO',
      clienteId: contract,
      texto: 'calculado abaixo do contrato fixo: paga o contrato e a diferença vira desconto dos demais (DA-15).',
    });
  }

  const linhas = [...lines.keys()].sort(compareClients).map((id) => {
    const line = lines.get(id);
    return { ...line, exato: sum(line.componentes.map((c) => c.exato)), centavos: line.componentes.reduce((t, c) => t + c.centavos, 0n) };
  });
  const totalCobrado = sum(linhas.map((l) => l.exato));
  return {
    lixo,
    admValor,
    pool,
    total,
    pesos: { g12: pg, dividido: px, contrato: ps, via: pv },
    fatiasVia: dv,
    K,
    L,
    AB14,
    calculadoContrato,
    excedente,
    parteExcedenteG12: Og,
    divisaoDividido,
    linhas,
    totalCentavos: totals.total,
    totalCobrado,
    totalCobradoCentavos: linhas.reduce((t, l) => t + l.centavos, 0n),
    diferenca: sub(totalCobrado, total),
    avisos,
  };
}
