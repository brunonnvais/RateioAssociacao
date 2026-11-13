// Revisão independente da E0 — regras novas no núcleo. Dados FICTÍCIOS.
//   M1: toda mudança deixa pelo menos um administrador de perfis e DOIS aprovadores de acesso ativos;
//   A1: quem teve a senha provisória gerada por alguém nunca decide os pedidos dessa pessoa;
//   B1: a pessoa afetada por um pedido (incluída/tirada de perfil, inativada/reativada) não o decide;
//   B2: a troca de senha tem limite de tentativas por usuário.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createApprovalWorld, SENHA_DE_CONFIRMACAO } from '../../helpers/approval-world.js';
import { USERS } from '../../helpers/access-world.js';
import {
  LAST_ADMIN_MESSAGE,
  MIN_ACCESS_APPROVERS,
  MIN_APPROVERS_MESSAGE,
  accessInvariantProblem,
} from '../../../src/server/core/access/access-invariants.js';
import { createAccountService } from '../../../src/server/core/auth/account-service.js';
import { TooManyAttemptsError } from '../../../src/server/core/auth/authentication-service.js';
import { createAttemptLimiter } from '../../../src/server/core/auth/attempt-limiter.js';
import { hashPassword } from '../../../src/server/core/auth/password.js';
import { AccessDeniedError, PendingApprovalError } from '../../../src/server/core/shared/errors.js';

async function submit(work) {
  try {
    await work();
  } catch (error) {
    if (error instanceof PendingApprovalError) return error.details.requestId;
    throw error;
  }

  throw new Error('Esperava o envio para aprovação.');
}

const approve = async (env, key, id) => {
  const { version } = await env.approvalStore.get(id);
  return env.approvals.approve(env.as(key), id, { version, correlationId: `corr-${key}` });
};

const grant = (env, code, module, action) => env.world.store.addGrant({ profileId: env.world.profileIds.get(code), module, action });

// ---------------------------------------------------------------- M1
test('M1-TC-001 invariante pura: um administrador (ver + editar perfis, perfil ativo, usuário ativo) e dois aprovadores ativos', () => {
  assert.equal(MIN_ACCESS_APPROVERS, 2);
  const grants = [
    { profileId: 'adm', module: 'access-profiles', action: 'view' },
    { profileId: 'adm', module: 'access-profiles', action: 'edit' },
    { profileId: 'adm', module: 'approvals-access', action: 'approve' },
  ];
  const profiles = [{ id: 'adm', active: true }];
  const user = (id, active = true) => ({ id, active, profileIds: ['adm'] });
  assert.equal(accessInvariantProblem({ users: [user('a'), user('b')], profiles, grants }), null);
  assert.deepEqual(accessInvariantProblem({ users: [user('a'), user('b', false)], profiles, grants }), {
    code: 'min-approvers',
    message: MIN_APPROVERS_MESSAGE,
  });
  assert.deepEqual(accessInvariantProblem({ users: [user('a'), user('b')], profiles: [{ id: 'adm', active: false }], grants }), {
    code: 'last-administrator',
    message: LAST_ADMIN_MESSAGE,
  });
  const noEdit = grants.filter((g) => g.action !== 'edit');
  assert.equal(accessInvariantProblem({ users: [user('a'), user('b')], profiles, grants: noEdit }).code, 'last-administrator');
  assert.equal(accessInvariantProblem({ users: [], profiles, grants }).code, 'last-administrator');
});

