// E4 — achados da revisão independente (docs/auditoria/e4.md, seção 4), cada um com o cenário que falhava. Clientes CLI-xx;
// valores inventados ou da fixture OPS-3641.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createE1World } from '../../helpers/e1-world.js';
import { loadAblFixture } from '../../helpers/abl-fixture.js';
import { loadG1G2Fixture } from '../../helpers/g1g2-fixture.js';
import { calculateAbl } from '../../../src/server/core/abl/calculation.js';
import { fixtureG1G2 } from '../../aceite/montar-g1g2.js';

const code = (expected) => (error) => error.code === expected;
const participant = (clienteId, area, extra = {}) => ({
  clienteId,
  area,
  pctFixo: null,
  emiteNf: false,
  pctImposto: null,
  valorNegociadoCentavos: null,
  ...extra,
});

test('REV-E4-M1 exceção com os demais pesando zero é recusada (a diferença não some); área zero não entra no cadastro', async () => {
  assert.throws(
    () =>
      calculateAbl({
        valorTotalCentavos: '100000',
        txAdm: '15',
        participantes: [participant('A', '100', { valorNegociadoCentavos: '50000' }), participant('B', '0')],
      }),
    code('no-weight-for-difference'),
  );
  const env = await createE1World();
  const { clientId, groups } = await loadAblFixture(env);
  await assert.rejects(
    env.ablSetup.save(
      env.as('operador'),
      'areas',
      { cliente: await clientId('CLI-24'), grupo: groups.get('G1'), area: '0', inicio: '2026-09', justificativa: 'x' },
      {},
      'c',
    ),
    code('out-of-range'),
  );
});

test('REV-E4-M2 área única pelo par (cliente, grupo) mesmo depois de renomear o cliente; o par não muda numa vigência nova', async () => {
  const env = await createE1World();
  const { clientId, groups } = await loadAblFixture(env);
  const operador = env.as('operador');
  const cli01 = await clientId('CLI-01');
  const client = await env.registryStore.getClient(cli01);
  await env.passThrough(() =>
    env.registry.updateClient(
      operador,
      cli01,
      {
        nome: 'CLI-01X',
        grupos: client.grupos.map((g) => ({ grupo: g.grupoId, inicio: g.inicio })),
        fiscal: client.fiscal.map((f) => ({ ...f, pctImposto: f.pctImposto.replace('.', ',') })),
      },
      client.version,
      'c',
    ),
  );
  await assert.rejects(
    env.ablSetup.save(
      operador,
      'areas',
      { cliente: cli01, grupo: groups.get('G3'), area: '10', inicio: '2026-09', justificativa: 'x' },
      {},
      'c',
    ),
    code('duplicate-name'),
  );
  const item = (await env.ablSetup.list(operador, '2026-09')).areas.find((a) => a.clienteId === cli01 && a.grupoId === groups.get('G3'));
  await assert.rejects(
    env.ablSetup.save(
      operador,
      'areas',
      { cliente: cli01, grupo: groups.get('G1'), area: '10', inicio: '2026-10', justificativa: 'x' },
      { id: item.id, version: item.ultimaVigenciaId },
      'c',
    ),
    code('immutable-key'),
  );
});

test('REV-E4-M3 renomear o cliente não deixa o cálculo "desatualizado" (a ordem do desempate fica fora do hash)', async () => {
  const env = await createE1World();
  const operador = env.as('operador');
  const { clientId } = await loadG1G2Fixture(env, fixtureG1G2('2026-09'));
  const calc = await env.g1g2Calc.calculate(operador, '2026-09', 'c');
  const id = clientId('CLI-21');
  const client = await env.registryStore.getClient(id);
  await env.passThrough(() =>
    env.registry.updateClient(
      operador,
      id,
      { nome: 'AAA', grupos: client.grupos.map((g) => ({ grupo: g.grupoId, inicio: g.inicio })) },
      client.version,
      'c',
    ),
  );
  const view = await env.g1g2Calc.get(operador, '2026-09');
  assert.equal(view.calculo.atual, true);
  assert.equal(view.calculo.hash, calc.hash);
});

