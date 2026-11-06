// E4 — rateio por área ABL pelos serviços de verdade (docs/planos/e4-abl.md): áreas e % fixos no cadastro por rateio (fila,
// vigência), lançamentos (participantes, grupo de origem, NF do cadastro, exceção, número OPS), comunicado, fechamento com
// foto. Fixture OPS-3641 (clientes CLI-xx).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createE1World } from '../../helpers/e1-world.js';
import { ablFixture, loadAblFixture } from '../../helpers/abl-fixture.js';
import { AccessDeniedError, StateConflictError } from '../../../src/server/core/shared/errors.js';

const code = (expected) => (error) => error.code === expected;

test('ABL-TC-001 áreas: área m² OU % fixo, um par cliente × grupo por mês, fila e 409 no mês fechado do ABL', async () => {
  const env = await createE1World({ travaDoFechamento: false });
  const { clientId, groups } = await loadAblFixture(env);
  const operador = env.as('operador');
  const save = (input) => env.ablSetup.save(operador, 'areas', { inicio: '2026-09', justificativa: 'x', ...input }, {}, 'c');
  const cli = await clientId('CLI-24');
  await assert.rejects(
    env.ablSetup.save(
      env.as('financeiro'),
      'areas',
      { cliente: cli, grupo: groups.get('G3'), area: '1', inicio: '2026-09', justificativa: 'x' },
      {},
      'c',
    ),
    AccessDeniedError,
  );
  await assert.rejects(save({ cliente: cli, grupo: groups.get('G3'), area: '10', pctFixo: '5' }), code('area-or-fixed'));
  await assert.rejects(save({ cliente: cli, grupo: groups.get('G3') }), code('area-or-fixed'));
  await assert.rejects(
    save({ cliente: cli, grupo: groups.get('Diversos'), area: '5' }),
    code('duplicate-name'),
    'CLI-24 já tem área no Diversos',
  );
  await assert.rejects(save({ cliente: cli, grupo: groups.get('G3'), pctFixo: '100' }), code('out-of-range'));
  await env.passThrough(() => save({ cliente: cli, grupo: groups.get('G3'), pctFixo: '5' }));
  const { areas } = await env.ablSetup.setupAt('2026-09');
  const fixed = areas.find((a) => a.clienteId === cli && a.grupoId === groups.get('G3'));
  assert.deepEqual([fixed.pctFixo, fixed.areaM2, fixed.nome], ['5', null, 'CLI-24 · G3']);
  assert.equal(areas.find((a) => a.nome === 'Vacância Mezanino (G3) · G3').marcadoPorPadrao, false, 'DA-21: vacância desmarcada');
  await env.closeMonth('2026-09', 'ABL');
  await assert.rejects(
    save({ cliente: cli, grupo: groups.get('G1'), area: '1' }),
    (e) => e instanceof StateConflictError && /ABL/.test(e.message),
  );
});

test('ABL-TC-002 lançamento OPS-3641 pelos serviços: número OPS-2026-0001, valores do cálculo, NF do cadastro, comunicado e trilha', async () => {
  const env = await createE1World();
  const { lancamento } = await loadAblFixture(env);
  const operador = env.as('operador');
  await assert.rejects(env.abl.create(env.as('financeiro'), await lancamento(), 'c'), AccessDeniedError);
  const created = await env.abl.create(operador, await lancamento(), 'c');
  assert.equal(created.numero, 'OPS-2026-0001');
  const { lancamentos, canEdit } = await env.abl.list(env.as('diretoria'), '2026-09');
  assert.equal(canEdit, false);
  const [l] = lancamentos;
  const byName = Object.fromEntries(l.participantes.map((p) => [p.cliente, p]));
  assert.deepEqual(
    Object.fromEntries(Object.entries(byName).map(([name, p]) => [name, p.valorBase])),
    { 'CLI-01': '6.021,15', 'CLI-02': '2.763,31', 'CLI-05': '2.668,65', 'CLI-17': '14,08', 'CLI-22': '4.054,43', 'CLI-23': '3.948,38' },
    'os valores-base do SIGA',
  );
  assert.deepEqual([byName['CLI-23'].emiteNf, byName['CLI-23'].pctImposto, byName['CLI-02'].emiteNf], [true, '14.25', false]);
  assert.equal(l.valorTotal, '19.470,00');
  assert.equal(
    byName['CLI-17'].comunicado,
    `Cliente: CLI-17 · Área: 99 · Participação: ${byName['CLI-17'].participacao}% · Valor: R$ ${byName['CLI-17'].valorFinal} · OPS-2026-0001 — 03/09/2026 (Esgotamento)`,
  );
  const trail = (await env.world.audit.list()).filter((e) => e.entityType === 'abl-lancamento');
  assert.equal(trail.length, 1);
  assert.equal(trail[0].after['Taxa adm.'], '15%');
});