test('M1-TC-002 com só os dois ADMIN aprovando, nenhum caminho tira um aprovador: permissão, matriz, perfil, pessoa e usuário', async () => {
  const env = await createApprovalWorld();
  const admin = env.as('admin');
  const adminProfile = env.world.profileIds.get('ADMIN');
  const minApprovers = { code: 'min-approvers', message: MIN_APPROVERS_MESSAGE };
  // Retirar "aprovar" do ADMIN (avulso ou pela matriz): os dois deixariam de aprovar.
  await assert.rejects(env.access.revoke(admin, adminProfile, 'approvals-access', 'approve', 'c'), minApprovers);
  const keep = (await env.world.store.findGrants([adminProfile]))
    .filter((g) => g.module !== 'approvals-access')
    .map(({ module, action }) => ({ module, action }));
  await assert.rejects(env.access.saveMatrix(admin, adminProfile, keep, 1, 'c'), minApprovers);
  // Tirar o admin2 do ADMIN (ele também está na DIRETORIA, que não aprova): sobraria um aprovador.
  await env.world.store.saveUser({ id: USERS.admin2.id, active: true, profileIds: [adminProfile, env.world.profileIds.get('DIRETORIA')] });
  await assert.rejects(env.access.setMember(admin, adminProfile, USERS.admin2.id, false, 'c'), minApprovers);
  // Inativar o admin2 (usuário): sobraria um aprovador.
  await assert.rejects(env.usersService.setActive(admin, USERS.admin2.id, false, 'c'), minApprovers);
  // Inativar um perfil criado que concentra os aprovadores.
  await env.world.store.insertProfile({ id: 'p-aprov', systemKey: null, code: 'APROV', name: 'Aprovadores', active: true, version: 1 });
  await env.world.store.addGrant({ profileId: 'p-aprov', module: 'approvals-access', action: 'approve' });
  await env.world.store.removeGrant({ profileId: adminProfile, module: 'approvals-access', action: 'approve' });
  for (const id of [USERS.operador.id, USERS.financeiro.id]) {
    const user = await env.world.store.getUser(id);
    await env.world.store.saveUser({ ...user, profileIds: [...user.profileIds, 'p-aprov'] });
  }

  await assert.rejects(env.access.setProfileActive(admin, 'p-aprov', false, 1, 'c'), minApprovers);
  // Nada foi para a fila nem para a trilha.
  assert.equal((await env.approvalStore.list({ status: 'pending' })).length, 0);
  assert.equal((await env.world.audit.list({ entityType: 'profile' })).length, 0);
});

test('M1-TC-003 com um terceiro aprovador, a mesma mudança passa (vira pedido e é aplicada); depois, com dois, volta a ser recusada', async () => {
  const env = await createApprovalWorld();
  await grant(env, 'DIRETORIA', 'approvals-access', 'approve');
  const id = await submit(() => env.usersService.setActive(env.as('admin'), USERS.admin2.id, false, 'c'));
  await approve(env, 'diretoria', id);
  assert.equal((await env.world.store.getUser(USERS.admin2.id)).active, false);
  // Agora são dois aprovadores (admin e diretoria): inativar a diretoria é recusado.
  await assert.rejects(env.usersService.setActive(env.as('admin'), USERS.diretoria.id, false, 'c'), { code: 'min-approvers' });
});

test('M1-TC-004 a regra vale também na reaplicação: pedidos que sozinhos passam, juntos não — o último aprovado é recusado e nada muda', async () => {
  const env = await createApprovalWorld();
  await grant(env, 'DIRETORIA', 'approvals-access', 'approve');
  await grant(env, 'APROVADOR', 'approvals-access', 'approve');
  // Quatro aprovadores (admin, admin2, diretoria, aprovador). Cada pedido, sozinho, deixa três.
  const one = await submit(() => env.usersService.setActive(env.as('admin'), USERS.admin2.id, false, 'c1'));
  const two = await submit(() => env.usersService.setActive(env.as('admin'), USERS.diretoria.id, false, 'c2'));
  const aprovador = env.world.profileIds.get('APROVADOR');
  const three = await submit(() => env.access.revoke(env.as('admin'), aprovador, 'approvals-access', 'approve', 'c3'));
  await approve(env, 'aprovador', one);
  await approve(env, 'aprovador', two); // sobram admin e aprovador
  await assert.rejects(approve(env, 'aprovador', three), { code: 'min-approvers', message: MIN_APPROVERS_MESSAGE });
  assert.equal((await env.approvalStore.get(three)).status, 'pending');
  assert.ok((await env.world.store.findGrants([aprovador])).some((g) => g.module === 'approvals-access'));
});

// ---------------------------------------------------------------- A1
/** Usuário novo no perfil ADMIN (admin pede, admin2 aprova) com a provisória gerada por `issuer`. */
async function adminCreatedWithPassword(env, email, issuer) {
  const id = await submit(() =>
    env.usersService.create(env.as('admin'), { email, profileIds: [env.world.profileIds.get('ADMIN')] }, 'c-criar'),
  );
  const userId = (await approve(env, 'admin2', id)).result.entityId;
  const issued = await env.usersService.issueTemporaryPassword(env.as(issuer), userId, 'c-senha', { senhaAtual: SENHA_DE_CONFIRMACAO });
  return { userId, identity: { userId, login: email }, temporary: issued.temporaryPassword };
}

