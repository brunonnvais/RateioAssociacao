// E2 — serviço do cálculo do G3 (plano da E2, seção 5; DA-49): junta o que vale no mês pelos serviços de verdade, grava com
// versão e hash, e a foto no fechamento aprovado. O teste obrigatório do Bruno: o cálculo de hoje de um mês fechado dá o MESMO
// resultado da foto, mesmo com cadastro e parâmetros alterados para os meses seguintes (o mês fechado não reabre, DA-69).
// Fixture de aceite de set/2026 (clientes CLI-xx).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createE1World } from '../../helpers/e1-world.js';
import { loadG3Fixture } from '../../helpers/g3-fixture.js';
import { calculateG3 } from '../../../src/server/core/g3/calculation.js';
import { AccessDeniedError } from '../../../src/server/core/shared/errors.js';
import { calcInput, fixtureAceite } from '../../aceite/montar-g3.js';

const code = (expected) => (error) => error.code === expected;
const MONTH = '2026-09';

/** Total em centavos por código de cliente (CLI-xx). */
async function totals(env, calc) {
  const out = {};
  for (const line of calc.resultado.linhas) out[(await env.registryStore.getClient(line.clienteId)).shortName] = line.centavos;
  return out;
}

test('G3CALC-TC-001 calcular pelos serviços = cálculo puro da fixture (CT07); versão, hash e trilha; FINANCEIRO não calcula', async () => {
  const env = await createE1World();
  await loadG3Fixture(env, fixtureAceite(MONTH));
  await assert.rejects(env.g3Calc.calculate(env.as('financeiro'), MONTH, 'c'), AccessDeniedError);
  const calc = await env.g3Calc.calculate(env.as('operador'), MONTH, 'c');
  assert.equal(calc.versao, 1);
  assert.match(calc.hash, /^[0-9a-f]{64}$/);
  assert.equal(calc.resultado.tarifa.decimal, '0.3687575101');

  const expected = calculateG3(calcInput(fixtureAceite(MONTH)));
  const byCode = Object.fromEntries(expected.linhas.map((l) => [l.clienteId, l.centavos.toString()]));
  assert.deepEqual(await totals(env, calc), byCode, 'mesmos centavos do cálculo puro sobre a fixture');
  assert.deepEqual(byCode, {
    'CLI-01': '36696518',
    'CLI-02': '22861296',
    'CLI-03': '64528409',
    'CLI-04': '68916719',
    'CLI-05': '45980561',
    'CLI-06': '235636',
  });

  const again = await env.g3Calc.calculate(env.as('operador'), MONTH, 'c');
  assert.deepEqual([again.versao, again.hash], [2, calc.hash], 'recalcular sem mudança: nova versão, mesmo hash');
  const view = await env.g3Calc.get(env.as('diretoria'), MONTH);
  assert.deepEqual([view.calculo.versao, view.calculo.atual, view.podeCalcular], [2, true, false]);
  const trail = (await env.world.audit.list()).filter((entry) => entry.entityType === 'g3-calculo');
  assert.equal(trail.length, 2);
  assert.equal(trail[0].after['Total cobrado'], 'R$ 2392191.39');
});

test('G3CALC-TC-002 o cálculo não fecha sem tarifa (DA-08) nem com parâmetro faltando: lista o que falta, nada é gravado', async () => {
  const env = await createE1World();
  const fx = fixtureAceite(MONTH);
  fx.entradas.espelho = fx.entradas.espelho.filter((row) => !['consPonta', 'consFP'].includes(row.linha));
  delete fx.parametros['g3.cliente_base_menos_manutencao_85'];
  await loadG3Fixture(env, fx);
  await assert.rejects(env.g3Calc.calculate(env.as('operador'), MONTH, 'c'), (error) => {
    assert.equal(error.code, 'calculation-blocked');
    assert.match(error.message, /Sem tarifa/);
    assert.match(error.message, /C − manutenção 85% G3/);
    return true;
  });
  assert.equal((await env.g3Calc.get(env.as('operador'), MONTH)).calculo, null);
});