test('ABL-TC-003 candidatos: vacância e "Outros" desmarcados (DA-21); cliente em dois grupos escolhe o grupo de origem', async () => {
  const env = await createE1World();
  const { clientId, groups, lancamento } = await loadAblFixture(env);
  const prepared = await env.abl.prepare(env.as('operador'), '2026-09', [groups.get('G3'), groups.get('G3 Fria')]);
  const cli01 = prepared.candidatos.find((c) => c.cliente === 'CLI-01');
  assert.deepEqual(
    cli01.grupos.map((g) => [g.codigo, g.area]),
    [
      ['G3', '42330.66'],
      ['G3 FRIA', '29161.39'],
    ],
  );
  assert.equal(prepared.candidatos.find((c) => c.cliente.startsWith('Vacância')).marcado, false);
  assert.equal(prepared.txAdmPadrao, '15');

  // Escolher G3 Fria como origem do CLI-01 muda a área usada.
  const input = await lancamento();
  input.grupos.push(groups.get('G3 Fria'));
  const cli = await clientId('CLI-01');
  input.participantes = input.participantes.map((p) => (p.cliente === cli ? { ...p, grupo: groups.get('G3 Fria') } : p));
  await env.abl.create(env.as('operador'), input, 'c');
  const [l] = (await env.abl.list(env.as('operador'), '2026-09')).lancamentos;
  assert.equal(l.participantes.find((p) => p.cliente === 'CLI-01').area, '29161.39');
});

test('ABL-TC-004 exceção e NF exigem justificativa; recusas do cálculo; alterar com a versão; excluir com motivo; número nunca reaproveitado', async () => {
  const env = await createE1World();
  const { clientId, lancamento } = await loadAblFixture(env);
  const operador = env.as('operador');
  const cli01 = await clientId('CLI-01');
  await assert.rejects(
    env.abl.create(operador, await lancamento({ 'CLI-01': { valorNegociado: '5.000,00' } }), 'c'),
    (e) => e.details.field === 'participantes.1.justificativaExcecao',
  );
  await assert.rejects(
    env.abl.create(operador, await lancamento({ 'CLI-02': { emiteNf: true, pctImposto: '14,25' } }), 'c'),
    code('invalid-text'),
  );
  await assert.rejects(
    env.abl.create(operador, await lancamento({ 'CLI-01': { valorNegociado: '90.000,00', justificativaExcecao: 'x' } }), 'c'),
    code('negative-final'),
  );
  await assert.rejects(env.abl.create(operador, { ...(await lancamento()), txAdm: '100' }, 'c'), code('invalid-rate'));
  await assert.rejects(env.abl.create(operador, { ...(await lancamento()), data: '2026-13-01' }, 'c'), code('invalid-date'));

  const created = await env.abl.create(
    operador,
    await lancamento({ 'CLI-01': { valorNegociado: '5.000,00', justificativaExcecao: 'Acordo com o cliente' } }),
    'c',
  );
  let [l] = (await env.abl.list(operador, '2026-09')).lancamentos;
  assert.equal(l.participantes.find((p) => p.clienteId === cli01).valorFinal, '5.000,00');
  const same = await lancamento({ 'CLI-01': { valorNegociado: '5.000,00', justificativaExcecao: 'Acordo com o cliente' } });
  assert.deepEqual(await env.abl.update(operador, created.id, { ...same, justificativa: 'Conferência' }, 1, 'c'), { unchanged: true });
  await assert.rejects(env.abl.update(operador, created.id, await lancamento(), 9, 'c'), code('concurrency-conflict'));
  // DA-53: a alteração exige justificativa e vai pela fila; até a aprovação, nada muda no lançamento.
  const revised = { ...(await lancamento()), descricao: 'Esgotamento (revisado)' };
  await assert.rejects(env.abl.update(operador, created.id, revised, 1, 'c'), code('invalid-text'));
  const requestId = await env.submit(() => env.abl.update(operador, created.id, { ...revised, justificativa: 'Valor revisto' }, 1, 'c'));
  assert.equal((await env.abl.list(operador, '2026-09')).lancamentos[0].descricao, l.descricao);
  await assert.rejects(env.approve(requestId, 'operador'), code('access-denied'));
  await env.approve(requestId);
  [l] = (await env.abl.list(operador, '2026-09')).lancamentos;
  assert.deepEqual(
    [l.descricao, l.versao, l.participantes.find((p) => p.clienteId === cli01).valorNegociado],
    ['Esgotamento (revisado)', 2, null],
  );
  await assert.rejects(env.abl.remove(operador, created.id, '', 2, 'c'), code('invalid-text'));
  await env.abl.remove(operador, created.id, 'Lançado em duplicidade', 2, 'c');
  await assert.rejects(env.abl.update(operador, created.id, await lancamento(), 3, 'c'), code('removed'));
  const next = await env.abl.create(operador, await lancamento(), 'c');
  assert.equal(next.numero, 'OPS-2026-0002', 'o número do excluído não volta');
});

