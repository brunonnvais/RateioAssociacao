// E2 — cadastros do G3 (docs/planos/e2-energia-g3.md, seção 3): linhas do espelho ENEL, categorias de custo e relógios, pela
// fila de cadastro. O cálculo lê o PAPEL, então os papéis são únicos entre os ativos e respeitam o "entra em A" do SIGA.
// Clientes FICTÍCIOS (CLI-xx).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createE1World } from '../../helpers/e1-world.js';
import { AccessDeniedError } from '../../../src/server/core/shared/errors.js';

const code = (expected) => (error) => error.code === expected;

test('G3SETUP-TC-001 linha do espelho pela fila: OPERADOR pede, não aprova; APROVADOR aprova; FINANCEIRO só consulta', async () => {
  const env = await createE1World();
  const save = (who, input, options) => env.g3Setup.save(env.as(who), 'linhas', input, options, 'c');
  const line = { nome: 'Consumo ponta TUSD', unidade: 'kWh', papel: 'KWH_PONTA', ordem: 5 };
  await assert.rejects(save('financeiro', line), AccessDeniedError);
  const requestId = await env.submit(() => save('operador', line));
  await assert.rejects(env.approve(requestId, 'operador'));
  assert.equal((await env.g3SetupStore.list('linha')).length, 0, 'nada grava antes de aprovar');
  await env.approve(requestId);
  const { linhas, canEdit } = await env.g3Setup.list(env.as('financeiro'));
  assert.deepEqual(
    linhas.map((l) => [l.nome, l.unidade, l.papel, l.ordem, l.ativo]),
    [['Consumo ponta TUSD', 'kWh', 'KWH_PONTA', 5, true]],
  );
  assert.equal(canEdit, false);
  const [saved] = linhas;
  assert.deepEqual(await save('operador', line, { id: saved.id, version: saved.version }), { unchanged: true });
});

test('G3SETUP-TC-002 papel único entre os ativos; linha de kWh da tarifa precisa ser kWh; nome repetido (sem caixa) recusado', async () => {
  const env = await createE1World();
  const save = (input) => env.g3Setup.save(env.as('operador'), 'linhas', input, {}, 'c');
  await env.passThrough(() => save({ nome: 'Consumo ponta TUSD', unidade: 'kWh', papel: 'KWH_PONTA', ordem: 5 }));
  await assert.rejects(save({ nome: 'Outra ponta', unidade: 'kWh', papel: 'KWH_PONTA', ordem: 6 }), code('duplicate-role'));
  await env.passThrough(() => save({ nome: 'Ponta antiga', unidade: 'kWh', papel: 'KWH_PONTA', ordem: 7, ativo: false })); // inativa: pode
  await assert.rejects(save({ nome: 'Consumo fora ponta', unidade: 'kW', papel: 'KWH_FORA_PONTA', ordem: 6 }), code('invalid-unit'));
  await assert.rejects(save({ nome: 'consumo PONTA tusd', unidade: '', ordem: 8 }), code('duplicate-name'));
  await assert.rejects(save({ nome: 'COSIP', unidade: '', ordem: 0 }), code('invalid-order'));
  await env.passThrough(() => save({ nome: 'COSIP', unidade: '', ordem: 12 }));
});

test('G3SETUP-TC-003 categorias: os dois "D" separados (DA-06); Mercado Livre e Manutenção 85% entram em A, VUC e designada não', async () => {
  const env = await createE1World();
  const save = (input) => env.g3Setup.save(env.as('operador'), 'categorias', input, {}, 'c');
  await assert.rejects(save({ nome: 'Mercado Livre', entraEmA: false, papel: 'MERCADO_LIVRE', ordem: 2 }), code('role-outside-a'));
  await assert.rejects(save({ nome: 'Tomada Carro Elétrico (VUC)', entraEmA: true, papel: 'VUC', ordem: 7 }), code('role-outside-a'));
  for (const input of [
    { nome: 'ENEL (Conta Eletropaulo)', entraEmA: true, ordem: 1 },
    { nome: 'Mercado Livre', entraEmA: true, papel: 'MERCADO_LIVRE', ordem: 2 },
    { nome: 'Manutenção Preventiva Subestação (85% G3)', entraEmA: true, papel: 'MANUTENCAO_85_G3', ordem: 5 },
    { nome: 'Manutenção designada', entraEmA: false, papel: 'MANUTENCAO_DESIGNADA', ordem: 6 },
    { nome: 'Tomada Carro Elétrico (VUC)', entraEmA: false, papel: 'VUC', ordem: 7 },
  ]) {
    await env.passThrough(() => save(input));
  }

  await assert.rejects(save({ nome: 'Outra manutenção 85%', entraEmA: true, papel: 'MANUTENCAO_85_G3', ordem: 8 }), code('duplicate-role'));
  const { categorias } = await env.g3Setup.list(env.as('diretoria'));
  assert.deepEqual(
    categorias.map((c) => [c.nome, c.entraEmA, c.papel ?? null, c.rateio]),
    [
      ['ENEL (Conta Eletropaulo)', true, null, 'G3'],
      ['Mercado Livre', true, 'MERCADO_LIVRE', 'G3'],
      ['Manutenção Preventiva Subestação (85% G3)', true, 'MANUTENCAO_85_G3', 'G3'],
      ['Manutenção designada', false, 'MANUTENCAO_DESIGNADA', 'G3'],
      ['Tomada Carro Elétrico (VUC)', false, 'VUC', 'G3'],
    ],
  );
});

test('G3SETUP-TC-004 relógios: unidade e destino (cliente, tabela de divisão do G3 ou não cobrado), sempre por id (DA-07)', async () => {
  const env = await createE1World();
  const { ids } = await env.seedClients(1);
  const save = (input) => env.g3Setup.save(env.as('operador'), 'relogios', input, {}, 'c');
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
  const { relogios } = await env.g3Setup.list(env.as('operador'));
  assert.deepEqual(
    relogios.map((r) => [r.nome, r.unidade, r.destino, r.clienteId, r.distribuicao]),
    [
      ['Relógio 1', 'LEITURA_X_FATOR', 'NAO_COBRADO', null, null],
      ['Relógio 3', 'KWH', 'CLIENTE', ids[0], null],
      ['Relógio 6', 'LEITURA_X_FATOR', 'DISTRIBUICAO', null, 'g3.vestiario'],
    ],
  );
  const { relogios: active } = await env.g3Setup.activeSetup();
  assert.equal(active.length, 3);
});