test('A1-TC-001 quem teve a senha gerada por X nunca decide pedidos de X (nem depois de trocar a senha); decide os dos outros', async () => {
  const env = await createApprovalWorld();
  const novo = await adminCreatedWithPassword(env, 'novo.admin@empresa.example', 'admin');
  assert.equal((await env.credentials.findAccount(novo.userId)).passwordIssuedBy, USERS.admin.id);

  const fromAdmin = await submit(() =>
    env.access.setMember(env.as('admin'), env.world.profileIds.get('DIRETORIA'), USERS.operador.id, true, 'c'),
  );
  const view = await env.approvals.get(novo.identity, fromAdmin);
  assert.equal(view.canDecide, false);
  assert.ok(!(await env.approvals.listForDecision(novo.identity)).some((request) => request.id === fromAdmin));
  await assert.rejects(approve(env, 'admin', fromAdmin), AccessDeniedError); // quem pediu
  const { version } = await env.approvalStore.get(fromAdmin);
  await assert.rejects(env.approvals.approve(novo.identity, fromAdmin, { version, correlationId: 'c' }), {
    code: 'access-denied',
    message: 'A senha provisória do seu usuário foi gerada por quem fez este pedido: outra pessoa precisa decidir.',
  });
  await assert.rejects(env.approvals.reject(novo.identity, fromAdmin, { version, reason: 'x', correlationId: 'c' }), AccessDeniedError);

  // Trocar a senha não apaga quem gerou a provisória: o bloqueio continua.
  const accounts = createAccountService({ credentials: env.credentials, audit: env.world.audit, transaction: env.world.transaction });
  await accounts.changePassword(novo.identity, { current: novo.temporary, next: 'Senha-Propria-2026!' });
  assert.equal((await env.credentials.findAccount(novo.userId)).passwordIssuedBy, USERS.admin.id);
  assert.equal((await env.approvals.get(novo.identity, fromAdmin)).canDecide, false);

  // Pedido de outra pessoa (o admin2): o novo admin decide normalmente.
  const fromAdmin2 = await submit(() =>
    env.access.setMember(env.as('admin2'), env.world.profileIds.get('FINANCEIRO'), USERS.operador.id, true, 'c'),
  );
  assert.equal((await env.approvals.get(novo.identity, fromAdmin2)).canDecide, true);
  const decided = await env.approvals.approve(novo.identity, fromAdmin2, { version: 1, correlationId: 'c' });
  assert.equal(decided.status, 'approved');
  // O pedido do admin continua decidível pelo admin2.
  assert.equal((await approve(env, 'admin2', fromAdmin)).status, 'approved');
});

// E9 (revisão técnica de 07/11/2026, 1.1): antes, a provisória nova apagava o emissor anterior da regra (só o último ficava).
// Com o histórico, quem gerou QUALQUER provisória da pessoa continua barrado — os dois emissores.
test('A1-TC-002 (E9) a provisória nova não apaga o emissor anterior: os dois ficam barrados (histórico)', async () => {
  const env = await createApprovalWorld();
  const novo = await adminCreatedWithPassword(env, 'troca.emissor@empresa.example', 'admin');
  await env.usersService.issueTemporaryPassword(env.as('admin2'), novo.userId, 'c2', { senhaAtual: SENHA_DE_CONFIRMACAO });
  assert.equal((await env.credentials.findAccount(novo.userId)).passwordIssuedBy, USERS.admin2.id);
  assert.deepEqual(
    (await env.credentials.issuancesFor(novo.userId)).map((row) => row.issuedBy),
    [USERS.admin.id, USERS.admin2.id],
  );
  const fromAdmin = await submit(() =>
    env.access.setMember(env.as('admin'), env.world.profileIds.get('DIRETORIA'), USERS.operador.id, true, 'c'),
  );
  assert.equal((await env.approvals.get(novo.identity, fromAdmin)).canDecide, false);
  const fromAdmin2 = await submit(() =>
    env.access.setMember(env.as('admin2'), env.world.profileIds.get('FINANCEIRO'), USERS.operador.id, true, 'c'),
  );
  assert.equal((await env.approvals.get(novo.identity, fromAdmin2)).canDecide, false);
});

