// E2 — cadastros do G3 (docs/planos/e2-energia-g3.md, seção 3): linhas do espelho ENEL, categorias de custo e relógios, pela
// fila de cadastro. O cálculo lê o PAPEL, então os papéis são únicos entre os ativos e respeitam o "entra em A" do SIGA.
// DA-49: cada item tem vigências, com a regra dos parâmetros. Clientes FICTÍCIOS (CLI-xx).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createE1World } from '../../helpers/e1-world.js';
import { AccessDeniedError, StateConflictError } from '../../../src/server/core/shared/errors.js';

const code = (expected) => (error) => error.code === expected;
/** Vigência padrão dos casos que não tratam dela (DA-49). */
const VIG = { inicio: '2026-08', justificativa: 'Cadastro inicial' };

test('G3SETUP-TC-001 linha do espelho pela fila: OPERADOR pede, não aprova; APROVADOR aprova; FINANCEIRO só consulta', async () => {
  const env = await createE1World();
  const save = (who, input, options) => env.g3Setup.save(env.as(who), 'linhas', { ...VIG, ...input }, options, 'c');
  const line = { nome: 'Consumo ponta TUSD', unidade: 'kWh', papel: 'KWH_PONTA', ordem: 5 };
  await assert.rejects(save('financeiro', line), AccessDeniedError);
  const requestId = await env.submit(() => save('operador', line));
  await assert.rejects(env.approve(requestId, 'operador'));
  assert.equal((await env.g3SetupStore.listVigencias('linha')).length, 0, 'nada grava antes de aprovar');
  await env.approve(requestId);
  const { linhas, canEdit } = await env.g3Setup.list(env.as('financeiro'), '2026-08');
  assert.deepEqual(
    linhas.map((l) => [l.nome, l.unidade, l.papel, l.ordem, l.ativo, l.inicio]),
    [['Consumo ponta TUSD', 'kWh', 'KWH_PONTA', 5, true, '2026-08']],
  );
  assert.equal(canEdit, false);
  const [saved] = linhas;
  assert.deepEqual(await save('operador', line, { id: saved.id, version: saved.ultimaVigenciaId }), { unchanged: true });
});

test('G3SETUP-TC-002 papel único entre os ativos; linha de kWh da tarifa precisa ser kWh; nome repetido (sem caixa) recusado', async () => {
  const env = await createE1World();
  const save = (input) => env.g3Setup.save(env.as('operador'), 'linhas', { ...VIG, ...input }, {}, 'c');
  await env.passThrough(() => save({ nome: 'Consumo ponta TUSD', unidade: 'kWh', papel: 'KWH_PONTA', ordem: 5 }));
  await assert.rejects(save({ nome: 'Outra ponta', unidade: 'kWh', papel: 'KWH_PONTA', ordem: 6 }), code('duplicate-role'));
  await env.passThrough(() => save({ nome: 'Ponta antiga', unidade: 'kWh', papel: 'KWH_PONTA', ordem: 7, ativo: false })); // inativa: pode
  await assert.rejects(save({ nome: 'Consumo fora ponta', unidade: 'kW', papel: 'KWH_FORA_PONTA', ordem: 6 }), code('invalid-unit'));
  await assert.rejects(save({ nome: 'consumo PONTA tusd', unidade: '', ordem: 8 }), code('duplicate-name'));
  await assert.rejects(save({ nome: 'COSIP', unidade: '', ordem: 0 }), code('invalid-order'));
  await env.passThrough(() => save({ nome: 'COSIP', unidade: '', ordem: 12 }));
});

