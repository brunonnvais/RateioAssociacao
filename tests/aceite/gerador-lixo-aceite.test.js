// Aceite do gerador e do lixo (plano da E5, seção 4; docs/regras/lixo.md): o cálculo novo (racional exato, maior resto) contra
// o próprio SIGA (oráculos gerCalc e lixoCalc) em ago/2026, tolerância R$ 0,01 por cliente; Σ clientes = total arredondado,
// EXATO (o SIGA passa 1 centavo no lixo de ago/2026). Bordas: contrato abaixo do calculado (DA-15), virada de dia e ≥ 24 h
// (DA-17), controles que recusam, reordenação (DA-52). Clientes como códigos (DA-35).
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { calculateGerador } from '../../src/server/core/gerador/calculation.js';
import { calculateLixo } from '../../src/server/core/lixo/calculation.js';
import { fromDecimal, mul, ratio, sub, sum, toFixed } from '../../src/server/core/money/rational.js';
import { carregarOraculo, fixture } from '../oraculo/carregar.js';
import { calcInputGerador, calcInputLixo, fixtureGerador, fixtureLixo } from './montar-gerador-lixo.js';

const TOLERANCIA = fromDecimal('0.01');
function perto(obtido, esperado, rotulo) {
  const diff = sub(obtido, fromDecimal(esperado));
  const abs = diff.n < 0n ? { n: -diff.n, d: diff.d } : diff;
  assert.ok(abs.n * TOLERANCIA.d <= TOLERANCIA.n * abs.d, `${rotulo}: obtido ${toFixed(obtido, 4)}, esperado ${esperado} (± 0,01)`);
}

const reais = (cents) => fromDecimal((Number(cents) / 100).toFixed(2));
const code = (expected) => (error) => error.code === expected;
const cents = (result) => Object.fromEntries(result.linhas.map((l) => [l.clienteId, l.centavos]));

describe('Aceite gerador — sistema novo × oráculo do SIGA', () => {
  const { gerCalc, gerValorKw } = carregarOraculo('gerador');

  it('ago/2026: R$/kW, total R$ 1.561,64, cada cliente (± R$ 0,01) e Σ clientes = total exato', () => {
    const m = fixture('gerador')['2026-08'];
    const result = calculateGerador(calcInputGerador(fixtureGerador('2026-08')));
    assert.equal(toFixed(result.valorKw, 10), '2.3424674939');
    perto(result.valorKw, String(gerValorKw(m).total), 'R$/kW');
    perto(result.total, String(gerCalc(m).tot.valor), 'total');
    assert.equal(result.totalCentavos, 156164n);
    for (const c of m.clientes) perto(reais(cents(result)[c.nome]), String((gerCalc(m).tot.valor * c.pct) / 100), c.nome);
    assert.equal(cents(result)['CLI-26'], 20301n);
    assert.equal(result.totalCobradoCentavos, result.totalCentavos, 'Σ clientes = total, em centavos');
  });

  it('DA-17: virada de dia pelas datas; ≥ 24 h aceita com AVISO; mês sem ocorrência dá zero', () => {
    const fx = fixtureGerador('2026-08');
    const input = calcInputGerador(fx);
    input.ocorrencias = [
      { id: 'a', queda: '2026-08-03T23:00', retorno: '2026-08-04T01:30' },
      { id: 'b', queda: '2026-08-10T08:00', retorno: '2026-08-11T09:00' },
    ];
    const result = calculateGerador(input);
    assert.deepEqual(
      result.ocorrencias.map((o) => toFixed(o.horas, 2)),
      ['2.50', '25.00'],
    );
    assert.ok(result.avisos.some((a) => a.codigo === 'queda-24h'));
    const empty = calculateGerador({ ...input, ocorrencias: [] });
    assert.equal(empty.totalCobradoCentavos, 0n);
  });

  it('recusa: divisão que não soma 100%; kW/h zero', () => {
    const input = calcInputGerador(fixtureGerador('2026-08'));
    assert.throws(() => calculateGerador({ ...input, clientes: input.clientes.slice(1) }), code('calculation-blocked'));
    assert.throws(() => calculateGerador({ ...input, params: { ...input.params, kwHora: '0' } }), code('calculation-blocked'));
  });

  it('DA-52: reordenar a divisão e as ocorrências não muda nenhum centavo', () => {
    const input = calcInputGerador(fixtureGerador('2026-08'));
    const expected = cents(calculateGerador(input));
    assert.deepEqual(
      cents(calculateGerador({ ...input, clientes: [...input.clientes].reverse(), ocorrencias: [...input.ocorrencias].reverse() })),
      expected,
    );
  });
});