test('DA49-TC-005 o cálculo de hoje de um mês fechado dá o mesmo resultado da foto, mesmo com mudanças para os meses seguintes', async () => {
  const env = await createE1World();
  const operador = env.as('operador');
  await loadG3Fixture(env, fixtureAceite(MONTH));
  const first = await env.g3Calc.calculate(operador, MONTH, 'c');

  // Com o mês aberto, uma entrada do próprio mês muda o hash (revisão da E7.2, B2); voltar ao valor de antes volta o hash.
  const original = await env.g3Entries.entriesAt(MONTH);
  const costsWith = (first) =>
    original.custos.map((row, index) => ({ categoria: row.categoriaId, valor: index === 0 ? first : row.valor.replace('.', ',') }));
  await env.g3Entries.save(operador, MONTH, 'custos', costsWith('822.372,08'), original.version, 'c');
  assert.notEqual(env.g3Calc.hashOf(await env.g3Calc.gather(MONTH)), first.hash);
  const changedEntries = await env.g3Entries.entriesAt(MONTH);
  await env.g3Entries.save(operador, MONTH, 'custos', costsWith(original.custos[0].valor.replace('.', ',')), changedEntries.version, 'c');
  assert.equal(env.g3Calc.hashOf(await env.g3Calc.gather(MONTH)), first.hash);

  // Fechar: a foto grava as entradas e vigências usadas e confere com o cálculo.
  await env.competences.sendToReview(operador, MONTH, 'G3', 'c');
  await env.passThrough(() => env.competences.requestClose(operador, MONTH, 'G3', 'c'));
  const foto = await env.g3CalcStore.latestSnapshot(MONTH, 'G3');
  assert.deepEqual([foto.hash, foto.calculoVersao, foto.calculoConfere], [first.hash, 1, true]);
  await assert.rejects(env.g3Calc.calculate(operador, MONTH, 'c'), code('closed'));

  // Mudanças só para os meses seguintes: parâmetro, divisão e cadastro do G3 a partir de 10/2026.
  const later = { inicio: '2026-10', justificativa: 'Mudança para outubro' };
  await env.passThrough(() => env.parameters.proposeValue(operador, { chave: 'g3.ml_tarifa_fixo', valor: '1.300.000,00', ...later }, 'c'));
  await env.passThrough(() => env.parameters.proposeValue(operador, { chave: 'g3.fator_relogio', valor: '50', ...later }, 'c'));
  const { relogios } = await env.g3Setup.list(operador, MONTH);
  const vestiario = relogios.find((r) => r.nome === 'Relógio 6 — vestiário');
  await env.passThrough(() =>
    env.g3Setup.save(
      operador,
      'relogios',
      { nome: vestiario.nome, unidade: 'KWH', destino: 'NAO_COBRADO', ordem: vestiario.ordem, ...later },
      { id: vestiario.id, version: vestiario.ultimaVigenciaId },
      'c',
    ),
  );

  // DA-69: o mês fechado não reabre. O cálculo de hoje dele (as entradas e vigências do mês) dá o mesmo hash e os mesmos
  // centavos, cliente a cliente: o que mudou para outubro não toca setembro.
  const input = await env.g3Calc.gather(MONTH);
  assert.equal(env.g3Calc.hashOf(input), first.hash, 'mesmas entradas e vigências do mês');
  assert.equal((await env.g3Calc.get(operador, MONTH)).calculo.atual, true);
  const again = calculateG3(input);
  assert.deepEqual(
    again.linhas.map((l) => [l.clienteId, String(l.centavos)]),
    first.resultado.linhas.map((l) => [l.clienteId, String(l.centavos)]),
  );
  assert.equal(String(again.totalCobradoCentavos), String(first.resultado.totalCobradoCentavos));

  // E a entrada do próprio mês não muda mais (409).
  const entries = await env.g3Entries.entriesAt(MONTH);
  const changed = entries.custos.map((row, index) => ({
    categoria: row.categoriaId,
    valor: index === 0 ? '822.372,08' : row.valor.replace('.', ','),
  }));
  await assert.rejects(env.g3Entries.save(operador, MONTH, 'custos', changed, entries.version, 'c'), code('closed'));
});
