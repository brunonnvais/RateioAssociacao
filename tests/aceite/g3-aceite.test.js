// Aceite do G3 (plano da E2, seção 7; pedido do Bruno): o cálculo novo (racional exato, centavos pelo maior resto) contra o
// gabarito do PMBOK (CT06/CT07, set/2026) e contra o próprio SIGA (oráculo g3rsCalc) em ago e set/2026, nos três modos do
// CM % e no modo normalizado. Tolerância R$ 0,01 por valor. Σ componentes = total do cliente e Σ clientes = total cobrado,
// EXATOS. Clientes como códigos (DA-35).
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { calculateG3, decimalText } from '../../src/server/core/g3/calculation.js';
import { fromDecimal, sub, toFixed } from '../../src/server/core/money/rational.js';
import { carregarOraculo, fixture } from '../oraculo/carregar.js';
import { calcInput, fixtureAceite } from './montar-g3.js';

const TOLERANCIA = fromDecimal('0.01');
const cents = (value) => Number(value) / 100;

/** Diferença ≤ R$ 0,01 entre o valor novo (racional ou centavos) e o esperado (texto decimal). */
function perto(obtido, esperado, rotulo) {
  const diff = sub(obtido, fromDecimal(esperado));
  const abs = diff.n < 0n ? { n: -diff.n, d: diff.d } : diff;
  assert.ok(abs.n * TOLERANCIA.d <= TOLERANCIA.n * abs.d, `${rotulo}: obtido ${toFixed(obtido, 4)}, esperado ${esperado} (± 0,01)`);
}

const totalDe = (result, cliente) => result.linhas.find((l) => l.clienteId === cliente);

/** O SIGA no mesmo mês e modo (as fixtures do oráculo usam os nomes dos modos do SIGA). */
function siga(month, { cmFonte, baseModo } = {}) {
  const { g3rsCalc } = carregarOraculo('g3');
  const m = fixture('g3')[month];
  if (cmFonte) m.cmPctFonte = cmFonte.toLowerCase();
  if (baseModo) m.rs.baseModo = baseModo === 'NORMALIZADO' ? 'normalizado' : 'planilha';
  return g3rsCalc(m);
}

function exatos(result) {
  for (const line of result.linhas) {
    assert.equal(
      line.componentes.reduce((t, c) => t + c.centavos, 0n),
      line.centavos,
      `${line.clienteId}: Σ componentes = total`,
    );
  }

  assert.equal(
    result.linhas.reduce((t, l) => t + l.centavos, 0n),
    result.totalCobradoCentavos,
    'Σ clientes = total cobrado',
  );
}

describe('Aceite G3 — set/2026 contra o PMBOK (CT06/CT07), tolerância R$ 0,01', () => {
  const result = calculateG3(calcInput(fixtureAceite('2026-09')));

  it('CT06: tarifa 0,3687575101; C 2.236.755,4663; C − manutenção 85% 2.222.390,4663', () => {
    assert.equal(decimalText(result.tarifa, 10), '0.3687575101');
    perto(result.C, '2236755.4663', 'C');
    perto(result.baseMenos85, '2222390.4663', 'C − manutenção 85%');
  });

  it('CT07: os seis totais por cliente (centavos do sistema novo)', () => {
    const esperado = {
      'CLI-01': '366965.1796',
      'CLI-02': '228612.9621',
      'CLI-03': '645284.0919',
      'CLI-04': '689167.1928',
      'CLI-05': '459805.6060',
      'CLI-06': '2356.3605',
    };
    assert.deepEqual(result.linhas.map((l) => l.clienteId).sort(), Object.keys(esperado).sort());
    for (const [cliente, valor] of Object.entries(esperado)) {
      const line = totalDe(result, cliente);
      perto(fromDecimal(String(cents(line.centavos))), valor, `${cliente} (centavos)`);
      perto(line.exato, valor, `${cliente} (exato)`);
    }

    exatos(result);
  });

  it('CM % soma 106,2% (DA-01): não normaliza; aparece como INFO com o excedente', () => {
    assert.equal(toFixed(result.somaPct, 3), '1.062');
    const info = result.avisos.find((a) => a.codigo === 'cm-soma');
    assert.equal(info.nivel, 'INFO');
    assert.match(info.texto, /106,20%/);
  });

  it('DA-04: conta ENEL de A × soma do espelho, só os dois valores (INFO)', () => {
    const info = result.avisos.find((a) => a.codigo === 'enel-espelho');
    assert.equal(info.nivel, 'INFO');
    assert.match(info.texto, /R\$ 822\.272,08 × soma do espelho da fatura R\$ 954\.426,17/);
  });
});

describe('Aceite G3 — sistema novo × oráculo do SIGA, por cliente (± R$ 0,01)', () => {
  const casos = [
    ['2026-08', {}],
    ['2026-09', {}],
    ['2026-09', { cmFonte: 'REGRA' }],
    ['2026-09', { cmFonte: 'SIMPLES' }],
    ['2026-09', { baseModo: 'NORMALIZADO' }],
  ];
  for (const [month, modo] of casos) {
    it(`${month} ${JSON.stringify(modo)}`, () => {
      const novo = calculateG3(calcInput(fixtureAceite(month), modo));
      const antigo = siga(month, modo);
      perto(novo.tarifa, String(antigo.tarifa), 'tarifa');
      perto(novo.C, String(antigo.C), 'C');
      perto(novo.custoTotal, String(antigo.custoTotal), 'custo total');
      assert.deepEqual(novo.linhas.map((l) => l.clienteId).sort(), antigo.linhas.map((l) => l.nome).sort());
      for (const line of antigo.linhas) {
        const nova = totalDe(novo, line.nome);
        perto(fromDecimal(String(cents(nova.centavos))), String(line.total), `${line.nome} (centavos)`);
      }

      exatos(novo);
    });
  }
});
