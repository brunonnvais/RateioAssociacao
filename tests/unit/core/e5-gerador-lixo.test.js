// E5 — gerador e lixo pelos SERVIÇOS (docs/planos/e5-gerador-lixo.md): parâmetros pela fila, entradas do mês, cálculo gravado
// (versão e hash), trava do fechamento (DA-54) e foto (DA-49), contra os mesmos valores do aceite puro. Clientes CLI-xx.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createE1World } from '../../helpers/e1-world.js';
import { loadGeradorFixture, loadLixoFixture } from '../../helpers/e5-fixture.js';
import { fixtureGerador, fixtureLixo } from '../../aceite/montar-gerador-lixo.js';

const MONTH = '2026-08';
const code = (expected) => (error) => error.code === expected;
const centsBy = (calc) => Object.fromEntries(calc.resultado.linhas.map((l) => [l.cliente, l.centavos]));

test('E5-TC-001 gerador pelos serviços: R$ 1.561,64 (CLI-26 R$ 203,01); trava sem cálculo; foto conferindo no fechamento', async () => {
  const env = await createE1World();
  const operador = env.as('operador');
  await loadGeradorFixture(env, fixtureGerador(MONTH));
  await env.competences.sendToReview(operador, MONTH, 'GERADOR', 'c');
  await assert.rejects(env.competences.requestClose(operador, MONTH, 'GERADOR', 'c'), (error) => {
    assert.equal(error.code, 'no-calculation');
    assert.equal(error.message, 'Calcule o Gerador de 08/2026 antes de pedir o fechamento.');
    return true;
  });

  const calc = await env.geradorCalc.calculate(operador, MONTH, 'c');
  assert.equal(calc.resultado.totalCobradoCentavos, '156164');
  assert.equal(centsBy(calc)['CLI-26'], '20301');
  assert.equal(calc.resultado.ocorrencias.length, 5);

  const id = await env.submit(() => env.competences.requestClose(operador, MONTH, 'GERADOR', 'c'));
  assert.equal((await env.approvalStore.get(id)).payload.after['Total cobrado'], 'R$ 1.561,64');
  await env.approve(id);
  const foto = await env.g3CalcStore.latestSnapshot(MONTH, 'GERADOR');
  assert.deepEqual([foto.calculoVersao, foto.calculoConfere, foto.entradas.cadastroClientes.length], [1, true, 4]);
  await assert.rejects(env.geradorEntries.save(operador, MONTH, 'observacao', { texto: 'x' }, 1, 'c'), code('closed'));
});

test('E5-TC-002 lixo pelos serviços: R$ 25.046,60; contrato R$ 3.500,00; entrada mudada depois do cálculo → trava (409)', async () => {
  const env = await createE1World();
  const operador = env.as('operador');
  await loadLixoFixture(env, fixtureLixo(MONTH));
  const calc = await env.lixoCalc.calculate(operador, MONTH, 'c');
  assert.equal(calc.resultado.totalCobradoCentavos, '2504660');
  assert.deepEqual(
    ['CLI-28', 'CLI-30', 'CLI-29', 'CLI-32'].map((name) => centsBy(calc)[name]),
    ['33737', '393648', '1086302', '350000'],
  );

  const { version } = await env.lixoEntries.entriesAt(MONTH);
  await env.lixoEntries.save(operador, MONTH, 'valores', { lixoG12: '3405,12', lixoG3: '12504,52', cadri: '100,00' }, version, 'c');
  assert.equal((await env.lixoCalc.get(operador, MONTH)).calculo.atual, false);
  await env.competences.sendToReview(operador, MONTH, 'LIXO', 'c');
  await assert.rejects(env.competences.requestClose(operador, MONTH, 'LIXO', 'c'), (error) => {
    assert.equal(error.code, 'calculation-outdated');
    assert.match(error.message, /^As entradas do Lixo orgânico de 08\/2026 mudaram/);
    return true;
  });

  // CADRI entra no pool, mas fora da base da taxa adm. (DA-18a): + R$ 100,00 exatos no total.
  const second = await env.lixoCalc.calculate(operador, MONTH, 'c');
  assert.equal(second.resultado.totalCobradoCentavos, '2514660');
  const id = await env.submit(() => env.competences.requestClose(operador, MONTH, 'LIXO', 'c'));
  await env.approve(id);
  const foto = await env.g3CalcStore.latestSnapshot(MONTH, 'LIXO');
  assert.deepEqual([foto.calculoVersao, foto.calculoConfere], [2, true]);
  assert.ok(
    foto.entradas.cadastroClientes.every((c) => Number.isInteger(c.codigo)),
    'a foto leva o código do cliente (DA-53)',
  );
});