// ---------------------------------------------------------------- B1
test('B1-TC-020 a pessoa afetada não decide: incluir/tirar de perfil e inativar/reativar; o pedido guarda quem é afetado', async () => {
  const env = await createApprovalWorld();
  await grant(env, 'DIRETORIA', 'approvals-access', 'approve');
  const blocked = { code: 'access-denied', message: 'Você é a pessoa afetada por este pedido: outra pessoa precisa decidir.' };

  const member = await submit(() =>
    env.access.setMember(env.as('admin'), env.world.profileIds.get('FINANCEIRO'), USERS.admin2.id, true, 'c'),
  );
  assert.equal((await env.approvalStore.get(member)).payload.affectedUserId, USERS.admin2.id);
  assert.equal((await env.approvals.get(env.as('admin2'), member)).canDecide, false);
  assert.ok(!(await env.approvals.listForDecision(env.as('admin2'))).some((request) => request.id === member));
  await assert.rejects(approve(env, 'admin2', member), blocked);
  assert.equal((await approve(env, 'diretoria', member)).status, 'approved');

  const deactivate = await submit(() => env.usersService.setActive(env.as('admin'), USERS.diretoria.id, false, 'c'));
  assert.equal((await env.approvalStore.get(deactivate)).payload.affectedUserId, USERS.diretoria.id);
  await assert.rejects(approve(env, 'diretoria', deactivate), blocked);
  assert.equal((await approve(env, 'admin2', deactivate)).status, 'approved');

  // Pedido sem pessoa afetada (matriz de um perfil): affectedUserId nulo e ninguém é bloqueado por isso.
  const matrix = await submit(() =>
    env.access.saveMatrix(env.as('admin'), env.world.profileIds.get('OPERADOR'), [{ module: 'audit', action: 'view' }], 1, 'c'),
  );
  assert.equal((await env.approvalStore.get(matrix)).payload.affectedUserId, null);
  assert.equal((await env.approvals.get(env.as('admin2'), matrix)).canDecide, true);
});

// ---------------------------------------------------------------- B2
test('B2-TC-001 troca de senha: 5 tentativas da senha atual por usuário; a 6ª é recusada mesmo certa; acertar zera a conta', async () => {
  const env = await createApprovalWorld();
  const strong = 'Conta-Fictícia-2026!';
  for (const key of ['operador', 'financeiro']) {
    await env.credentials.setCredentials(env.as(key).userId, `${key}.ficticio`, await hashPassword(strong));
  }

  const accounts = createAccountService({
    credentials: env.credentials,
    audit: env.world.audit,
    transaction: env.world.transaction,
    limiter: createAttemptLimiter({ maxAttempts: 5 }),
  });
  const operador = env.as('operador');
  for (let attempt = 1; attempt <= 5; attempt += 1) {
    await assert.rejects(accounts.changePassword(operador, { current: 'errada', next: 'Outra-Senha-2026!' }), { code: 'wrong-password' });
  }

  await assert.rejects(accounts.changePassword(operador, { current: strong, next: 'Outra-Senha-2026!' }), TooManyAttemptsError);
  assert.ok(await env.credentials.findAccount(operador.userId)); // nada mudou
  // O limite é por usuário: o financeiro troca normalmente; errar 4 vezes e acertar zera a conta dele.
  const financeiro = env.as('financeiro');
  for (let attempt = 1; attempt <= 4; attempt += 1) {
    await assert.rejects(accounts.changePassword(financeiro, { current: 'errada', next: 'Outra-Senha-2026!' }), { code: 'wrong-password' });
  }

  await accounts.changePassword(financeiro, { current: strong, next: 'Outra-Senha-2026!' });
  for (let attempt = 1; attempt <= 5; attempt += 1) {
    await assert.rejects(accounts.changePassword(financeiro, { current: 'errada', next: 'Mais-Uma-Senha-26!' }), {
      code: 'wrong-password',
    });
  }
});
