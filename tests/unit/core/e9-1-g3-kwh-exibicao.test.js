// C1 (E9.1; SIGA v39.45, kwhExibDe): kWh de exibição no G3 — muda só o consumo total (kWh) mostrado no demonstrativo; o R$,
// o % e o total cobrado seguem o kWh real. Fixture de aceite de set/2026 (clientes CLI-xx).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { calculateG3 } from '../../../src/server/core/g3/calculation.js';
import { g3Document, RELOGIOS_NO_PDF } from '../../../src/server/core/documents/g3-document.js';
import { serialize } from '../../../src/server/core/shared/calculation-record.js';
import { createE1World } from '../../helpers/e1-world.js';
import { loadG3Fixture } from '../../helpers/g3-fixture.js';
import { calcInput, fixtureAceite } from '../../aceite/montar-g3.js';

const MONTH = '2026-09';

test('G3EXIB-001 o kWh de exibição não muda R$, % nem total; sem cobrança vira aviso; vale o PRIMEIRO lançado (SIGA)', () => {
  const input = calcInput(fixtureAceite(MONTH));
  const plain = calculateG3(input);
  const [first] = input.entries.consumos;
  const withDisplay = calculateG3({
    ...input,
    ajustes: [
      ...input.ajustes,
      { id: 'k1', clienteId: first.clienteId, tipo: 'KWH_EXIBICAO', valorCentavos: null, kwh: '999' },
      { id: 'k2', clienteId: first.clienteId, tipo: 'KWH_EXIBICAO', valorCentavos: null, kwh: '1234.5' },
      { id: 'k3', clienteId: 'CLI-SEM-CONSUMO', tipo: 'KWH_EXIBICAO', valorCentavos: null, kwh: '10' },
      // CLI-06: só relógio próprio no mês (sem linha de consumo), como o restaurante do SIGA — aceita (revisão, M3)
      { id: 'k4', clienteId: 'CLI-06', tipo: 'KWH_EXIBICAO', valorCentavos: null, kwh: '77' },
    ],
  });
  assert.equal(withDisplay.totalCobradoCentavos, plain.totalCobradoCentavos);
  for (const line of plain.linhas) {
    const other = withDisplay.linhas.find((item) => item.clienteId === line.clienteId);
    assert.equal(other.centavos, line.centavos, line.clienteId);
    assert.deepEqual(other.pct, line.pct, line.clienteId);
  }

  const shown = withDisplay.linhas.find((line) => line.clienteId === first.clienteId);
  assert.equal(serialize(shown).kwhExibicao.decimal, '999.0000000000');
  assert.equal(serialize(withDisplay.linhas.find((line) => line.clienteId === 'CLI-06')).kwhExibicao.decimal, '77.0000000000');
  assert.deepEqual(
    withDisplay.avisos.filter((a) => a.codigo === 'kwh-exibicao-repetido').map((a) => a.clienteId),
    [first.clienteId],
  );
  assert.equal(
    withDisplay.linhas.some((line) => line.clienteId === 'CLI-SEM-CONSUMO'),
    false,
    'não cria linha de cobrança',
  );
  assert.deepEqual(
    withDisplay.avisos.filter((a) => a.codigo === 'kwh-exibicao-sem-consumo').map((a) => a.clienteId),
    ['CLI-SEM-CONSUMO'],
  );
  assert.equal(
    plain.linhas.some((line) => 'kwhExibicao' in line),
    false,
    'sem o ajuste, a linha não muda (meses já calculados ficam iguais)',
  );
});

test('G3EXIB-002 o demonstrativo mostra o consumo total de exibição no lugar do real; sem o ajuste, o real', () => {
  const input = calcInput(fixtureAceite(MONTH));
  const [first] = input.entries.consumos;
  const snapshot = { entradas: { ...input, cadastroClientes: [] } };
  const documentOf = (ajustes) =>
    g3Document({
      month: MONTH,
      calc: { resultado: serialize(calculateG3({ ...input, ajustes })) },
      snapshot,
      clienteId: first.clienteId,
      clientName: first.clienteId,
      adjustments: [],
      relogiosNoPdf: RELOGIOS_NO_PDF.AGRUPADOS,
    });
  const plain = documentOf(input.ajustes);
  const display = documentOf([
    ...input.ajustes,
    { id: 'k1', clienteId: first.clienteId, tipo: 'KWH_EXIBICAO', valorCentavos: null, kwh: '1234' },
  ]);
  assert.equal(plain.caixas[2].rotulo, 'Consumo total (kWh)');
  assert.equal(display.caixas[2].rotulo, 'Consumo total (kWh)', 'o rótulo não muda, como no SIGA (revisão, M2)');
  assert.equal(display.caixas[2].valor, '1.234,00');
  assert.deepEqual(display.caixas.slice(0, 2), plain.caixas.slice(0, 2), 'câmaras e apoio continuam os reais');
  assert.equal(display.valor, plain.valor, 'o valor do mês não muda');
  assert.equal(display.percentual, plain.percentual, 'o % não muda');
});

test('G3EXIB-003 pelo serviço: o G3 aceita o ajuste KWH_EXIBICAO e o cálculo grava o kWh mostrado sem mudar o total', async () => {
  const env = await createE1World();
  await loadG3Fixture(env, fixtureAceite(MONTH));
  const operador = env.as('operador');
  const before = await env.g3Calc.calculate(operador, MONTH, 'c');
  const clienteId = before.resultado.linhas[0].clienteId;
  await env.competences.addAdjustment(
    operador,
    { mes: MONTH, rateio: 'G3', cliente: clienteId, tipo: 'KWH_EXIBICAO', valor: '1500', justificativa: 'Fictício: exceção do mês' },
    'c',
  );
  const after = await env.g3Calc.calculate(operador, MONTH, 'c');
  assert.equal(after.versao, 2);
  assert.equal(after.resultado.totalCobradoCentavos, before.resultado.totalCobradoCentavos);
  assert.match(after.resultado.linhas[0].kwhExibicao.decimal, /^1500(.0+)?$/);
});