test('E5-TC-003 entradas do gerador: queda de outro mês, retorno antes da queda e 31/02 recusados; regravar igual não desatualiza', async () => {
  const env = await createE1World();
  const operador = env.as('operador');
  await loadGeradorFixture(env, fixtureGerador(MONTH));
  const save = async (itens) =>
    env.geradorEntries.save(operador, MONTH, 'ocorrencias', itens, (await env.geradorEntries.entriesAt(MONTH)).version, 'c');
  const field = (expected) => (error) => error.details.field === expected;
  await assert.rejects(save([{ queda: '2026-09-01T09:00', retorno: '2026-09-01T10:00' }]), code('wrong-month'));
  await assert.rejects(save([{ queda: '2026-08-03T09:00', retorno: '2026-08-03T08:59' }]), code('return-before-fall'));
  await assert.rejects(save([{ queda: '2026-08-03T09:00', retorno: '2026-02-31T10:00' }]), field('itens.0.retorno'));
  await assert.rejects(save([{ queda: '2026-08-03 09:00', retorno: '2026-08-03T10:00' }]), code('invalid-date'));

  const calc = await env.geradorCalc.calculate(operador, MONTH, 'c');
  const fx = fixtureGerador(MONTH);
  assert.deepEqual(await save(fx.ocorrencias), { unchanged: true });
  // Mesmo conteúdo com outra observação numa ocorrência: muda a trilha, não o cálculo (o hash usa queda e retorno).
  await save(fx.ocorrencias.map((o, i) => (i === 0 ? { ...o, obs: 'outra' } : o)));
  const view = await env.geradorCalc.get(operador, MONTH);
  assert.deepEqual([view.calculo.atual, view.calculo.hash], [true, calc.hash]);
});

test('E5-TC-004 lixo: valor negativo e número ambíguo recusados; "5.742.718" aceito; parâmetro faltando recusa o cálculo com a lista', async () => {
  const env = await createE1World();
  const operador = env.as('operador');
  await env.competences.open(operador, MONTH, 'c');
  const save = async (values) =>
    env.lixoEntries.save(operador, MONTH, 'valores', values, (await env.lixoEntries.entriesAt(MONTH)).version, 'c');
  await assert.rejects(save({ lixoG12: '-1,00' }), code('invalid-value'));
  await assert.rejects(save({ lixoG12: '1.234' }), (error) => /ambíguo/.test(error.message) && error.details.field === 'lixoG12');
  await save({ lixoG12: '5.742.718', lixoG3: '', cadri: '' });
  assert.deepEqual((await env.lixoEntries.entriesAt(MONTH)).valores, { lixoG12: '5742718', lixoG3: null, cadri: null });
  await assert.rejects(env.lixoCalc.calculate(operador, MONTH, 'c'), (error) => {
    assert.equal(error.code, 'calculation-blocked');
    assert.ok(error.details.erros.some((e) => /Taxa de administração do lixo/.test(e)));
    return true;
  });
});

test('E5-TC-005 permissões: FINANCEIRO e DIRETORIA consultam; só o OPERADOR lança e calcula', async () => {
  const env = await createE1World();
  await loadGeradorFixture(env, fixtureGerador(MONTH));
  for (const key of ['financeiro', 'diretoria', 'aprovador']) {
    assert.equal((await env.geradorEntries.get(env.as(key), MONTH)).canEdit, false, key);
    await assert.rejects(env.geradorCalc.calculate(env.as(key), MONTH, 'c'), code('access-denied'), key);
    await assert.rejects(env.lixoEntries.save(env.as(key), MONTH, 'observacao', { texto: 'x' }, 0, 'c'), code('access-denied'), key);
  }
});
