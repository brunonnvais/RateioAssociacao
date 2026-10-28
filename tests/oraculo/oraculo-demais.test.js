// Oráculos de G1+G2, gerador, lixo e ABL (SIGA v39.30) com as sementes do próprio SIGA, codificadas. Os valores esperados
// foram levantados na análise do SIGA (docs/plano.md, seção 0): conferem que a extração não mudou a lógica.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { carregarOraculo, fixture } from './carregar.js';

const perto = (obtido, esperado, rotulo, tolerancia = 0.0001) =>
  assert.ok(Math.abs(obtido - esperado) <= tolerancia, `${rotulo}: obtido ${obtido}, esperado ${esperado}`);
const centavos = (v) => Math.round(v * 100);

describe('Oráculo G1+G2', () => {
  const { energiaTarifa, energiaTotalCustos } = carregarOraculo('g1g2');
  const meses = fixture('g1g2');

  it('jul/2026: tarifa 0,4314719398; CLI-07 R$ 94.763,98', () => {
    const m = meses['2026-07'];
    perto(energiaTarifa(m), 0.4314719398, 'tarifa', 1e-10);
    perto(m.clientes.find((c) => c.nome === 'CLI-07').kwh * energiaTarifa(m), 94763.98, 'CLI-07', 0.005);
  });

  it('set/2026: custos R$ 338.322,23; a soma das linhas arredondadas passa 1 centavo do total (o SIGA não trata o resíduo)', () => {
    const m = meses['2026-09'];
    perto(energiaTotalCustos(m), 338322.23, 'custos', 0.001);
    const somaLinhas = m.clientes.reduce((s, c) => s + centavos(c.kwh * energiaTarifa(m)), 0);
    assert.equal(somaLinhas - centavos(energiaTotalCustos(m)), 1);
  });
});

describe('Oráculo gerador', () => {
  const { gerCalc, gerHoras, gerValorKw } = carregarOraculo('gerador');
  const m = fixture('gerador')['2026-08'];

  it('ago/2026: R$/kW 2,3424674939; total R$ 1.561,64; CLI-26 (13%) R$ 203,01', () => {
    const r = gerCalc(m);
    perto(gerValorKw(m).total, 2.342467493922249, 'R$/kW', 1e-12);
    perto(r.tot.valor, 1561.6449959, 'total', 1e-6);
    perto((r.tot.valor * m.clientes.find((c) => c.nome === 'CLI-26').pct) / 100, 203.0138, 'CLI-26', 0.0001);
  });

  it('duração: virada de dia e os limites do SIGA (queda = retorno dá 0 h; data ignorada)', () => {
    assert.equal(gerHoras({ queda: '23:00', retorno: '01:30' }), 2.5);
    assert.equal(gerHoras({ queda: '09:00', retorno: '09:00' }), 0);
    assert.equal(gerHoras({ queda: '', retorno: '10:00' }), 0);
  });
});

describe('Oráculo lixo', () => {
  const { lixoCalc } = carregarOraculo('lixo');

  it('ago/2026: total R$ 25.046,60; CLI-32 paga o contrato; excedente 52,5% CLI-29 (DA-14)', () => {
    const r = lixoCalc(fixture('lixo')['2026-08']);
    perto(r.total, 25046.60115, 'total');
    perto(r.cobrado, r.total, 'cobrado = total', 1e-6);
    assert.equal(r.cli32.total, 3500);
    perto(r.excesso, 2305.9507, 'excedente');
    perto(r.cli29.total, 10863.0171, 'CLI-29');
    perto(r.clientes.find((c) => c.nome === 'CLI-28').total, 337.3763, 'CLI-28');
    const somaG12 = r.clientes.reduce((s, c) => s + c.aj, 0);
    perto(somaG12 / r.excesso, 0.475, 'parte G1/G2 do excedente');
  });

  it('abaixo do contrato, a diferença vira desconto dos demais (DA-15)', () => {
    const m = fixture('lixo')['2026-08'];
    m.lixoG12 = 1000;
    m.lixoG3 = 1000;
    const r = lixoCalc(m);
    assert.equal(r.cli32.total, 3500);
    perto(r.excesso, -1353.6719, 'excedente negativo');
    assert.ok(r.clientes.every((c) => c.aj <= 0));
  });

  it('a soma das linhas arredondadas passa 1 centavo do total (o SIGA não trata o resíduo)', () => {
    const r = lixoCalc(fixture('lixo')['2026-08']);
    const pagantes = [...r.clientes.map((c) => c.total), r.cli29.total, r.cli32.total];
    assert.equal(pagantes.reduce((s, v) => s + centavos(v), 0) - centavos(r.total), 1);
  });
});

describe('Oráculo ABL (gross-up e exceção de pagamento)', () => {
  const { valorBaseCalculado, calcularValoresFinais } = carregarOraculo('abl');
  const lancamento = () => fixture('abl').lancamentos[0];

  it('gross-up em cascata: ÷ (1 − 15%) e ÷ (1 − 14,25%) com NF', () => {
    const l = lancamento();
    perto(
      valorBaseCalculado(
        l.clientes.find((c) => c.nome === 'CLI-23'),
        l.txAdm,
      ),
      5417.088,
      'CLI-23',
      0.001,
    );
    perto(
      valorBaseCalculado(
        l.clientes.find((c) => c.nome === 'CLI-02'),
        l.txAdm,
      ),
      2763.31 / 0.85,
      'CLI-02 sem NF',
      1e-9,
    );
  });

  it('exceção: a diferença vai para os demais proporcionalmente ao valor após gross-up (DA-19)', () => {
    const l = lancamento();
    const negociado = l.clientes.find((c) => c.nome === 'CLI-01');
    Object.assign(negociado, { excecaoPagamento: true, valorAPagar: 5000 });
    const base = Object.fromEntries(l.clientes.map((c) => [c.nome, valorBaseCalculado(c, l.txAdm)]));
    const finais = calcularValoresFinais(l);
    assert.equal(finais['CLI-01'], 5000);
    const somaBase = Object.values(base).reduce((s, v) => s + v, 0);
    perto(
      Object.values(finais).reduce((s, v) => s + v, 0),
      somaBase,
      'total preservado',
      1e-6,
    );
    const diferenca = base['CLI-01'] - 5000;
    const somaSem = somaBase - base['CLI-01'];
    perto(finais['CLI-02'], base['CLI-02'] + (diferenca * base['CLI-02']) / somaSem, 'CLI-02', 1e-9);
  });
});