test('G3SETUP-TC-003 categorias: Mercado Livre e Manutenção 85% entram em A, VUC não; a designada não é categoria (DA-06)', async () => {
  const env = await createE1World();
  const save = (input) => env.g3Setup.save(env.as('operador'), 'categorias', { ...VIG, ...input }, {}, 'c');
  await assert.rejects(save({ nome: 'Mercado Livre', entraEmA: false, papel: 'MERCADO_LIVRE', ordem: 2 }), code('role-outside-a'));
  await assert.rejects(save({ nome: 'Tomada Carro Elétrico (VUC)', entraEmA: true, papel: 'VUC', ordem: 7 }), code('role-outside-a'));
  for (const input of [
    { nome: 'ENEL (Conta Eletropaulo)', entraEmA: true, ordem: 1 },
    { nome: 'Mercado Livre', entraEmA: true, papel: 'MERCADO_LIVRE', ordem: 2 },
    { nome: 'Manutenção Preventiva Subestação (85% G3)', entraEmA: true, papel: 'MANUTENCAO_85_G3', ordem: 5 },
    { nome: 'Tomada Carro Elétrico (VUC)', entraEmA: false, papel: 'VUC', ordem: 7 },
  ]) {
    await env.passThrough(() => save(input));
  }

  await assert.rejects(save({ nome: 'Outra manutenção 85%', entraEmA: true, papel: 'MANUTENCAO_85_G3', ordem: 8 }), code('duplicate-role'));
  await assert.rejects(
    save({ nome: 'Manutenção designada', entraEmA: false, papel: 'MANUTENCAO_DESIGNADA', ordem: 6 }),
    code('invalid-role'),
  );
  const { categorias } = await env.g3Setup.list(env.as('diretoria'), '2026-08');
  assert.deepEqual(
    categorias.map((c) => [c.nome, c.entraEmA, c.papel ?? null, c.rateio]),
    [
      ['ENEL (Conta Eletropaulo)', true, null, 'G3'],
      ['Mercado Livre', true, 'MERCADO_LIVRE', 'G3'],
      ['Manutenção Preventiva Subestação (85% G3)', true, 'MANUTENCAO_85_G3', 'G3'],
      ['Tomada Carro Elétrico (VUC)', false, 'VUC', 'G3'],
    ],
  );
});

test('G3SETUP-TC-004 relógios: unidade e destino (cliente, tabela de divisão do G3 ou não cobrado), sempre por id (DA-07)', async () => {
  const env = await createE1World();
  const { ids } = await env.seedClients(1);
  const save = (input) => env.g3Setup.save(env.as('operador'), 'relogios', { ...VIG, ...input }, {}, 'c');
  await assert.rejects(
    save({ nome: 'Relógio 3', unidade: 'KWH', destino: 'CLIENTE', cliente: 'nao-existe', ordem: 2 }),
    code('invalid-client'),
  );
  await assert.rejects(
    save({ nome: 'Relógio 6', unidade: 'LEITURA_X_FATOR', destino: 'DISTRIBUICAO', distribuicao: 'lixo.clientes', ordem: 3 }),
    code('invalid-distribution'),
  );
  await assert.rejects(save({ nome: 'Relógio 1', unidade: 'METRO', destino: 'NAO_COBRADO', ordem: 1 }), code('invalid-unit'));
  await env.passThrough(() => save({ nome: 'Relógio 3', unidade: 'KWH', destino: 'CLIENTE', cliente: ids[0], ordem: 2 }));
  await env.passThrough(() =>
    save({ nome: 'Relógio 6', unidade: 'LEITURA_X_FATOR', destino: 'DISTRIBUICAO', distribuicao: 'g3.vestiario', ordem: 3 }),
  );
  await env.passThrough(() => save({ nome: 'Relógio 1', unidade: 'LEITURA_X_FATOR', destino: 'NAO_COBRADO', ordem: 1 }));
  const { relogios } = await env.g3Setup.list(env.as('operador'), '2026-08');
  assert.deepEqual(
    relogios.map((r) => [r.nome, r.unidade, r.destino, r.clienteId, r.distribuicao]),
    [
      ['Relógio 1', 'LEITURA_X_FATOR', 'NAO_COBRADO', null, null],
      ['Relógio 3', 'KWH', 'CLIENTE', ids[0], null],
      ['Relógio 6', 'LEITURA_X_FATOR', 'DISTRIBUICAO', null, 'g3.vestiario'],
    ],
  );
  assert.equal((await env.g3Setup.setupAt('2026-08')).relogios.length, 3);
  assert.equal((await env.g3Setup.setupAt('2026-07')).relogios.length, 0, 'antes da vigência, nada');
});