describe('Aceite lixo — sistema novo × oráculo do SIGA (docs/regras/lixo.md)', () => {
  const { lixoCalc } = carregarOraculo('lixo');
  const sigaTotals = (m) => {
    const r = lixoCalc(m);
    return {
      r,
      totals: { 'CLI-29': r.cli29.total, 'CLI-32': r.cli32.total, ...Object.fromEntries(r.clientes.map((c) => [c.nome, c.total])) },
    };
  };

  it('ago/2026: cada pagador (± R$ 0,01); total R$ 25.046,60 exato (o SIGA soma 25.046,61); contrato R$ 3.500,00', () => {
    const { r, totals } = sigaTotals(fixture('lixo')['2026-08']);
    const result = calculateLixo(calcInputLixo(fixtureLixo('2026-08')));
    perto(result.total, String(r.total), 'total a ratear');
    assert.equal(result.totalCentavos, 2504660n);
    assert.equal(result.totalCobradoCentavos, 2504660n, 'Σ pagadores = total, em centavos');
    for (const [id, value] of Object.entries(totals)) perto(reais(cents(result)[id]), String(value), id);
    assert.equal(cents(result)['CLI-32'], 350000n, 'o cliente do contrato paga o valor exato');
    // Regras, seção 5: os 4 centavos de sobra vão às maiores frações; CLI-28 fica com 337,37 (o SIGA mostra 337,38).
    assert.deepEqual(
      ['CLI-28', 'CLI-27', 'CLI-26', 'CLI-30', 'CLI-31', 'CLI-07', 'CLI-29'].map((id) => cents(result)[id]),
      [33737n, 169928n, 124945n, 393648n, 346100n, 0n, 1086302n],
    );
    for (const line of result.linhas) {
      assert.equal(
        line.componentes.reduce((t, c) => t + c.centavos, 0n),
        line.centavos,
        `${line.clienteId}: Σ colunas = total`,
      );
    }
  });

  it('DA-14: o excedente vai 52,5% ao cliente dividido e 47,5% aos clientes G1/G2 (exato); divisão G2/G3 informativa', () => {
    const result = calculateLixo(calcInputLixo(fixtureLixo('2026-08')));
    perto(result.excedente, '2305.950671', 'excedente');
    const ajuste = (line) => line.componentes.find((c) => c.componente === 'contrato').exato;
    const g12 = result.linhas.filter((l) => l.papel === 'G1G2').map(ajuste);
    const divided = ajuste(result.linhas.find((l) => l.papel === 'DIVIDIDO'));
    assert.deepEqual(sum(g12), mul(result.excedente, ratio(475n, 1000n)), 'G1/G2: 47,5% do excedente, exato');
    assert.deepEqual(divided, mul(result.excedente, ratio(525n, 1000n)), 'cliente dividido: 52,5% do excedente, exato');
    const { g2, g3 } = result.divisaoDividido;
    assert.equal(g2.centavos + g3.centavos, cents(result)['CLI-29']);
    perto(reais(g2.centavos), '5722.248534', 'parte G2 do cliente dividido');
  });

  it('DA-15: abaixo do contrato, paga o contrato e a diferença vira desconto dos demais, com AVISO (± R$ 0,01 do SIGA)', () => {
    const m = fixture('lixo')['2026-08'];
    m.lixoG12 = 1000;
    m.lixoG3 = 1000;
    const { r, totals } = sigaTotals(m);
    const fx = fixtureLixo('2026-08');
    fx.entradas = { ...fx.entradas, lixoG12: '1000', lixoG3: '1000' };
    const result = calculateLixo(calcInputLixo(fx));
    perto(result.excedente, String(r.excesso), 'excedente negativo');
    for (const [id, value] of Object.entries(totals)) perto(reais(cents(result)[id]), String(value), id);
    assert.equal(cents(result)['CLI-32'], 350000n);
    assert.ok(result.avisos.some((a) => a.codigo === 'contrato-acima-do-calculado'));
    const ajuste = (line) => line.componentes.find((c) => c.componente === 'contrato').centavos;
    assert.ok(result.linhas.filter((l) => l.papel !== 'CONTRATO' && l.centavos > 0n).every((l) => ajuste(l) <= 0n));
    assert.equal(result.totalCobradoCentavos, result.totalCentavos);
  });

  it('controles recusam: Σ % ≠ 100; Σ ajustes de ADM ≠ 0; ajustes de peso que não somam zero; pesagem zero; papel repetido', () => {
    const base = calcInputLixo(fixtureLixo('2026-08'));
    const blocked = (input) => assert.throws(() => calculateLixo(input), code('calculation-blocked'));
    blocked({ ...base, clientes: base.clientes.map((c, i) => (i === 0 ? { ...c, pct: '4' } : c)) });
    blocked({ ...base, clientes: base.clientes.map((c, i) => (i === 0 ? { ...c, ajusteAdm: '1' } : c)) });
    blocked({ ...base, params: { ...base.params, ajustePesoG12: '11' } });
    blocked({ ...base, params: { ...base.params, pesagemG12: '0', pesagemDividido: '0', pesagemContrato: '0', pesagemVia: '0' } });
    blocked({ ...base, params: { ...base.params, clienteContrato: 'CLI-28' } });
    blocked({ ...base, params: { ...base.params, clienteContrato: base.params.clienteDividido } });
  });

  it('DA-55: os pesos são a fração exata da pesagem em kg (1980/10100…); outra escala da pesagem dá o mesmo resultado', () => {
    const base = calcInputLixo(fixtureLixo('2026-08'));
    const result = calculateLixo(base);
    assert.deepEqual(result.pesos.contrato, ratio(1720n, 10100n), 'o peso do contrato é 1720 ÷ 10100, exato');
    const half = {
      ...base,
      params: { ...base.params, pesagemG12: '990', pesagemDividido: '1860', pesagemContrato: '860', pesagemVia: '1340' },
    };
    assert.deepEqual(cents(calculateLixo(half)), cents(result));
  });

  it('DA-52: reordenar o bloco G1/G2 não muda nenhum centavo', () => {
    const input = calcInputLixo(fixtureLixo('2026-08'));
    const expected = cents(calculateLixo(input));
    assert.deepEqual(cents(calculateLixo({ ...input, clientes: [...input.clientes].reverse() })), expected);
  });
});
