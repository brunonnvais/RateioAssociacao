// Aceite do G1+G2 (plano da E3, seção 5): o cálculo novo (racional exato, pool único do maior resto) contra o próprio SIGA
// (oráculo energiaTarifa) em jul e set/2026, tolerância R$ 0,01 por cliente; Σ clientes = total de custos, EXATO (o SIGA
// passa 1 centavo em set/2026). Clientes como códigos (DA-35).
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { calculateG1G2 } from '../../src/server/core/g1g2/calculation.js';
import { fromDecimal, sub, toFixed } from '../../src/server/core/money/rational.js';
import { carregarOraculo, fixture } from '../oraculo/carregar.js';
import { calcInputG1G2, fixtureG1G2 } from './montar-g1g2.js';

const TOLERANCIA = fromDecimal('0.01');
function perto(obtido, esperado, rotulo) {
  const diff = sub(obtido, fromDecimal(esperado));
  const abs = diff.n < 0n ? { n: -diff.n, d: diff.d } : diff;
  assert.ok(abs.n * TOLERANCIA.d <= TOLERANCIA.n * abs.d, `${rotulo}: obtido ${toFixed(obtido, 4)}, esperado ${esperado} (± 0,01)`);
}

const reais = (cents) => fromDecimal((Number(cents) / 100).toFixed(2));

describe('Aceite G1+G2 — sistema novo × oráculo do SIGA', () => {
  const { energiaTarifa, energiaTotalCustos } = carregarOraculo('g1g2');
  for (const month of ['2026-07', '2026-09']) {
    it(`${month}: tarifa, cada cliente (± R$ 0,01) e Σ clientes = total de custos exato`, () => {
      const result = calculateG1G2(calcInputG1G2(fixtureG1G2(month)));
      const m = fixture('g1g2')[month];
      perto(result.tarifa, String(energiaTarifa(m)), 'tarifa');
      perto(result.totalCustos, String(energiaTotalCustos(m)), 'total de custos');
      for (const c of m.clientes) {
        const line = result.linhas.find((l) => l.clienteId === c.nome);
        perto(reais(line.centavos), String(c.kwh * energiaTarifa(m)), c.nome);
      }

      assert.equal(result.totalCobradoCentavos, result.totalCustosCentavos, 'Σ clientes = total de custos, em centavos');
    });
  }

  it('jul/2026: tarifa 0,4314719398; CLI-07 R$ 94.763,98', () => {
    const result = calculateG1G2(calcInputG1G2(fixtureG1G2('2026-07')));
    assert.equal(toFixed(result.tarifa, 10), '0.4314719398');
    assert.equal(result.linhas.find((l) => l.clienteId === 'CLI-07').centavos, 9476398n);
  });

  it('set/2026: o resíduo de 1 centavo do SIGA fecha — Σ clientes = R$ 338.322,23', () => {
    const result = calculateG1G2(calcInputG1G2(fixtureG1G2('2026-09')));
    assert.equal(result.totalCobradoCentavos, 33832223n);
  });

  it('kWh de exibição muda só o kWh mostrado; o % segue o kWh real (DA-22); ajuste em R$ soma fora do pool', () => {
    const fx = fixtureG1G2('2026-09');
    fx.ajustes = [
      { cliente: 'CLI-13', tipo: 'KWH_EXIBICAO', kwh: '2000' },
      { cliente: 'CLI-13', tipo: 'VALOR', centavos: '1000' },
    ];
    const base = calculateG1G2(calcInputG1G2(fixtureG1G2('2026-09'))).linhas.find((l) => l.clienteId === 'CLI-13');
    const line = calculateG1G2(calcInputG1G2(fx)).linhas.find((l) => l.clienteId === 'CLI-13');
    assert.equal(toFixed(line.kwhExibicao, 0), '2000');
    assert.equal(toFixed(line.pct, 10), toFixed(base.pct, 10));
    assert.equal(line.centavos, base.centavos + 1000n);
  });
});
