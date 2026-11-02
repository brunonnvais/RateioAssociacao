// Fila de aprovação (dupla aprovação, K06) no núcleo, com o portão da FILA. Uma só etapa: "Aprovação de acesso" (permissão
// "Aprovações de acesso × aprovar"). Dados FICTÍCIOS.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createApprovalWorld } from '../../helpers/approval-world.js';
import { USERS } from '../../helpers/access-world.js';
import {
  AccessDeniedError,
  ChangeNotApprovedError,
  ConcurrencyError,
  PendingApprovalError,
  PendingChangeExistsError,
} from '../../../src/server/core/shared/errors.js';
import { STEP_PERMISSIONS } from '../../../src/server/core/approvals/approval-service.js';
import { presentChanges, presentSteps, stepsSummary } from '../../../src/server/core/approvals/approval-presenter.js';

/** Envia e devolve o número do pedido (a alteração NÃO é aplicada: PendingApprovalError). */
async function submit(work) {
  try {
    await work();
  } catch (error) {
    if (error instanceof PendingApprovalError) return error.details.requestId;
    throw error;
  }

  throw new Error('Esperava o envio para aprovação.');
}

/** Decide com a versão atual do pedido (lida do repositório: quem não tem relação com o pedido nem o abre). */
const decide = async (env, key, id, decision, reason) => {
  const { version } = await env.approvalStore.get(id);
  const options = { version, reason, correlationId: `corr-${key}` };
  return decision === 'approve' ? env.approvals.approve(env.as(key), id, options) : env.approvals.reject(env.as(key), id, options);
};

const aprovador = (env) => env.world.profileIds.get('APROVADOR');
/** O admin pede para incluir o operador no perfil APROVADOR. */
const requestMembership = (env, key = 'admin') =>
  submit(() => env.access.setMember(env.as(key), aprovador(env), USERS.operador.id, true, 'corr-pedido'));

test('B1-TC-001 a mudança vira pedido: o dado NÃO muda até aprovar; nada na trilha do perfil; o pedido fica na trilha', async () => {
  const env = await createApprovalWorld();
  const id = await requestMembership(env);
  assert.equal((await env.world.store.getUser(USERS.operador.id)).profileIds.includes(aprovador(env)), false);
  assert.equal((await env.world.audit.list({ entityType: 'profile' })).length, 0);
  const { request } = await env.approvals.get(env.as('admin'), id);
  assert.deepEqual(
    [request.status, request.requestedByLogin, request.label, request.steps.map((step) => [step.kind, step.label])],
    ['pending', 'admin.ficticio', 'Incluir operador.ficticio no perfil APROVADOR', [['access', 'Aprovação de acesso']]],
  );
  const [created] = await env.world.audit.list({ entityType: 'approval-request' });
  assert.deepEqual([created.operation, created.actorUserId, created.entityId], ['create', USERS.admin.id, id]);
});

test('B1-TC-002 quem gerou não aprova nem reprova, mesmo tendo a permissão de aprovar; não aparece em "Para eu decidir"', async () => {
  const env = await createApprovalWorld();
  assert.equal(await env.world.authorizer.can(env.as('admin'), 'approvals-access', 'approve'), true);
  const id = await requestMembership(env);
  for (const decision of ['approve', 'reject']) {
    await assert.rejects(decide(env, 'admin', id, decision, 'x'), {
      code: 'access-denied',
      message: 'Quem gerou o pedido não pode aprová-lo.',
    });
  }

  const own = await env.approvals.get(env.as('admin'), id);
  assert.deepEqual([own.canDecide, own.isRequester], [false, true]);
  assert.equal((await env.approvals.listForDecision(env.as('admin'))).length, 0);
  assert.equal((await env.approvals.listForDecision(env.as('admin2'))).length, 1);
  assert.equal((await env.approvalStore.get(id)).status, 'pending');
});

test('B1-TC-003 cada etapa é decidida pela permissão do catálogo, nunca pelo nome do perfil (E0: access; E1: cadastro, parametros, competencia)', async () => {
  assert.deepEqual(
    Object.fromEntries(Object.entries(STEP_PERMISSIONS).map(([kind, permission]) => [kind, `${permission.module}:${permission.action}`])),
    {
      access: 'approvals-access:approve',
      cadastro: 'approvals-registry:approve',
      parametros: 'approvals-parameters:approve',
      competencia: 'approvals-competence:approve',
      emissao: 'approvals-emission:approve',
    },
  );
  const env = await createApprovalWorld();
  const id = await requestMembership(env);
  for (const key of ['operador', 'aprovador', 'financeiro', 'diretoria']) {
    await assert.rejects(env.approvals.get(env.as(key), id), { code: 'not-found' }, key); // sem relação com o pedido
    await assert.rejects(decide(env, key, id, 'approve'), { code: 'not-found' }, key);
  }

  // A DIRETORIA ganha "Aprovações de acesso × aprovar" (dado): passa a decidir.
  await env.world.store.addGrant({ profileId: env.world.profileIds.get('DIRETORIA'), module: 'approvals-access', action: 'approve' });
  assert.equal((await env.approvals.get(env.as('diretoria'), id)).canDecide, true);
  assert.equal((await decide(env, 'diretoria', id, 'approve')).status, 'approved');
});

