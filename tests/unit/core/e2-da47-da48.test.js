// E2, início (docs/planos/e2-energia-g3.md, seções 1 e 2): DA-47 (o cadastro do cliente não reescreve mês fechado) e
// DA-48 (cancelar vigência de parâmetro). Clientes FICTÍCIOS (CLI-xx); valores inventados para o teste.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createE1World } from '../../helpers/e1-world.js';
import { closedMonthViolation } from '../../../src/server/core/registry/closed-months.js';
import { StateConflictError } from '../../../src/server/core/shared/errors.js';

const code = (expected) => (error) => error.code === expected;

/** Fecha um rateio do mês pela fila (abre o mês se preciso). */
async function close(env, month, rateio) {
  const operador = env.as('operador');
  if (!(await env.competenceStore.getByMonth(month))) await env.competences.open(operador, month, 'c');
  await env.competences.sendToReview(operador, month, rateio, 'c');
  await env.passThrough(() => env.competences.requestClose(operador, month, rateio, 'c'));
}

/** Cliente CLI-01 em G3 desde 01/2026, imposto 14,25% desde 01/2026 e UC do G3 desde 01/2026. */
async function seedClient(env) {
  const { groupId } = await env.seedClients(0);
  const operador = env.as('operador');
  const input = {
    nome: 'CLI-01',
    grupos: [{ grupo: groupId, inicio: '2026-01' }],
    fiscal: [{ emiteNf: true, pctImposto: '14,25', inicio: '2026-01' }],
    codigos: [{ rateio: 'G3', tipo: 'UC', codigo: 'UC-1', inicio: '2026-01' }],
  };
  await env.passThrough(() => env.registry.createClient(operador, input, 'c'));
  const client = await env.registryStore.findClientByShortName('CLI-01');
  // Lê a versão na hora: depois de uma alteração aprovada, a próxima parte da versão nova.
  const update = async (changes) => {
    const { version } = await env.registryStore.getClient(client.id);
    return env.registry.updateClient(operador, client.id, { ...input, ...changes }, version, 'c');
  };
  return { input, client, update, groupId };
}

test('DA47-TC-001 função pura: só conta o valor vigente em cada mês fechado; código só no rateio dele', () => {
  const before = { grupos: [{ grupoId: 'g3', inicio: '2026-01', fim: null }], fiscal: [], codigos: [] };
  const closed = [{ mes: '2026-09', rateio: 'G3' }];
  assert.equal(closedMonthViolation(before, before, closed), null);
  // encerrar com fim num mês aberto: em 09 continua igual
  assert.equal(closedMonthViolation(before, { ...before, grupos: [{ grupoId: 'g3', inicio: '2026-01', fim: '2026-10' }] }, closed), null);
  // encerrar antes do mês fechado: muda 09
  assert.deepEqual(closedMonthViolation(before, { ...before, grupos: [{ grupoId: 'g3', inicio: '2026-01', fim: '2026-08' }] }, closed), {
    field: 'grupos',
    label: 'O grupo do cliente',
    mes: '2026-09',
    rateio: 'G3',
  });
  // código do G1+G2 não depende do G3 fechado
  const withCode = { ...before, codigos: [{ rateio: 'G1G2', tipo: 'UC', codigo: 'X', inicio: '2026-01', fim: null }] };
  assert.equal(closedMonthViolation(before, withCode, closed), null);
  assert.equal(closedMonthViolation(before, withCode, [{ mes: '2026-09', rateio: 'G1G2' }])?.field, 'codigos');
});

test('DA47-TC-002 alterar o imposto numa vigência que cobre set/2026 FECHADO → 409 com a orientação; linha nova a partir do mês aberto → aceita', async () => {
  const env = await createE1World();
  const { update } = await seedClient(env);
  await close(env, '2026-09', 'ABL');

  await assert.rejects(
    update({ fiscal: [{ emiteNf: true, pctImposto: '16', inicio: '2026-01' }] }),
    (error) =>
      error instanceof StateConflictError &&
      error.code === 'closed-month' &&
      error.message.includes('09/2026') &&
      error.message.includes('10/2026') &&
      /reabra o mês/.test(error.message),
  );
  await env.passThrough(() =>
    update({
      fiscal: [
        { emiteNf: true, pctImposto: '14,25', inicio: '2026-01', fim: '2026-09' },
        { emiteNf: true, pctImposto: '16', inicio: '2026-10' },
      ],
    }),
  );
  const saved = await env.registryStore.findClientByShortName('CLI-01');
  assert.deepEqual(saved.fiscal.map((f) => [f.inicio, f.fim, f.pctImposto]).sort(), [
    ['2026-01', '2026-09', '14.25'],
    ['2026-10', null, '16'],
  ]);
});

test('DA47-TC-003 mês reaberto pelo fluxo justificado → a mesma mudança passa; código CV/UC só olha o rateio dele', async () => {
  const env = await createE1World();
  const { update } = await seedClient(env);
  await close(env, '2026-09', 'G1G2');
  // G3 aberto: trocar o código do G3 desde 01/2026 passa (o fechado é o G1+G2)
  await env.passThrough(() => update({ codigos: [{ rateio: 'G3', tipo: 'UC', codigo: 'UC-2', inicio: '2026-01' }] }));
  // imposto conta em todos os rateios: recusado enquanto o G1+G2 de set está fechado
  const change = {
    codigos: [{ rateio: 'G3', tipo: 'UC', codigo: 'UC-2', inicio: '2026-01' }],
    fiscal: [{ emiteNf: false, pctImposto: '0', inicio: '2026-01' }],
  };
  await assert.rejects(update(change), code('closed-month'));
  await env.passThrough(() => env.competences.requestReopen(env.as('operador'), '2026-09', 'G1G2', 'Nota fiscal corrigida', 'c'));
  await env.passThrough(() => update(change));
});

test('DA47-TC-004 pedido aceito e, antes da aprovação, o mês fecha → a aprovação é recusada (409)', async () => {
  const env = await createE1World();
  const { update } = await seedClient(env);
  const requestId = await env.submit(() => update({ fiscal: [{ emiteNf: true, pctImposto: '16', inicio: '2026-01' }] }));
  await close(env, '2026-09', 'LIXO');
  await assert.rejects(env.approve(requestId), code('closed-month'));
  assert.equal((await env.registryStore.findClientByShortName('CLI-01')).fiscal[0].pctImposto, '14.25');
});

test('DA47-TC-005 cliente novo não pode nascer valendo num mês fechado (recusa e orienta o mês seguinte)', async () => {
  const env = await createE1World();
  const { groupId } = await env.seedClients(0);
  await close(env, '2026-09', 'G3');
  const create = (inicio) => env.registry.createClient(env.as('operador'), { nome: 'CLI-02', grupos: [{ grupo: groupId, inicio }] }, 'c');
  await assert.rejects(create('2026-01'), (error) => error.code === 'closed-month' && error.message.includes('10/2026'));
  await env.passThrough(() => create('2026-10'));
});
