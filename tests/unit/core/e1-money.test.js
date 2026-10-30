// E1 — motor de dinheiro (racional exato, meio para cima, maior resto) e o leitor único de números pt-BR.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  add,
  centsToDecimal,
  compare,
  div,
  fromCents,
  fromDecimal,
  mul,
  ratio,
  roundHalfAwayFromZero,
  sub,
  toCents,
  toFixed,
} from '../../../src/server/core/money/rational.js';
import { largestRemainder } from '../../../src/server/core/money/largest-remainder.js';
import { formatarNumeroPtBr, lerNumeroPtBr } from '../../../src/shared/numero-ptbr.js';
import { carregarOraculo, fixture } from '../../oraculo/carregar.js';

test('MONEY-TC-001 racional exato: 0,1 + 0,2 = 0,3 (sem erro de ponto flutuante); divisão e normalização', () => {
  assert.equal(compare(add(fromDecimal('0.1'), fromDecimal('0.2')), fromDecimal('0.3')), 0);
  assert.deepEqual(ratio(6n, -4n), { n: -3n, d: 2n });
  assert.equal(toFixed(div(fromDecimal('2127384.37'), fromDecimal('5769060.458')), 6), '0.368758');
  assert.equal(toFixed(sub(fromDecimal('1'), fromDecimal('1.5')), 1), '-0.5');
  assert.throws(() => div(ratio(1n), ratio(0n)), /Divisão por zero/);
  assert.throws(() => fromDecimal(0.1), /texto/);
  assert.throws(() => fromDecimal('1e3'), /Decimal inválido/);
});

test('MONEY-TC-002 arredondamento meio para cima afastando do zero (ARRED do Excel, DA-25)', () => {
  assert.equal(roundHalfAwayFromZero(fromDecimal('2.5')), 3n);
  assert.equal(roundHalfAwayFromZero(fromDecimal('-2.5')), -3n);
  assert.equal(roundHalfAwayFromZero(fromDecimal('2.4999999')), 2n);
  assert.equal(toCents(fromDecimal('2025.435')), 202544n);
  assert.equal(toCents(fromDecimal('-0.005')), -1n);
  assert.equal(centsToDecimal(-123456n), '-1234.56');
  assert.equal(centsToDecimal(5n), '0.05');
  assert.equal(toFixed(fromCents(100n), 2), '1.00');
});

test('MONEY-TC-003 maior resto: a soma das parcelas é exatamente o total arredondado; empate pela ordem', () => {
  // 100,00 dividido em 3: 33,33 + 33,33 + 33,34? Não: todos têm o mesmo resto → o primeiro recebe o centavo.
  const third = div(fromDecimal('100'), ratio(3n));
  const split = largestRemainder(['a', 'b', 'c'].map((key) => ({ key, exact: third })));
  assert.equal(split.total, 10000n);
  assert.deepEqual([...split.cents.values()], [3334n, 3333n, 3333n]);
  // VUC do G3 (4.050,87 meio a meio = 2.025,435 cada): arredondar cada um daria 4.050,88; o pool fecha em 4.050,87.
  const half = fromDecimal('2025.435');
  const vuc = largestRemainder([
    { key: 'CLI-01', exact: half },
    { key: 'CLI-02', exact: half },
  ]);
  assert.deepEqual([vuc.total, vuc.cents.get('CLI-01'), vuc.cents.get('CLI-02')], [405087n, 202544n, 202543n]);
  // Parcelas negativas (ajuste, desconto): o resto fica em [0, 1) e o total fecha.
  const mixed = largestRemainder([
    { key: 'x', exact: fromDecimal('-10.005') },
    { key: 'y', exact: fromDecimal('20.004') },
    { key: 'z', exact: fromDecimal('0.006') },
  ]);
  assert.equal(mixed.total, 1001n);
  assert.equal(
    [...mixed.cents.values()].reduce((s, v) => s + v, 0n),
    mixed.total,
  );
  assert.throws(
    () =>
      largestRemainder([
        { key: 'a', exact: half },
        { key: 'a', exact: half },
      ]),
    /repetida/,
  );
});