test('ABL-TC-005 mês fechado: lançar e alterar são recusados (409); a foto guarda os lançamentos e as áreas; a mudança de outubro não toca setembro', async () => {
  const env = await createE1World();
  const { groups, lancamento } = await loadAblFixture(env);
  const operador = env.as('operador');
  const created = await env.abl.create(operador, await lancamento(), 'c');
  await env.closeMonth('2026-09', 'ABL');
  await assert.rejects(env.abl.create(operador, await lancamento(), 'c'), code('closed'));
  const foto = await env.g3CalcStore.latestSnapshot('2026-09', 'ABL');
  assert.deepEqual(
    foto.entradas.lancamentos.map((l) => [l.numero, l.versao]),
    [['OPS-2026-0001', 1]],
  );
  assert.ok(foto.entradas.areas.length > 30);
  assert.ok(foto.entradas.cadastroClientes.some((c) => c.nome === 'CLI-23' && c.fiscal[0].pctImposto === '14.25'));

  // Uma área muda só a partir de outubro: o lançamento de setembro continua atual (lê a vigência de setembro) e não muda mais
  // (DA-69: o mês fechado não reabre).
  const cli23 = (await env.ablSetup.list(operador, '2026-09')).areas.find((a) => a.nome === 'CLI-23 · G3');
  await env.passThrough(() =>
    env.ablSetup.save(
      operador,
      'areas',
      { cliente: cli23.clienteId, grupo: groups.get('G3'), area: '1', inicio: '2026-10', justificativa: 'x' },
      { id: cli23.id, version: cli23.ultimaVigenciaId },
      'c',
    ),
  );
  assert.equal((await env.abl.list(operador, '2026-09')).lancamentos[0].atual, true);
  await assert.rejects(
    env.abl.update(operador, created.id, { ...(await lancamento()), justificativa: 'Conferência' }, 1, 'c'),
    code('closed'),
  );
});

test('ABL-TC-006 a fixture do ABL não tem nome real (só CLI-xx, vacância e "Outros")', () => {
  assert.ok(ablFixture().clientes.every((c) => /^CLI-\d+$|^Vacância|^Outros$/.test(c)));
});

