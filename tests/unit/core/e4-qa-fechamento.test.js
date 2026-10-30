// QA da E4 na tela (Bruno, 30/10/2026), defeitos 1, 4 e 5: pedir e aprovar o fechamento são recusados (409) sem cálculo ou se
// o hash das entradas de agora difere do último cálculo — no G3, no G1+G2 e no ABL; o pedido mostra ao gestor a versão do
// cálculo, o total cobrado, cobrado − custo e se o cálculo confere; ABL sem lançamento só fecha com confirmação explícita.
// Clientes CLI-xx; fixtures de aceite.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createE1World } from '../../helpers/e1-world.js';
import { loadG3Fixture } from '../../helpers/g3-fixture.js';
import { loadG1G2Fixture } from '../../helpers/g1g2-fixture.js';
import { loadAblFixture } from '../../helpers/abl-fixture.js';
import { fixtureAceite } from '../../aceite/montar-g3.js';
import { fixtureG1G2 } from '../../aceite/montar-g1g2.js';

const MONTH = '2026-09';
const code = (expected) => (error) => error.code === expected;

test('QA-E4-F1 G1+G2: sem cálculo → 409; custo mudado depois do cálculo → 409 (o caso do QA); mudança durante o pedido → aprovação 409', async () => {
  const env = await createE1World();
  const operador = env.as('operador');
  await loadG1G2Fixture(env, fixtureG1G2(MONTH));
  await env.competences.sendToReview(operador, MONTH, 'G1G2', 'c');
  await assert.rejects(env.competences.requestClose(operador, MONTH, 'G1G2', 'c'), (error) => {
    assert.equal(error.code, 'no-calculation');
    assert.equal(error.message, 'Calcule a Energia G1+G2 de 09/2026 antes de pedir o fechamento.');
    return true;
  });

  const calc = await env.g1g2Calc.calculate(operador, MONTH, 'c');
  const { version, custos } = await env.g1g2Entries.entriesAt(MONTH);
  const changed = custos.map((row, index) => ({
    categoria: row.categoriaId,
    valor: (index === 0 ? String(Number(row.valor) + 1) : row.valor).replace('.', ','),
  }));
  await env.g1g2Entries.save(operador, MONTH, 'custos', changed, version, 'c');
  await assert.rejects(env.competences.requestClose(operador, MONTH, 'G1G2', 'c'), (error) => {
    assert.equal(error.code, 'calculation-outdated');
    assert.match(error.message, /^As entradas da Energia G1\+G2 de 09\/2026 mudaram depois do último cálculo \(versão 1\)/);
    return true;
  });

  // Recalculado: o pedido passa e mostra o resumo ao gestor (defeito 4).
  const second = await env.g1g2Calc.calculate(operador, MONTH, 'c');
  assert.notEqual(second.hash, calc.hash);
  const id = await env.submit(() => env.competences.requestClose(operador, MONTH, 'G1G2', 'c'));
  const request = (await env.approvalStore.get(id)).payload;
  assert.equal(request.after['Versão do cálculo'], '2');
  assert.match(request.after['Total cobrado'], /^R\$ \d{1,3}(\.\d{3})*,\d{2}$/);
  assert.match(request.after['Cobrado − custo'], /^R\$ -?\d/);
  assert.equal(request.after['Cálculo confere com as entradas'], 'Sim');

  // Com o pedido na fila, uma categoria nova que vale no mês muda as entradas: aprovar é recusado.
  await env.passThrough(() =>
    env.g1g2Setup.save(operador, 'categorias', { nome: 'Nova no mês', ordem: 99, inicio: MONTH, justificativa: 'x' }, {}, 'c'),
  );
  await assert.rejects(env.approve(id), code('calculation-outdated'));
  assert.equal((await env.competenceStore.getByMonth(MONTH)).rateios.find((r) => r.rateio === 'G1G2').estado, 'EM_CONFERENCIA');
});

test('QA-E4-F1 G3: sem cálculo → 409; ajuste lançado depois do cálculo → 409; recalculado fecha, com o resumo e a foto conferindo', async () => {
  const env = await createE1World();
  const operador = env.as('operador');
  const { clientId } = await loadG3Fixture(env, fixtureAceite(MONTH));
  await env.competences.sendToReview(operador, MONTH, 'G3', 'c');
  await assert.rejects(env.competences.requestClose(operador, MONTH, 'G3', 'c'), code('no-calculation'));

  await env.g3Calc.calculate(operador, MONTH, 'c');
  const adjustment = { mes: MONTH, rateio: 'G3', cliente: clientId('CLI-01'), tipo: 'VALOR', valor: '-10,00', justificativa: 'Crédito' };
  await env.competences.addAdjustment(operador, adjustment, 'c');
  await assert.rejects(env.competences.requestClose(operador, MONTH, 'G3', 'c'), code('calculation-outdated'));

  await env.g3Calc.calculate(operador, MONTH, 'c');
  const id = await env.submit(() => env.competences.requestClose(operador, MONTH, 'G3', 'c'));
  assert.equal((await env.approvalStore.get(id)).payload.after['Versão do cálculo'], '2');
  await env.approve(id);
  const foto = await env.g3CalcStore.latestSnapshot(MONTH, 'G3');
  assert.deepEqual([foto.calculoVersao, foto.calculoConfere], [2, true]);
});

test('QA-E4-F1/F5 ABL: sem lançamento → 409 pedindo confirmação; confirmado, fecha; com lançamento, o resumo vai ao gestor', async () => {
  const empty = await createE1World();
  const operador = empty.as('operador');
  await loadAblFixture(empty);
  await empty.competences.sendToReview(operador, MONTH, 'ABL', 'c');
  await assert.rejects(empty.competences.requestClose(operador, MONTH, 'ABL', 'c'), (error) => {
    assert.equal(error.code, 'abl-no-entries');
    assert.match(error.message, /nenhum lançamento neste mês/);
    return true;
  });
  const confirmed = await empty.submit(() => empty.competences.requestClose(operador, MONTH, 'ABL', 'c', { confirmEmpty: true }));
  assert.equal((await empty.approvalStore.get(confirmed)).payload.after['Lançamentos'], 'nenhum (confirmado por quem pediu)');
  await empty.approve(confirmed); // a confirmação vai junto no pedido e vale na aprovação
  assert.equal((await empty.competenceStore.getByMonth(MONTH)).rateios.find((r) => r.rateio === 'ABL').estado, 'FECHADO');

  const env = await createE1World();
  const { lancamento } = await loadAblFixture(env);
  await env.abl.create(env.as('operador'), await lancamento(), 'c');
  await env.competences.sendToReview(env.as('operador'), MONTH, 'ABL', 'c');
  const id = await env.submit(() => env.competences.requestClose(env.as('operador'), MONTH, 'ABL', 'c'));
  const after = (await env.approvalStore.get(id)).payload.after;
  assert.equal(after['Lançamentos'], 'OPS-2026-0001 v1');
  assert.equal(after['Valor dos lançamentos'], 'R$ 19.470,00');
  assert.equal(after['Lançamentos conferem com o cadastro do mês'], 'Sim');
  await env.approve(id);
});
