// Cálculo de um lançamento do rateio por área ABL (docs/planos/e4-abl.md, seção 4), reprodução do SIGA v39.30 (18:418-464
// lançamento; 18:588-610 gross-up em cascata; 18:612-643 exceção de pagamento, DA-19) com as correções do plano: taxa fora da
// faixa é ERRO (o SIGA ignora em silêncio), todos com exceção ou valor final negativo é recusado, e os valores fecham pelo
// maior resto com o desempate do cadastro de clientes (DA-52). Função PURA, racional exato; centavos só no fim.
import { ValidationError } from '../shared/errors.js';
import { largestRemainder } from '../money/largest-remainder.js';
import { ONE, ZERO, add, compare, div, fromCents, fromDecimal, isZero, mul, ratio, sub, sum } from '../money/rational.js';
import { byClientOrder } from '../shared/calculation-record.js';

const HUNDRED = ratio(100n);
const pct = (text) => div(fromDecimal(text), HUNDRED);
const positive = (value) => compare(value, ZERO) > 0;

/** Taxa em [0, 100): fora disso o cálculo não fecha (o SIGA ignorava em silêncio, 18:597-604). */
function rate(text, label) {
  const value = fromDecimal(text ?? '0');
  if (compare(value, ZERO) < 0 || compare(value, HUNDRED) >= 0) {
    throw new ValidationError('invalid-rate', `${label}: informe uma taxa de 0 a menos de 100%.`, {
      field: label === 'Taxa adm.' ? 'txAdm' : 'participantes',
    });
  }

  return div(value, HUNDRED);
}

const refuse = (code, message) => {
  throw new ValidationError(code, message, { field: 'participantes' });
};

/**
 * @param {{ valorTotalCentavos: string, txAdm: string,
 *           participantes: Array<{ clienteId: string, area: string|null, pctFixo: string|null, emiteNf: boolean,
 *                                  pctImposto: string|null, valorNegociadoCentavos: string|null }>,
 *           ordemClientes?: string[] }} input
 */