test('REV-E4-M4 % de imposto diferente do cadastro é mudança: sem justificativa, recusado; com, aplicado', async () => {
  const env = await createE1World();
  const { lancamento } = await loadAblFixture(env);
  const operador = env.as('operador');
  await assert.rejects(
    env.abl.create(operador, await lancamento({ 'CLI-23': { emiteNf: true, pctImposto: '10' } }), 'c'),
    code('invalid-text'),
  );
  // Mesmo valor do cadastro: não é mudança, não pede justificativa.
  await env.abl.create(operador, await lancamento({ 'CLI-23': { emiteNf: true, pctImposto: '14,25' } }), 'c');
  await env.abl.create(
    operador,
    await lancamento({ 'CLI-23': { emiteNf: true, pctImposto: '10', justificativaNf: 'Alíquota do contrato' } }),
    'c',
  );
  const [plain, changed] = (await env.abl.list(operador, '2026-09')).lancamentos;
  const cli23 = (l) => l.participantes.find((p) => p.cliente === 'CLI-23');
  assert.deepEqual(
    [cli23(plain).pctImposto, cli23(changed).pctImposto, cli23(changed).justificativaNf],
    ['14.25', '10', 'Alíquota do contrato'],
  );
  assert.notEqual(cli23(plain).valorFinal, cli23(changed).valorFinal);
});

test('REV-E4-B1/B2 área mudada no mês aberto marca o lançamento como desatualizado e a foto como divergente; 31/02 é recusado', async () => {
  const env = await createE1World();
  const { groups, lancamento } = await loadAblFixture(env);
  const operador = env.as('operador');
  await assert.rejects(env.abl.create(operador, { ...(await lancamento()), data: '2026-02-31' }, 'c'), code('invalid-date'));
  await env.abl.create(operador, await lancamento(), 'c');
  assert.equal((await env.abl.list(operador, '2026-09')).lancamentos[0].atual, true);
  const cli23 = (await env.ablSetup.list(operador, '2026-09')).areas.find((a) => a.nome === 'CLI-23 · G3');
  // Uma vigência nova da área que começa no mês aberto (09/2026 → só depois da vigência atual: usa 2026-10 e fecha 10).
  await env.passThrough(() =>
    env.ablSetup.save(
      operador,
      'areas',
      { cliente: cli23.clienteId, grupo: groups.get('G3'), area: '1', inicio: '2026-10', justificativa: 'x' },
      { id: cli23.id, version: cli23.ultimaVigenciaId },
      'c',
    ),
  );
  assert.equal((await env.abl.list(operador, '2026-09')).lancamentos[0].atual, true, 'setembro continua com a área de setembro');

  // Em outubro: um lançamento com a área de outubro; depois, a vigência de outubro é cancelada (volta a de setembro).
  await env.competences.open(operador, '2026-10', 'c');
  const october = await lancamento();
  await env.abl.create(operador, { ...october, data: '2026-10-05' }, 'c');
  const second = (await env.g3SetupStore.listVigencias('area')).find((r) => r.itemId === cli23.id && r.inicio === '2026-10');
  await env.passThrough(() => env.ablSetup.cancelVigencia(operador, 'areas', { id: second.id, justificativa: 'Errado' }, 'c'));
  assert.equal((await env.abl.list(operador, '2026-10')).lancamentos[0].atual, false);
  // QA da E4 (defeito 1): com lançamento desatualizado, o fechamento é recusado (409). A foto, se gravada, aponta o divergente.
  // Desde a E6, o painel de conferência pega primeiro (lançamento desatualizado é ERRO, plano 3.8).
  await assert.rejects(
    env.closeMonth('2026-10', 'ABL'),
    (error) => error.code === 'conference-errors' && error.message.includes('OPS-2026-0002'),
  );
  const foto = await env.abl.snapshotOnClose('2026-10', { userId: 'u' });
  assert.deepEqual([foto.calculoConfere, foto.entradas.divergentes], [false, ['OPS-2026-0002']]);
});

test('REV-E4-B3 DA-52 no ABL: reordenar os participantes não muda nenhum centavo (empate de R$ 1,00 ÷ 3)', () => {
  const rows = ['C', 'A', 'B'].map((id) => participant(id, '1'));
  const totals = (participantes) =>
    Object.fromEntries(
      calculateAbl({ valorTotalCentavos: '100', txAdm: '0', participantes, ordemClientes: ['A', 'B', 'C'] }).linhas.map((l) => [
        l.clienteId,
        [l.baseCentavos, l.centavos],
      ]),
    );
  const expected = totals(rows);
  assert.deepEqual(expected.A, [34n, 34n]);
  assert.deepEqual(totals([...rows].reverse()), expected);
  assert.deepEqual(totals([rows[1], rows[2], rows[0]]), expected);
});
