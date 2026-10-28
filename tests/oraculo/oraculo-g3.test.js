// O oráculo do G3 (g3rsCalc do SIGA v39.30) reproduz os valores do PMBOK (CT06/CT07, tolerância R$ 0,01) com as fixtures
// codificadas. Se este teste falha, o oráculo (ou as fixtures) deixou de ser confiável para comparar o cálculo novo.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { carregarOraculo, fixture } from './carregar.js';

const TOLERANCIA = 0.01;
const perto = (obtido, esperado, rotulo) =>
  assert.ok(Math.abs(obtido - esperado) <= TOLERANCIA, `${rotulo}: obtido ${obtido}, esperado ${esperado} (± ${TOLERANCIA})`);

function calcular(mes) {
  const { g3rsCalc } = carregarOraculo('g3');
  const k = g3rsCalc(fixture('g3')[mes]);
  return { k, total: Object.fromEntries(k.linhas.map((l) => [l.nome, l.total])) };
}

describe('Oráculo G3 — set/2026 (PMBOK CT06 e CT07)', () => {
  const { k, total } = calcular('2026-09');

  it('CT06: tarifa R$ 0,368758/kWh; base C R$ 2.236.755,47; base do CLI-01 (C − manutenção 85%) R$ 2.222.390,47', () => {
    assert.equal(k.tarifa.toFixed(6), '0.368758');
    perto(k.C, 2236755.47, 'base C');
    perto(k.Ccli01, 2222390.47, 'base CLI-01');
  });

  it('CT07: total por cliente', () => {
    const esperado = {
      'CLI-01': 366965.18,
      'CLI-02': 228612.96,
      'CLI-03': 645284.09,
      'CLI-04': 689167.19,
      'CLI-05': 459805.61,
      'CLI-06': 2356.36,
    };
    assert.deepEqual(Object.keys(total).sort(), Object.keys(esperado).sort());
    for (const [cliente, valor] of Object.entries(esperado)) perto(total[cliente], valor, cliente);
  });

  it('soma dos CM % = 106,2% e excedente de R$ 139.339,16 sobre o custo (propositado, DA-01)', () => {
    assert.equal(Math.round(k.somaPct * 1000) / 10, 106.2);
    perto(k.diferenca, 139339.16, 'cobrado − custo');
  });
});

describe('Oráculo G3 — ago/2026 (valores calculados pelo próprio SIGA; não é gabarito de negócio)', () => {
  const { k, total } = calcular('2026-08');

  it('tarifa, base C e totais', () => {
    assert.equal(k.tarifa.toFixed(6), '0.376953');
    perto(k.C, 2252253.33, 'base C');
    const esperado = {
      'CLI-01': 376042.62,
      'CLI-02': 231782.92,
      'CLI-03': 618638.92,
      'CLI-04': 694403.34,
      'CLI-05': 467064.97,
      'CLI-06': 2408.73,
    };
    for (const [cliente, valor] of Object.entries(esperado)) perto(total[cliente], valor, cliente);
  });
});