// ------------------------------------------------------------------------------------------------ DA-49 (vigência)

/** Linha "Consumo ponta" desde 08/2026 (aprovada) e o item como a tela vê. */
async function seedLine(env) {
  const line = { nome: 'Consumo ponta', unidade: 'kWh', papel: 'KWH_PONTA', ordem: 5, ...VIG };
  await env.passThrough(() => env.g3Setup.save(env.as('operador'), 'linhas', line, {}, 'c'));
  const { linhas } = await env.g3Setup.list(env.as('operador'), line.inicio);
  return { line, item: linhas[0] };
}

/** Altera o item a partir de `input.inicio` (vigência nova). */
const edit = (env, { line, item }, input, version = item.ultimaVigenciaId) =>
  env.g3Setup.save(env.as('operador'), 'linhas', { ...line, ...input }, { id: item.id, version }, 'c');

test('DA49-TC-001 alteração é vigência nova: a anterior fecha no mês de antes; o cálculo lê o cadastro do mês', async () => {
  const env = await createE1World();
  const seeded = await seedLine(env);
  await assert.rejects(edit(env, seeded, { ordem: 1, inicio: '2026-10', justificativa: ' ' }), code('justification-required'));
  await assert.rejects(edit(env, seeded, { ordem: 1, inicio: '2026-08' }), code('start-before-latest'));
  await assert.rejects(edit(env, seeded, { ordem: 1, inicio: '2026-10' }, 'outra-versao'), code('concurrency-conflict'));
  await env.passThrough(() => edit(env, seeded, { ordem: 1, inicio: '2026-10', justificativa: 'Reordenar' }));
  const rows = (await env.g3SetupStore.listVigencias('linha')).sort((a, b) => a.inicio.localeCompare(b.inicio));
  assert.deepEqual(
    rows.map((r) => [r.itemId, r.inicio, r.fim, r.ordem, r.situacao]),
    [
      [seeded.item.id, '2026-08', '2026-09', 5, 'VIGENTE'],
      [seeded.item.id, '2026-10', null, 1, 'VIGENTE'],
    ],
  );
  assert.equal((await env.g3Setup.setupAt('2026-09')).linhas[0].ordem, 5, 'setembro usa o que valia em setembro');
  assert.equal((await env.g3Setup.setupAt('2026-10')).linhas[0].ordem, 1);
  const { linhas } = await env.g3Setup.list(env.as('diretoria'), '2026-09');
  assert.deepEqual([linhas[0].ordem, linhas[0].vigencias.length], [5, 2]);
});

test('DA49-TC-002 início que cubra mês FECHADO do G3 → 409; outro rateio fechado não impede; fechar antes de aprovar derruba', async () => {
  const env = await createE1World({ travaDoFechamento: false });
  const seeded = await seedLine(env);
  await env.closeMonth('2026-09', 'G1G2');
  const pending = await env.submit(() => edit(env, seeded, { ordem: 2, inicio: '2026-09' })); // G1+G2 fechado não trava o G3
  await env.closeMonth('2026-09', 'G3');
  await assert.rejects(env.approve(pending), (error) => error instanceof StateConflictError && error.code === 'closed-month');
  const { version } = await env.approvalStore.get(pending);
  await env.approvals.reject(env.as('aprovador'), pending, { version, reason: 'Mês fechado', correlationId: 'c' });
  await assert.rejects(
    edit(env, seeded, { ordem: 2, inicio: '2026-09' }),
    (error) => error instanceof StateConflictError && error.message.includes('09/2026 do G3 já está fechada'),
  );
  await assert.rejects(
    env.g3Setup.save(env.as('operador'), 'linhas', { ...VIG, nome: 'Nova linha', unidade: '', ordem: 9 }, {}, 'c'),
    code('closed-month'),
    'item novo também não pode nascer cobrindo um mês fechado',
  );
  const { proximoInicio } = await env.g3Setup.list(env.as('operador'));
  assert.equal(proximoInicio, '2026-10', 'sugere o mês seguinte ao último fechado do G3');
  await env.passThrough(() => edit(env, seeded, { ordem: 2, inicio: '2026-10' }));
  assert.equal((await env.g3Setup.setupAt('2026-09')).linhas[0].ordem, 5, 'o mês fechado continua com o que valeu');
});