test('Ressalva da E4: grupo inativo recusado também pela API (e fora da lista da tela); na alteração, o grupo já lançado vale', async () => {
  const env = await createE1World();
  const operador = env.as('operador');
  const { lancamento } = await loadAblFixture(env);
  const created = await env.abl.create(operador, await lancamento(), 'c');
  const [groupId] = (await lancamento()).grupos;
  const group = await env.registryStore.getGroup(groupId);
  await env.passThrough(() => env.registry.updateGroup(operador, groupId, { ativo: false }, group.version, 'c'));
  await assert.rejects(env.abl.create(operador, await lancamento(), 'c'), code('inactive-group'));
  const { grupos } = await env.abl.prepare(operador, '2026-09', []);
  assert.ok(!grupos.some((g) => g.id === groupId), 'o grupo inativo não aparece para marcar');
  const input = await lancamento();
  await env.submit(() => env.abl.update(operador, created.id, { ...input, descricao: 'Revisto', justificativa: 'Conferência' }, 1, 'c'));
});

test('DA-57 alteração do ABL: quem pediu não aprova; só com o ABL do mês aberto (recusada com o mês fechado, no pedido e na aprovação)', async () => {
  const env = await createE1World({ travaDoFechamento: false });
  const operador = env.as('operador');
  const { lancamento } = await loadAblFixture(env);
  const created = await env.abl.create(operador, await lancamento(), 'c');
  const change = { ...(await lancamento()), descricao: 'Revisto', justificativa: 'Conferência' };

  // Quem gerou o pedido não aprova (K06): a regra vem antes da permissão, por isso a mensagem é a dela.
  const first = await env.submit(() => env.abl.update(operador, created.id, change, 1, 'c'));
  await assert.rejects(
    env.approve(first, 'operador'),
    (error) => error.code === 'access-denied' && /Quem gerou o pedido/.test(error.message),
  );

  // Pedido pendente e o mês fechado no meio: a aprovação é recusada e o lançamento não muda.
  await env.closeMonth('2026-09', 'ABL');
  await assert.rejects(env.approve(first), code('closed'));
  const [still] = (await env.abl.list(operador, '2026-09')).lancamentos;
  assert.equal(still.versao, 1);
  assert.notEqual(still.descricao, 'Revisto');

  // Com o mês fechado, nem o pedido entra.
  await assert.rejects(env.abl.update(operador, created.id, change, 1, 'c'), code('closed'));
});

test('Aprovação da E6: só um modelo do comunicado ativo por vez; um segundo, só inativo', async () => {
  const env = await createE1World();
  const operador = env.as('operador');
  await loadAblFixture(env); // já cadastra o "Comunicado padrão", ativo desde 2026-09
  const vig = { inicio: '2026-10', justificativa: 'Novo texto' };
  await assert.rejects(
    env.ablSetup.save(operador, 'modelos', { nome: 'Outro comunicado', texto: 'Cliente: {{cliente}}', ordem: 2, ...vig }, {}, 'c'),
    (error) => error.code === 'one-active-model' && /Comunicado padrão/.test(error.message),
  );
  await env.passThrough(() =>
    env.ablSetup.save(
      operador,
      'modelos',
      { nome: 'Outro comunicado', texto: 'Cliente: {{cliente}}', ordem: 2, ativo: false, ...vig },
      {},
      'c',
    ),
  );
});

test('Revisão da E6 (B6): alteração do ABL pendente é ERRO no painel e impede pedir o fechamento; decidida, fecha', async () => {
  const env = await createE1World();
  const operador = env.as('operador');
  const { lancamento } = await loadAblFixture(env);
  const created = await env.abl.create(operador, await lancamento(), 'c');
  const input = await lancamento();
  const id = await env.submit(() => env.abl.update(operador, created.id, { ...input, descricao: 'Revisto', justificativa: 'x' }, 1, 'c'));
  const signals = await env.abl.conferenceSignals('2026-09');
  assert.ok(signals.some((s) => s.codigo === 'alteracao-pendente' && s.nivel === 'ERRO'));
  await env.competences.sendToReview(operador, '2026-09', 'ABL', 'c');
  await assert.rejects(
    env.competences.requestClose(operador, '2026-09', 'ABL', 'c'),
    (error) => error.code === 'conference-errors' && error.message.endsWith('antes de fechar.') && !error.message.includes('..'),
  );
  await env.approve(id);
  await env.passThrough(() => env.competences.requestClose(operador, '2026-09', 'ABL', 'c'));
});