test('MONEY-TC-004 o resíduo do SIGA some: G1+G2 set/2026 (fixture do oráculo) fecha exatamente em R$ 338.322,23', () => {
  const { energiaTotalCustos } = carregarOraculo('g1g2');
  const month = fixture('g1g2')['2026-09'];
  // No SIGA, a soma das linhas arredondadas dá 338.322,24 (oraculo-demais.test.js). Com o maior resto, fecha.
  const costs = Object.values(month.custos).map((value) => fromDecimal(String(value)));
  const kwh = month.clientes.map((client) => fromDecimal(String(client.kwh)));
  const tariff = div(costs.reduce(add), kwh.reduce(add));
  const pool = largestRemainder(month.clientes.map((client, index) => ({ key: client.nome, exact: mul(kwh[index], tariff) })));
  assert.equal(pool.total, 33832223n);
  assert.equal(
    [...pool.cents.values()].reduce((s, v) => s + v, 0n),
    pool.total,
  );
  assert.equal(Number(pool.total) / 100, Math.round(energiaTotalCustos(month) * 100) / 100);
});

test('PTBR-TC-001 leitor único: aceita o formato pt-BR e devolve o decimal canônico em texto', () => {
  const ok = (input, options) => {
    const result = lerNumeroPtBr(input, options);
    assert.equal(result.ok, true, `${input}: ${result.erro}`);
    return result.valor;
  };
  assert.equal(ok('1.234,56', { tipo: 'reais' }), '1234.56');
  assert.equal(ok('R$ 1.234,56', { tipo: 'reais' }), '1234.56');
  assert.equal(ok('1234,5', { tipo: 'reais' }), '1234.5');
  assert.equal(ok('-1.234,56', { tipo: 'reais' }), '-1234.56');
  assert.equal(ok('(1.234,56)', { tipo: 'reais' }), '-1234.56');
  assert.equal(ok('1234', { tipo: 'reais' }), '1234');
  assert.equal(ok('0,5'), '0.5');
  assert.equal(ok('16,171569309944184', { tipo: 'percentual' }), '16.171569309944184');
  assert.equal(ok('33,05 %', { tipo: 'percentual' }), '33.05');
  assert.equal(ok('5.494.184,140', { tipo: 'kwh' }), '5494184.14');
  // QA da E2 na tela (30/10/2026): dois ou mais pontos sem vírgula só podem ser milhar.
  assert.equal(ok('5.742.717', { tipo: 'kwh' }), '5742717');
  assert.equal(ok('1.172.958,20', { tipo: 'reais' }), '1172958.2');
  assert.equal(ok('1.000.000', { tipo: 'reais' }), '1000000');
  assert.equal(ok('40', { tipo: 'inteiro' }), '40');
  assert.equal(ok('-0,00', { tipo: 'reais' }), '0');
  assert.equal(ok(1234.5, { tipo: 'reais' }), '1234.5'); // célula numérica de planilha
});

test('PTBR-TC-002 recusa formato ambíguo e inválido com mensagem (achado M09 do SIGA: "1.145" virava 1,15)', () => {
  const refused = (input, options, message) => {
    const result = lerNumeroPtBr(input, options);
    assert.equal(result.ok, false, `${input} deveria ser recusado`);
    assert.match(result.erro, message);
  };
  refused('1.234', { tipo: 'reais' }, /^Valor ambíguo\. Digite 1234 ou 1\.234,00\.$/);
  refused('1.145', { tipo: 'reais' }, /ambíguo/);
  refused('12.345', { tipo: 'reais' }, /ambíguo/);
  refused('1234.56', { tipo: 'reais' }, /vírgula para os decimais/);
  refused('1.5', {}, /vírgula para os decimais/);
  refused('5.742.71', {}, /grupos de 3/);
  refused('57.42.717', {}, /grupos de 3/);
  refused('1.2345,00', { tipo: 'reais' }, /grupos de 3/);
  refused('1,2,3', {}, /uma vírgula/);
  refused('1,234', { tipo: 'reais' }, /2 casas/);
  refused('12abc', {}, /só números/);
  refused('', {}, /Informe/);
  refused(',5', {}, /parte inteira/);
  refused('-5', { tipo: 'kwh', negativo: false }, /negativo/);
  refused('3,5', { tipo: 'inteiro' }, /inteiro/);
  refused('-(5)', {}, /parênteses|só números/);
  refused(Number.NaN, {}, /inválido/);
});

test('PTBR-TC-003 exibição pt-BR: milhar com ponto, vírgula decimal; casas só completam (nunca cortam)', () => {
  assert.equal(formatarNumeroPtBr('1234567.8', { casas: 2 }), '1.234.567,80');
  assert.equal(formatarNumeroPtBr('-0.368758'), '-0,368758');
  assert.equal(formatarNumeroPtBr('2025.435', { casas: 2 }), '2.025,435');
});