test('DA49-TC-003 cancelar vigência não usada em mês fechado (pela fila, com justificativa); a usada é imutável', async () => {
  const env = await createE1World({ travaDoFechamento: false });
  const seeded = await seedLine(env);
  await env.passThrough(() => edit(env, seeded, { ordem: 2, inicio: '2027-01', justificativa: 'Errado' }));
  const rows = await env.g3SetupStore.listVigencias('linha');
  const [first, future] = [rows.find((r) => r.inicio === '2026-08'), rows.find((r) => r.inicio === '2027-01')];
  const cancel = (id, justificativa = 'Início lançado errado') =>
    env.g3Setup.cancelVigencia(env.as('operador'), 'linhas', { id, justificativa }, 'c');
  await assert.rejects(cancel(future.id, ''), code('justification-required'));
  const requestId = await env.submit(() => cancel(future.id));
  await assert.rejects(env.approve(requestId, 'operador'), 'quem pede não aprova');
  await env.approve(requestId);
  const after = (await env.g3SetupStore.listVigencias('linha')).sort((a, b) => a.inicio.localeCompare(b.inicio));
  assert.deepEqual(
    after.map((r) => [r.inicio, r.fim, r.situacao, r.motivoCancelamento]),
    [
      ['2026-08', null, 'VIGENTE', null],
      ['2027-01', null, 'CANCELADA', 'Início lançado errado'],
    ],
    'nada é apagado e a anterior volta a valer',
  );
  assert.equal((await env.g3Setup.setupAt('2027-02')).linhas[0].ordem, 5);
  await assert.rejects(cancel(future.id), code('already-canceled'));
  await env.closeMonth('2026-09', 'G3');
  await assert.rejects(cancel(first.id), code('used-in-closed-month'));
  const { linhas } = await env.g3Setup.list(env.as('operador'));
  assert.deepEqual(
    linhas[0].vigencias.map((v) => [v.inicio, v.situacao, v.podeCancelar]),
    [
      ['2027-01', 'CANCELADA', false],
      ['2026-08', 'VIGENTE', false],
    ],
  );
});

test('DA49-TC-004 papel único mês a mês: passar o papel de um item a outro a partir de um mês', async () => {
  const env = await createE1World();
  const seeded = await seedLine(env);
  const create = (inicio) =>
    env.g3Setup.save(
      env.as('operador'),
      'linhas',
      { ...VIG, nome: 'Ponta nova', unidade: 'kWh', papel: 'KWH_PONTA', ordem: 6, inicio },
      {},
      'c',
    );
  await assert.rejects(create('2026-11'), code('duplicate-role'));
  await env.passThrough(() => edit(env, seeded, { ativo: false, inicio: '2026-11', justificativa: 'Troca de linha' }));
  await assert.rejects(create('2026-10'), code('duplicate-role'), 'em outubro a antiga ainda tem o papel');
  await env.passThrough(() => create('2026-11'));
  assert.deepEqual(
    (await env.g3Setup.setupAt('2026-10')).linhas.map((l) => l.nome),
    ['Consumo ponta'],
  );
  assert.deepEqual(
    (await env.g3Setup.setupAt('2026-11')).linhas.map((l) => l.nome),
    ['Ponta nova'],
  );
});