test('B1-TC-004 aprovar aplica e a trilha registra quem gerou (ator) e quem aprovou, com o número do pedido', async () => {
  const env = await createApprovalWorld();
  const id = await requestMembership(env);
  const approved = await decide(env, 'admin2', id, 'approve');
  assert.deepEqual(
    [approved.status, approved.version, approved.pendingLock, approved.result.entityId],
    ['approved', 2, null, aprovador(env)],
  );
  assert.ok((await env.world.store.getUser(USERS.operador.id)).profileIds.includes(aprovador(env)));
  const [entry] = await env.world.audit.list({ entityType: 'profile' });
  assert.deepEqual(
    [entry.operation, entry.actorUserId, entry.context.actorLogin, entry.context.approvedBy, entry.context.approvalRef, entry.context.gate],
    ['add-member', USERS.admin.id, 'admin.ficticio', 'admin2.ficticio', id, 'approval-queue'],
  );
  assert.equal(entry.correlationId, 'corr-pedido');
  // A decisão também vai para a trilha (quem decidiu, de pendente para aprovada).
  const decision = (await env.world.audit.list({ entityType: 'approval-request' })).find((item) => item.operation === 'update');
  assert.deepEqual(
    [decision.actorUserId, decision.before.status, decision.after.status, decision.correlationId],
    [USERS.admin2.id, 'pending', 'approved', 'corr-admin2'],
  );
  assert.deepEqual(
    presentSteps(approved).map((step) => [step.aprovador, step.decisao, step.por]),
    [['Aprovação de acesso', 'Aprovada', 'admin2.ficticio']],
  );
});

test('B1-TC-005 reprovar exige motivo (até 500 caracteres) e não muda nada; depois de decidido, um novo pedido no registro é aceito', async () => {
  const env = await createApprovalWorld();
  const id = await requestMembership(env);
  for (const reason of [undefined, '   ']) {
    await assert.rejects(decide(env, 'admin2', id, 'reject', reason), {
      code: 'reason-required',
      message: 'Informe o motivo da reprovação.',
    });
  }

  await assert.rejects(decide(env, 'admin2', id, 'reject', 'x'.repeat(501)), { code: 'too-long' });
  const rejected = await decide(env, 'admin2', id, 'reject', '  Perfil   errado ');
  assert.deepEqual([rejected.status, rejected.reason, rejected.pendingLock], ['rejected', 'Perfil errado', null]);
  assert.equal((await env.world.store.getUser(USERS.operador.id)).profileIds.includes(aprovador(env)), false);
  assert.equal((await env.world.audit.list({ entityType: 'profile' })).length, 0);
  await assert.rejects(decide(env, 'admin2', id, 'approve'), { code: 'already-decided' }); // ninguém decide de novo
  await requestMembership(env); // a trava saiu
});

test('B1-TC-006 uma pendência por registro: o segundo pedido no mesmo registro é bloqueado até decidir o primeiro', async () => {
  const env = await createApprovalWorld();
  const first = await submit(() => env.access.setProfileActive(env.as('admin'), aprovador(env), false, 1, 'c'));
  // Matriz e situação do mesmo perfil usam a mesma trava ("profile:<id>"), mesmo pedidas por outra pessoa.
  await assert.rejects(env.access.saveMatrix(env.as('admin2'), aprovador(env), [{ module: 'audit', action: 'view' }], 1, 'c'), (error) => {
    assert.ok(error instanceof PendingChangeExistsError);
    assert.equal(error.details.requestId, first);
    return true;
  });
  // Cadastro novo: a trava é o código (perfil) ou o e-mail (usuário), sem diferenciar maiúsculas.
  await submit(() => env.usersService.create(env.as('admin'), { email: 'nova@empresa.example', profileIds: [aprovador(env)] }, 'c'));
  await assert.rejects(
    env.usersService.create(env.as('admin2'), { email: 'NOVA@empresa.example', profileIds: [aprovador(env)] }, 'c'),
    PendingChangeExistsError,
  );
});

test('B1-TC-007 não dá para forjar a aprovação: "approval" de um pedido que a fila não está aplicando é recusado', async () => {
  const env = await createApprovalWorld();
  await assert.rejects(
    env.access.setMember(env.as('admin'), aprovador(env), USERS.operador.id, true, 'c', {
      approval: { requestId: 'pedido-x', approvedBy: 'admin2.ficticio' },
    }),
    ChangeNotApprovedError,
  );
  await assert.rejects(
    env.usersService.create(env.as('admin'), { email: 'forjada@empresa.example', profileIds: [aprovador(env)] }, 'c', {
      approval: { requestId: 'pedido-x' },
    }),
    ChangeNotApprovedError,
  );
  assert.equal((await env.world.store.getUser(USERS.operador.id)).profileIds.includes(aprovador(env)), false);
  assert.equal(await env.credentials.isLoginTaken('forjada@empresa.example'), false);
});

