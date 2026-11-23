// E9.5: parâmetros em lote — várias vigências de valores num pedido só, com o "de → para" de cada mudança. Cada item passa
// pelas mesmas conferências da tela de um parâmetro; aprovado, cada um é aplicado pelo caso de uso, com a trilha ligada ao
// pedido. Dados FICTÍCIOS.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createE1World } from '../../helpers/e1-world.js';
import { AccessDeniedError, PendingChangeExistsError } from '../../../src/server/core/shared/errors.js';
import { MAX_BATCH } from '../../../src/server/core/parameters/parameters-service.js';

const code = (expected) => (error) => error.code === expected;
const JUST = 'Reajuste fictício em lote';

async function seed(env) {
  const operador = env.as('operador');
  for (const [chave, valor] of [
    ['lixo.adm_pct', '10'],
    ['gerador.litros_hora', '90'],
  ]) {
    await env.passThrough(() => env.parameters.proposeValue(operador, { chave, valor, inicio: '2026-01', justificativa: 'Inicial' }, 'c'));
  }
}

test('LOTE-001 um pedido com o "de → para" de cada mudança; nada muda antes; aprovado, cada vigência fecha a anterior', async () => {
  const env = await createE1World();
  await seed(env);
  const operador = env.as('operador');
  const id = await env.submit(() =>
    env.parameters.proposeBatch(
      operador,
      {
        inicio: '2026-07',
        justificativa: JUST,
        itens: [
          { chave: 'lixo.adm_pct', valor: '12,5' },
          { chave: 'gerador.litros_hora', valor: '93,2' },
          { chave: 'lixo.caminhao', valor: '5.250,00' }, // sem vigência antes: só "para"
        ],
      },
      'c',
    ),
  );
  const request = await env.approvalStore.get(id);
  assert.equal(request.label, 'Parâmetros em lote: 3 alterações');
  assert.deepEqual(
    request.payload.steps.map((s) => s.kind),
    ['parametros'],
  );
  assert.deepEqual(Object.keys(request.payload.before).length, 2);
  assert.match(request.payload.before['Taxa de administração do lixo'] ?? Object.values(request.payload.before)[0], /10%.*01\/2026/);
  assert.equal(request.payload.after.Justificativa, JUST);
  assert.equal(Object.keys(request.payload.after).length, 4);
  assert.equal(await env.parameters.valueAt('lixo.adm_pct', '2026-07'), '10', 'nada muda antes da aprovação');

  await assert.rejects(env.approve(id, 'operador'), AccessDeniedError, 'quem pediu não aprova');
  await env.approve(id);
  assert.equal((await env.approvalStore.get(id)).status, 'approved');
  assert.equal(await env.parameters.valueAt('lixo.adm_pct', '2026-06'), '10');
  assert.equal(await env.parameters.valueAt('lixo.adm_pct', '2026-07'), '12.5');
  assert.equal(await env.parameters.valueAt('gerador.litros_hora', '2026-07'), '93.2');
  assert.equal(await env.parameters.valueAt('lixo.caminhao', '2026-07'), '5250');

  // A trilha de cada parâmetro com a referência ao pedido.
  const trail = (await env.world.audit.list({})).filter((e) => e.entityType === 'parameter' && e.entityId !== 'lote');
  const applied = trail.filter((e) => String(e.context?.approvalRef ?? '').includes(id));
  assert.equal(applied.length, 3, 'as três vigências na trilha, cada uma ligada ao pedido');
  assert.ok(applied.every((e) => e.context.approvedBy === 'aprovador.ficticio'));
});

test('LOTE-002 as conferências de um parâmetro valem em cada item (com o nome do parâmetro e a posição); nenhum pedido sai', async () => {
  const env = await createE1World();
  await seed(env);
  const operador = env.as('operador');
  const batch = (itens, extra = {}) =>
    env.parameters.proposeBatch(operador, { inicio: '2026-07', justificativa: JUST, itens, ...extra }, 'c');
  await assert.rejects(batch([]), code('empty-batch'));
  await assert.rejects(batch([{ chave: 'lixo.adm_pct', valor: '1' }], { justificativa: '' }), code('justification-required'));
  await assert.rejects(
    batch([{ chave: 'nao.existe', valor: '1' }]),
    (e) => e.code === 'unknown-parameter' && e.details.field === 'itens.0',
  );
  await assert.rejects(
    batch([
      { chave: 'gerador.litros_hora', valor: '93' },
      { chave: 'lixo.adm_pct', valor: '100' },
    ]),
    (e) => e.details.field === 'itens.1' && /^Taxa|^.*lixo.*:/i.test(e.message) && e.message.includes(':'),
  );
  await assert.rejects(batch([{ chave: 'lixo.adm_pct', valor: '1.234' }]), code('invalid-value'));
  await assert.rejects(
    batch([
      { chave: 'lixo.adm_pct', valor: '11' },
      { chave: 'lixo.adm_pct', valor: '12' },
    ]),
    (e) => e.code === 'duplicate' && e.details.field === 'itens.1',
  );
  await assert.rejects(batch([{ chave: 'lixo.adm_pct', valor: '11' }], { inicio: '2025-12' }), code('start-before-latest'));
  await assert.rejects(batch(Array.from({ length: MAX_BATCH + 1 }, () => ({ chave: 'lixo.adm_pct', valor: '1' }))), code('too-many'));
  await assert.rejects(
    env.parameters.proposeBatch(
      env.as('financeiro'),
      { inicio: '2026-07', justificativa: JUST, itens: [{ chave: 'lixo.adm_pct', valor: '11' }] },
      'c',
    ),
    AccessDeniedError,
  );
  assert.equal((await env.approvalStore.list({ status: 'pending' })).length, 0);
});

test('LOTE-003 um lote pendente por vez; e se um item deixar de caber até a aprovação, nada é aplicado', async () => {
  const env = await createE1World();
  await seed(env);
  const operador = env.as('operador');
  const id = await env.submit(() =>
    env.parameters.proposeBatch(
      operador,
      {
        inicio: '2026-07',
        justificativa: JUST,
        itens: [
          { chave: 'lixo.adm_pct', valor: '12' },
          { chave: 'gerador.litros_hora', valor: '95' },
        ],
      },
      'c',
    ),
  );
  await assert.rejects(
    env.parameters.proposeBatch(operador, { inicio: '2026-08', justificativa: JUST, itens: [{ chave: 'lixo.caminhao', valor: '1' }] }, 'c'),
    PendingChangeExistsError,
  );
  // Outra vigência do litros/hora aprovada antes, em 2026-09: o item do lote (2026-07) passa a começar antes da última.
  await env.passThrough(() =>
    env.parameters.proposeValue(operador, { chave: 'gerador.litros_hora', valor: '96', inicio: '2026-09', justificativa: 'Outro' }, 'c'),
  );
  await assert.rejects(env.approve(id), code('start-before-latest'));
  assert.equal((await env.approvalStore.get(id)).status, 'pending');
  assert.equal(await env.parameters.valueAt('lixo.adm_pct', '2026-07'), '10', 'o primeiro item também não foi aplicado');
});
