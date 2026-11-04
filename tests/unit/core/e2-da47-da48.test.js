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
  const env = await createE1World({ travaDoFechamento: false });
  const { update } = await seedClient(env);
  await close(env, '2026-09', 'ABL');

  await assert.rejects(
    update({ fiscal: [{ emiteNf: true, pctImposto: '16', inicio: '2026-01' }] }),
    (error) =>
      error instanceof StateConflictError &&
      error.code === 'closed-month' &&
      error.message.includes('09/2026') &&
      error.message.includes('10/2026') &&
      /ajuste no mês seguinte.*DA-69/.test(error.message),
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

test('DA47-TC-003 o fechado não reabre (DA-69): a mudança vale só a partir do mês aberto; código CV/UC só olha o rateio dele', async () => {
  const env = await createE1World({ travaDoFechamento: false });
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
  await env.passThrough(() =>
    update({
      ...change,
      fiscal: [
        { emiteNf: true, pctImposto: '14,25', inicio: '2026-01', fim: '2026-09' },
        { emiteNf: false, pctImposto: '0', inicio: '2026-10' },
      ],
    }),
  );
});

test('DA47-TC-004 pedido aceito e, antes da aprovação, o mês fecha → a aprovação é recusada (409)', async () => {
  const env = await createE1World({ travaDoFechamento: false });
  const { update } = await seedClient(env);
  const requestId = await env.submit(() => update({ fiscal: [{ emiteNf: true, pctImposto: '16', inicio: '2026-01' }] }));
  await close(env, '2026-09', 'LIXO');
  await assert.rejects(env.approve(requestId), code('closed-month'));
  assert.equal((await env.registryStore.findClientByShortName('CLI-01')).fiscal[0].pctImposto, '14.25');
});

test('DA47-TC-005 cliente novo não pode nascer valendo num mês fechado (recusa e orienta o mês seguinte)', async () => {
  const env = await createE1World({ travaDoFechamento: false });
  const { groupId } = await env.seedClients(0);
  await close(env, '2026-09', 'G3');
  const create = (inicio) => env.registry.createClient(env.as('operador'), { nome: 'CLI-02', grupos: [{ grupo: groupId, inicio }] }, 'c');
  await assert.rejects(create('2026-01'), (error) => error.code === 'closed-month' && error.message.includes('10/2026'));
  await env.passThrough(() => create('2026-10'));
});

// ------------------------------------------------------------------------------------------------------------------ DA-48
/** lixo.adm_pct: 10% desde 01/2026 e 12,5% desde 01/2027 (a futura, lançada por engano). */
async function seedValues(env) {
  const operador = env.as('operador');
  const propose = (valor, inicio) =>
    env.passThrough(() => env.parameters.proposeValue(operador, { chave: 'lixo.adm_pct', valor, inicio, justificativa: 'Fictício' }, 'c'));
  await propose('10', '2026-01');
  await propose('12,5', '2027-01');
  const { vigencias } = await env.parameters.get(operador, 'lixo.adm_pct');
  return { future: vigencias.find((v) => v.inicio === '2027-01'), first: vigencias.find((v) => v.inicio === '2026-01') };
}

const cancel = (env, id, justificativa = 'Início lançado em 2027 por engano', key = 'lixo.adm_pct') =>
  env.parameters.cancelVigencia(env.as('operador'), { chave: key, id, justificativa }, 'c');

test('DA48-TC-001 cancelar a vigência futura pela fila: nada é apagado, a anterior volta a valer e a correção pode começar antes', async () => {
  const env = await createE1World();
  const { future } = await seedValues(env);
  assert.equal(future.podeCancelar, true);
  await assert.rejects(cancel(env, future.id, '  '), code('justification-required'));
  const requestId = await env.submit(() => cancel(env, future.id));
  await assert.rejects(env.approve(requestId, 'operador')); // quem pede não aprova
  assert.equal(await env.parameters.valueAt('lixo.adm_pct', '2027-03'), '12.5', 'nada muda antes de aprovar');
  await env.approve(requestId);

  assert.equal(await env.parameters.valueAt('lixo.adm_pct', '2027-03'), '10');
  const { vigencias } = await env.parameters.get(env.as('diretoria'), 'lixo.adm_pct');
  assert.deepEqual(
    vigencias.map((v) => [v.inicio, v.fim, v.situacao ?? 'VIGENTE', v.motivoCancelamento ?? null]),
    [
      ['2027-01', null, 'CANCELADA', 'Início lançado em 2027 por engano'],
      ['2026-01', null, 'VIGENTE', null],
    ],
  );
  // A correção do achado M3: a vigência certa agora pode começar em 11/2026.
  await env.passThrough(() =>
    env.parameters.proposeValue(env.as('operador'), { chave: 'lixo.adm_pct', valor: '12,5', inicio: '2026-11', justificativa: 'x' }, 'c'),
  );
  assert.equal(await env.parameters.valueAt('lixo.adm_pct', '2026-10'), '10');
  assert.equal(await env.parameters.valueAt('lixo.adm_pct', '2026-11'), '12.5');
  await assert.rejects(cancel(env, future.id), code('already-canceled'));
  const entries = (await env.world.auditStore.listPage({ entityType: 'parameter', entityId: 'lixo.adm_pct', offset: 0, limit: 50 }))
    .entries;
  assert.ok(
    entries.some((entry) => entry.after?.['Situação'] === 'Cancelada'),
    'o cancelamento fica na trilha',
  );
});

test('DA48-TC-002 vigência usada em mês FECHADO é imutável (409); fechar o mês depois do pedido derruba a aprovação', async () => {
  const env = await createE1World({ travaDoFechamento: false });
  const { first, future } = await seedValues(env);
  await close(env, '2026-09', 'LIXO');
  const { vigencias } = await env.parameters.get(env.as('operador'), 'lixo.adm_pct');
  assert.equal(vigencias.find((v) => v.id === first.id).podeCancelar, false);
  await assert.rejects(cancel(env, first.id), (error) => error.code === 'used-in-closed-month' && error.message.includes('09/2026'));

  // A futura ainda pode; mas se um mês do período dela fechar antes da aprovação, a aprovação é recusada.
  const requestId = await env.submit(() => cancel(env, future.id));
  for (const month of ['2026-10', '2026-11', '2026-12', '2027-01']) await close(env, month, 'LIXO');
  await assert.rejects(env.approve(requestId), code('used-in-closed-month'));
  assert.equal(await env.parameters.valueAt('lixo.adm_pct', '2027-01'), '12.5');
});

test('DA48-TC-003 tabela de divisão: cancelar a futura devolve a anterior no período; rateio de outro tipo fechado não impede', async () => {
  const env = await createE1World({ travaDoFechamento: false });
  const { ids } = await env.seedClients(2);
  const operador = env.as('operador');
  const table = (a, b, inicio) =>
    env.passThrough(() =>
      env.parameters.proposeDistribution(
        operador,
        {
          chave: 'g3.vestiario',
          itens: [
            { cliente: ids[0], percentual: a },
            { cliente: ids[1], percentual: b },
          ],
          inicio,
          justificativa: 'x',
        },
        'c',
      ),
    );
  await table('50', '50', '2026-01');
  await table('60', '40', '2026-12');
  await close(env, '2026-09', 'LIXO'); // fechado num rateio que não é o da tabela (G3)
  const future = (await env.parameters.get(operador, 'g3.vestiario')).vigencias.find((v) => v.inicio === '2026-12');
  await env.passThrough(() => cancel(env, future.id, 'Divisão errada', 'g3.vestiario'));
  const items = await env.parameters.distributionAt('g3.vestiario', '2027-02');
  assert.deepEqual(
    items.map((item) => item.percentual),
    ['50', '50'],
  );
});