test('B1-TC-008 aprovação revalida: se não puder ser aplicada, nada muda e o pedido segue pendente', async () => {
  const env = await createApprovalWorld();
  const id = await requestMembership(env);
  // Quem gerou perde a permissão de editar perfis antes da aprovação: a reaplicação (como quem gerou) é recusada.
  // (Outra pessoa continua administrando: o admin2 está num perfil próprio com a permissão.)
  await env.world.store.insertProfile({ id: 'p-adm2', systemKey: null, code: 'ADM2', name: 'Adm 2', active: true, version: 1 });
  for (const grant of await env.world.store.findGrants([env.world.profileIds.get('ADMIN')])) {
    await env.world.store.addGrant({ ...grant, profileId: 'p-adm2' });
  }

  await env.world.store.saveUser({ id: USERS.admin2.id, active: true, profileIds: ['p-adm2'] });
  await env.world.store.removeGrant({ profileId: env.world.profileIds.get('ADMIN'), module: 'access-profiles', action: 'edit' });
  await assert.rejects(decide(env, 'admin2', id, 'approve'), AccessDeniedError);
  const { request } = await env.approvals.get(env.as('admin2'), id);
  assert.deepEqual([request.status, request.steps[0].decision, request.version], ['pending', null, 1]);
  assert.equal((await env.world.store.getUser(USERS.operador.id)).profileIds.includes(aprovador(env)), false);
});

test('B1-TC-009 quem não tem relação com o pedido recebe "não encontrado"; listas "decidir" e "minhas"; versão do pedido', async () => {
  const env = await createApprovalWorld();
  const id = await requestMembership(env);
  await assert.rejects(env.approvals.get(env.as('operador'), id), { code: 'not-found' });
  await assert.rejects(env.approvals.get(env.as('admin'), 'nao-existe'), { code: 'not-found' });
  await assert.rejects(env.approvals.listMine({}), AccessDeniedError);
  assert.deepEqual(
    (await env.approvals.listMine(env.as('admin'))).map((request) => request.id),
    [id],
  );
  assert.deepEqual(await env.approvals.listMine(env.as('admin2')), []);
  await assert.rejects(env.approvals.approve(env.as('admin2'), id, { version: 9 }), { code: 'stale-request' });
  await decide(env, 'admin2', id, 'approve');
  assert.equal((await env.approvals.listForDecision(env.as('admin2'))).length, 0);
  assert.equal((await env.approvals.get(env.as('admin2'), id)).request.status, 'approved'); // quem decidiu continua vendo
});

test('B1-TC-010 apresentação: "de → para" de perfis e usuários, sem id técnico nem senha; resumo das etapas', async () => {
  const env = await createApprovalWorld();
  const matrix = await submit(() =>
    env.access.saveMatrix(
      env.as('admin'),
      env.world.profileIds.get('DIRETORIA'),
      [
        { module: 'audit', action: 'view' },
        { module: 'users', action: 'view' },
        // consultas da E1 e da E2 que a DIRETORIA já tem (DA-41): continuam marcadas
        ...[
          'clients',
          'parameters',
          'competences',
          'adjustments',
          'g3-setup',
          'g3',
          'g1g2-setup',
          'g1g2',
          'abl-setup',
          'abl',
          'gerador',
          'lixo',
          'demonstrativos',
        ].map((module) => ({
          module,
          action: 'view',
        })),
      ],
      1,
      'c',
    ),
  );
  const { request } = await env.approvals.get(env.as('admin2'), matrix);
  assert.deepEqual(presentChanges(request), [{ campo: 'Usuários · ver', antes: 'Não', depois: 'Sim' }]);
  assert.equal(stepsSummary(request), 'Aprovação de acesso: pendente');

  const user = await submit(() =>
    env.usersService.create(env.as('admin'), { email: 'Pessoa@Empresa.Example', profileIds: [aprovador(env)] }, 'c'),
  );
  const created = (await env.approvals.get(env.as('admin2'), user)).request;
  assert.deepEqual(presentChanges(created), [
    { campo: 'E-mail', antes: null, depois: 'pessoa@empresa.example' },
    { campo: 'Perfis', antes: null, depois: 'APROVADOR' },
    { campo: 'Situação', antes: null, depois: 'Ativo' },
  ]);
  assert.ok(!/senha|password|scrypt/i.test(JSON.stringify(created)));
});

test('B1-TC-011 concorrência: dois aprovadores com a mesma versão — só o primeiro decide', async () => {
  const env = await createApprovalWorld();
  await env.world.store.addGrant({ profileId: env.world.profileIds.get('DIRETORIA'), module: 'approvals-access', action: 'approve' });
  const id = await requestMembership(env);
  await env.approvals.approve(env.as('admin2'), id, { version: 1, correlationId: 'c1' });
  await assert.rejects(env.approvals.approve(env.as('diretoria'), id, { version: 1, correlationId: 'c2' }), { code: 'already-decided' });
  // Na porta, a atualização com versão velha também é recusada (o banco faz o mesmo).
  const stored = await env.approvalStore.get(id);
  await assert.rejects(env.approvalStore.update({ ...stored, version: 3 }, 1), ConcurrencyError);
});