export function calculateAbl({ valorTotalCentavos, txAdm, participantes, ordemClientes }) {
  if (participantes.length === 0) refuse('no-participants', 'Selecione ao menos um cliente participante.');
  const total = fromCents(valorTotalCentavos);
  if (!positive(total))
    throw new ValidationError('invalid-value', 'O valor total do lançamento precisa ser maior que zero.', { field: 'valorTotal' });
  const adm = rate(txAdm, 'Taxa adm.');
  const compareClients = byClientOrder(ordemClientes);
  const rows = [...participantes].sort((a, b) => compareClients(a.clienteId, b.clienteId));

  // 1-2. Fixos e por área (18:432-449).
  const fixed = rows.filter((p) => p.pctFixo !== null && p.pctFixo !== undefined);
  const byArea = rows.filter((p) => p.pctFixo === null || p.pctFixo === undefined);
  const fixedSum = sum(fixed.map((p) => pct(p.pctFixo)));
  if (compare(fixedSum, ONE) >= 0) {
    refuse('fixed-over-100', 'A soma dos percentuais fixos marcados chegou a 100% ou mais: não sobra nada para ratear pelos demais.');
  }

  const remainder = mul(total, sub(ONE, fixedSum));
  const totalArea = sum(byArea.map((p) => fromDecimal(p.area ?? '0')));
  if (byArea.length > 0 && !positive(totalArea)) refuse('no-area', 'Os clientes por área selecionados não têm área cadastrada.');
  if (byArea.length === 0 && positive(remainder)) {
    refuse(
      'remainder-without-area',
      'Sobraria valor sem cliente por área para ratear: selecione um cliente por área ou ajuste os % fixos para 100%.',
    );
  }

  const base = new Map();
  for (const p of fixed) base.set(p.clienteId, mul(total, pct(p.pctFixo)));
  for (const p of byArea) base.set(p.clienteId, mul(remainder, div(fromDecimal(p.area ?? '0'), totalArea)));

  // 3. Pool do valor-base: fecha exato com o total do lançamento.
  const basePool = largestRemainder(rows.map((p) => ({ key: p.clienteId, exact: base.get(p.clienteId) })));

  // 4. Gross-up em cascata (18:588-610): ÷ (1 − tx adm.) para todos; com NF, ÷ (1 − imposto).
  const grossed = new Map();
  for (const p of rows) {
    let value = div(base.get(p.clienteId), sub(ONE, adm));
    if (p.emiteNf) value = div(value, sub(ONE, rate(p.pctImposto ?? '0', 'Imposto')));
    grossed.set(p.clienteId, value);
  }

  // 5. Exceção de pagamento (18:612-643, DA-19): o negociado é fixo; a diferença vai aos demais pelo valor após gross-up.
  const exception = (p) => p.valorNegociadoCentavos !== null && p.valorNegociadoCentavos !== undefined;
  const withException = rows.filter(exception);
  const without = rows.filter((p) => !exception(p));
  const finals = new Map();
  let difference = ZERO;
  if (withException.length > 0) {
    if (without.length === 0)
      refuse('all-exceptions', 'Todos os participantes têm exceção de pagamento: a diferença não teria para quem ir.');
    difference = sub(
      sum(withException.map((p) => grossed.get(p.clienteId))),
      sum(withException.map((p) => fromCents(p.valorNegociadoCentavos))),
    );
    const weightBase = sum(without.map((p) => grossed.get(p.clienteId)));
    // Revisão da E4 (M1): os demais pesam zero → a diferença sumiria (como "todos com exceção"): recusa.
    if (!positive(weightBase) && !isZero(difference)) {
      refuse('no-weight-for-difference', 'Os participantes sem exceção não têm valor para receber a diferença da exceção de pagamento.');
    }

    for (const p of withException) finals.set(p.clienteId, fromCents(p.valorNegociadoCentavos));
    for (const p of without) {
      const weight = positive(weightBase) ? div(grossed.get(p.clienteId), weightBase) : ZERO;
      finals.set(p.clienteId, add(grossed.get(p.clienteId), mul(difference, weight)));
    }
  } else {
    for (const p of rows) finals.set(p.clienteId, grossed.get(p.clienteId));
  }

  for (const p of rows) {
    if (compare(finals.get(p.clienteId), ZERO) < 0)
      refuse('negative-final', 'Um valor final ficaria negativo: revise as exceções de pagamento.');
  }

  // 6. Pool do valor final (os negociados entram em centavos exatos).
  const finalPool = largestRemainder(without.map((p) => ({ key: p.clienteId, exact: finals.get(p.clienteId) })));
  const linhas = rows.map((p) => {
    const negotiated = exception(p);
    return {
      clienteId: p.clienteId,
      porArea: p.pctFixo === null || p.pctFixo === undefined,
      area: p.area ?? null,
      pctFixo: p.pctFixo ?? null,
      // 7. % de participação: parte do cliente no total do lançamento (DA-20, proposta).
      participacao: div(base.get(p.clienteId), total),
      base: base.get(p.clienteId),
      baseCentavos: basePool.cents.get(p.clienteId),
      aposGrossUp: grossed.get(p.clienteId),
      excecao: negotiated,
      final: finals.get(p.clienteId),
      centavos: negotiated ? BigInt(p.valorNegociadoCentavos) : finalPool.cents.get(p.clienteId),
    };
  });

  return {
    total,
    totalAreaPorArea: totalArea,
    somaFixos: fixedSum,
    restante: remainder,
    linhas,
    totalBaseCentavos: basePool.total,
    totalFinalCentavos: linhas.reduce((acc, l) => acc + l.centavos, 0n),
    diferencaExcecao: difference,
    semExcecao: isZero(difference) && withException.length === 0,
  };
}
