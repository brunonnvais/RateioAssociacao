// Usuários, senha e acesso no núcleo. Dados e e-mails FICTÍCIOS; relógio das regras de senha injetado.
// DA-39: aprovado o cadastro, o usuário nasce SEM senha; outro ADMIN gera a senha provisória, devolvida UMA vez a quem gerou
// (nunca a si mesmo, nunca no pedido nem na trilha); vale 24 h e a troca é obrigatória no 1º acesso.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomInt } from 'node:crypto';
import { createApprovalWorld, SENHA_DE_CONFIRMACAO } from '../../helpers/approval-world.js';
import { USERS } from '../../helpers/access-world.js';
import {
  assertStrongPassword,
  generateTemporaryPassword,
  passwordChangeReason,
  passwordProblems,
} from '../../../src/server/core/auth/password-policy.js';
import { createAccountService } from '../../../src/server/core/auth/account-service.js';
import {
  AuthenticationError,
  ProvisionalPasswordExpiredError,
  createAuthenticationService,
} from '../../../src/server/core/auth/authentication-service.js';
import { createAttemptLimiter } from '../../../src/server/core/auth/attempt-limiter.js';
import { hashPassword, verifyPassword } from '../../../src/server/core/auth/password.js';
import { AccessDeniedError, NotFoundError, PendingApprovalError } from '../../../src/server/core/shared/errors.js';

const STRONG = 'Conta-Fictícia-2026!';

test('B5-TC-001 política (L6, P-96): 12+, maiúscula, minúscula, número, especial; sem o usuário do e-mail; todos os problemas de uma vez', () => {
  assert.deepEqual(passwordProblems('abc'), [
    'A senha precisa ter pelo menos 12 caracteres.',
    'A senha precisa ter uma letra maiúscula.',
    'A senha precisa ter um número.',
    'A senha precisa ter um caractere especial (ex.: ! @ # $ %).',
  ]);
  assert.deepEqual(passwordProblems('maria.souza-2026X', { login: 'maria.souza@empresa.example' }), [
    'A senha não pode conter o seu usuário (e-mail).',
  ]);
  assert.deepEqual(passwordProblems(STRONG, { login: 'pessoa@empresa.example' }), []);
  assert.throws(
    () => assertStrongPassword('fraca'),
    (error) => error.code === 'weak-password' && error.details.errors.length === 4,
  );
  for (let i = 0; i < 200; i += 1) {
    const temporary = generateTemporaryPassword(randomInt);
    assert.equal(temporary.length, 16);
    assert.deepEqual(passwordProblems(temporary), []);
  }
});

test('B5-TC-002 troca obrigatória: provisória (L4) e 90 dias (L7) pelo relógio das regras', () => {
  const now = new Date('2026-10-15T12:00:00.000Z');
  assert.equal(passwordChangeReason({ mustChangePassword: true }, now), 'provisoria');
  assert.equal(passwordChangeReason({ passwordChangedAt: '2026-07-18T12:00:00.000Z' }, now), null); // 89 dias
  assert.equal(passwordChangeReason({ passwordChangedAt: '2026-07-16T11:00:00.000Z' }, now), 'expirada'); // 91 dias
  assert.equal(passwordChangeReason({ passwordChangedAt: null }, now), null);
});

/** Ambiente com a fila, os usuários e a conta (troca de senha) sobre o mesmo relógio. */
async function setup() {
  let now = new Date('2026-10-15T12:00:00.000Z');
  const clock = () => now;
  const env = await createApprovalWorld({ now: clock });
  const accounts = createAccountService({
    credentials: env.credentials,
    clock,
    audit: env.world.audit,
    transaction: env.world.transaction,
  });
  const auth = createAuthenticationService({
    credentials: env.credentials,
    accountLimiter: createAttemptLimiter({ maxAttempts: 50 }),
    originLimiter: createAttemptLimiter({ maxAttempts: 100 }),
    clock,
  });
  const strongHash = await hashPassword(STRONG);
  for (const key of ['admin', 'admin2', 'operador', 'diretoria']) {
    await env.credentials.setCredentials(env.as(key).userId, `${key}.ficticio`, strongHash);
  }

  const advance = (ms) => {
    now = new Date(now.getTime() + ms);
  };
  return { ...env, accounts, auth, advance };
}

async function submit(work) {
  try {
    await work();
  } catch (error) {
    if (error instanceof PendingApprovalError) return error.details.requestId;
    throw error;
  }

  throw new Error('Esperava o envio para aprovação.');
}

const decide = async (env, key, id) => {
  const { version } = await env.approvalStore.get(id);
  return env.approvals.approve(env.as(key), id, { version, correlationId: `corr-${key}` });
};

/** admin pede, admin2 aprova; devolve o id do usuário criado. */
async function createApprovedUser(env, email, profileCode = 'OPERADOR') {
  const id = await submit(() =>
    env.usersService.create(env.as('admin'), { email, profileIds: [env.world.profileIds.get(profileCode)] }, 'corr-criar'),
  );
  const approved = await decide(env, 'admin2', id);
  return approved.result.entityId;
}

test('B5-TC-010 criar usuário vira pedido; quem criou não aprova; aprovado, nasce SEM senha (login ocupado, mas não entra)', async () => {
  const env = await setup();
  const id = await submit(() =>
    env.usersService.create(
      env.as('admin'),
      { email: ' Nova.Pessoa@Empresa.Example ', profileIds: [env.world.profileIds.get('FINANCEIRO')] },
      'c',
    ),
  );
  assert.equal(await env.credentials.isLoginTaken('nova.pessoa@empresa.example'), false); // ainda não existe
  await assert.rejects(decide(env, 'admin', id), AccessDeniedError); // quem criou não aprova, mesmo com a permissão

  const approved = await decide(env, 'admin2', id);
  const userId = approved.result.entityId;
  assert.ok(userId);
  const account = await env.credentials.findAccount(userId);
  assert.deepEqual([account.login, account.passwordHash, account.mustChangePassword], ['nova.pessoa@empresa.example', null, false]);
  assert.equal(await env.credentials.findByLogin('nova.pessoa@empresa.example'), null);
  await assert.rejects(env.auth.login({ login: 'nova.pessoa@empresa.example', password: STRONG, clientKey: 'ip' }), AuthenticationError);
  const detail = await env.usersService.get(env.as('admin'), userId);
  assert.deepEqual(
    [detail.password, detail.profiles.map((profile) => profile.code), detail.canEdit, detail.canIssuePassword],
    ['none', ['FINANCEIRO'], true, true],
  );
  // A trilha do usuário mostra o cadastro com quem pediu e quem aprovou.
  const [created] = await env.world.audit.list({ entityType: 'user', entityId: userId });
  assert.deepEqual(
    [created.operation, created.context.actorLogin, created.context.approvedBy, created.after.login],
    ['create', 'admin.ficticio', 'admin2.ficticio', 'nova.pessoa@empresa.example'],
  );
});

test('B5-TC-011 criar: e-mail e perfis validados juntos; caracteres proibidos; só quem cria usuários; e-mail pendente bloqueado', async () => {
  const env = await setup();
  await assert.rejects(env.usersService.create(env.as('admin'), { email: 'nao-e-email', profileIds: [] }, 'c'), (error) => {
    assert.deepEqual(
      error.details.errors.map((item) => item.field),
      ['email', 'perfis'],
    );
    return true;
  });
  await assert.rejects(env.usersService.create(env.as('admin'), { email: '', profileIds: [env.world.profileIds.get('OPERADOR')] }, 'c'), {
    code: 'required',
  });
  for (const email of [
    'a(b)@empresa.example',
    'a;b@empresa.example',
    '"a"@empresa.example',
    'a<b>@empresa.example',
    'a,b@empresa.example',
    'a b@empresa.example',
    `${'a'.repeat(95)}@empresa.example`, // acima de 100 caracteres
  ]) {
    await assert.rejects(
      env.usersService.create(env.as('admin'), { email, profileIds: [env.world.profileIds.get('OPERADOR')] }, 'c'),
      { code: 'invalid-email' },
      email,
    );
  }

  // Perfil inativo não pode ser escolhido (nem aparece nas opções).
  await env.world.store.updateProfile(
    { ...(await env.world.store.getProfile(env.world.profileIds.get('FINANCEIRO'))), active: false, version: 2 },
    1,
  );
  await assert.rejects(
    env.usersService.create(env.as('admin'), { email: 'x@empresa.example', profileIds: [env.world.profileIds.get('FINANCEIRO')] }, 'c'),
    { code: 'invalid-profiles' },
  );
  assert.ok(!(await env.usersService.profileOptions(env.as('admin'))).some((profile) => profile.code === 'FINANCEIRO'));
  for (const key of ['operador', 'aprovador', 'financeiro', 'diretoria']) {
    await assert.rejects(
      env.usersService.create(env.as(key), { email: 'x@empresa.example', profileIds: [env.world.profileIds.get('OPERADOR')] }, 'c'),
      AccessDeniedError,
      key,
    );
  }

  await submit(() =>
    env.usersService.create(env.as('admin'), { email: 'pessoa2@empresa.example', profileIds: [env.world.profileIds.get('OPERADOR')] }, 'c'),
  );
  // Mesmo e-mail pendente: bloqueado (uma pendência por registro).
  await assert.rejects(
    env.usersService.create(
      env.as('admin2'),
      { email: 'PESSOA2@empresa.example', profileIds: [env.world.profileIds.get('OPERADOR')] },
      'c',
    ),
    { code: 'pending-change-exists' },
  );
});

test('B5-TC-012 e-mail já usado por outro usuário (aprovado antes): duplicate-login', async () => {
  const env = await setup();
  await createApprovedUser(env, 'unico@empresa.example');
  await assert.rejects(
    env.usersService.create(env.as('admin'), { email: 'unico@empresa.example', profileIds: [env.world.profileIds.get('OPERADOR')] }, 'c'),
    { code: 'duplicate-login' },
  );
});

test('B5-TC-013 inativar usuário vira pedido; aprovado, a versão de sessão sobe (a sessão cai na próxima requisição); não inativa a si mesmo', async () => {
  const env = await setup();
  const operador = env.as('operador').userId;
  const before = (await env.credentials.getSessionState(operador)).sessionVersion;
  await assert.rejects(env.usersService.setActive(env.as('admin'), env.as('admin').userId, false, 'c'), { code: 'self-deactivate' });
  const id = await submit(() => env.usersService.setActive(env.as('admin'), operador, false, 'c'));
  assert.equal((await env.world.store.getUser(operador)).active, true);
  const { request } = await env.approvals.get(env.as('admin2'), id);
  assert.deepEqual([request.steps[0].kind, request.label], ['access', 'Inativar o usuário operador.ficticio']);
  await decide(env, 'admin2', id);
  const after = await env.credentials.getSessionState(operador);
  assert.deepEqual([after.active, after.sessionVersion], [false, before + 1]);
  assert.deepEqual(await env.usersService.setActive(env.as('admin'), operador, false, 'c'), { unchanged: true });
});

test('B5-TC-014 nunca sem administrador: inativar o último usuário ativo que administra perfis é recusado', async () => {
  const env = await setup();
  // Dois aprovadores além dos ADMIN (APROVADOR e DIRETORIA), para a regra dos dois aprovadores (M1) não ser a que recusa.
  for (const code of ['APROVADOR', 'DIRETORIA']) {
    await env.world.store.addGrant({ profileId: env.world.profileIds.get(code), module: 'approvals-access', action: 'approve' });
  }

  await assert.rejects(env.usersService.setActive(env.as('diretoria'), env.as('admin').userId, false, 'c'), AccessDeniedError);
  await env.world.store.addGrant({ profileId: env.world.profileIds.get('DIRETORIA'), module: 'users', action: 'edit' });
  const first = await submit(() => env.usersService.setActive(env.as('diretoria'), env.as('admin').userId, false, 'c'));
  await decide(env, 'admin2', first); // o admin fica inativo; o admin2 é o último que administra os perfis
  assert.equal((await env.world.store.getUser(env.as('admin').userId)).active, false);
  await assert.rejects(env.usersService.setActive(env.as('diretoria'), env.as('admin2').userId, false, 'c'), {
    code: 'last-administrator',
  });
  assert.equal((await env.approvalStore.list({ status: 'pending' })).length, 0); // nada foi para a fila
});

test('B5-TC-020 trocar a senha: confere a atual; recusa fraca e igual às 5 últimas; grava data, tira a provisória e derruba as outras sessões; trilha sem senha', async () => {
  const env = await setup();
  const operador = env.as('operador');
  await assert.rejects(env.accounts.changePassword(operador, { current: 'errada', next: 'Outra-Senha-2026!' }), { code: 'wrong-password' });
  await assert.rejects(env.accounts.changePassword(operador, { current: STRONG, next: 'fraca' }), { code: 'weak-password' });
  await assert.rejects(env.accounts.changePassword(operador, { current: STRONG, next: STRONG }), { code: 'reused-password' });
  await assert.rejects(
    env.accounts.changePassword({ userId: 'nao-existe' }, { current: STRONG, next: 'Outra-Senha-2026!' }),
    AccessDeniedError,
  );
  const version = (await env.credentials.getSessionState(operador.userId)).sessionVersion;
  await env.accounts.changePassword(operador, { current: STRONG, next: 'Outra-Senha-2026!', correlationId: 'corr-troca' });
  const account = await env.credentials.findAccount(operador.userId);
  assert.deepEqual(
    [account.mustChangePassword, account.passwordChangedAt, account.passwordHistory.length],
    [false, '2026-10-15T12:00:00.000Z', 1],
  );
  assert.equal((await env.credentials.getSessionState(operador.userId)).sessionVersion, version + 1);
  // Voltar para a anterior: recusado (histórico).
  await assert.rejects(env.accounts.changePassword(operador, { current: 'Outra-Senha-2026!', next: STRONG }), { code: 'reused-password' });
  const [entry] = await env.world.audit.list({ correlationId: 'corr-troca' });
  assert.deepEqual([entry.entityType, entry.entityId, entry.after.passwordState], ['user', operador.userId, 'trocada']);
  assert.ok(!/Outra-Senha|scrypt/.test(JSON.stringify(entry)));
});

test('B5-TC-030 DA-39 senha provisória: gerada por outro ADMIN, devolvida uma vez; vale 24 h; troca obrigatória; nunca no pedido nem na trilha', async () => {
  const env = await setup();
  const userId = await createApprovedUser(env, 'provisoria@empresa.example');
  const issued = await env.usersService.issueTemporaryPassword(env.as('admin2'), userId, 'corr-senha', {
    senhaAtual: SENHA_DE_CONFIRMACAO,
  });
  assert.deepEqual(
    [issued.id, issued.login, issued.expiresAt, issued.temporaryPassword.length],
    [userId, 'provisoria@empresa.example', '2026-10-16T12:00:00.000Z', 16],
  );
  assert.deepEqual(passwordProblems(issued.temporaryPassword), []);
  const account = await env.credentials.findAccount(userId);
  assert.deepEqual(
    [account.mustChangePassword, account.temporaryPasswordExpiresAt, account.passwordChangedAt],
    [true, '2026-10-16T12:00:00.000Z', null],
  );
  assert.ok(await verifyPassword(issued.temporaryPassword, account.passwordHash));
  assert.equal((await env.usersService.get(env.as('admin'), userId)).password, 'temporary');

  // Trilha: quem gerou, a exceção à dupla checagem e a validade — nunca a senha nem o hash. Nenhum pedido novo.
  const [entry] = await env.world.audit.list({ correlationId: 'corr-senha' });
  assert.deepEqual(
    [entry.actorUserId, entry.entityId, entry.before, entry.after, entry.context],
    [
      USERS.admin2.id,
      userId,
      { passwordState: 'none' },
      { passwordState: 'temporary', temporaryPasswordExpiresAt: '2026-10-16T12:00:00.000Z', passwordIssuedBy: USERS.admin2.id },
      { actorLogin: 'admin2.ficticio', origin: 'issue-temporary-password', exception: 'DA-39' },
    ],
  );
  const everything = JSON.stringify([await env.world.audit.list(), await env.approvalStore.list()]);
  assert.ok(!everything.includes(issued.temporaryPassword), 'a senha provisória não fica no pedido nem na trilha');
  assert.ok(!everything.includes(account.passwordHash), 'nem o hash');
  assert.equal((await env.approvalStore.list({ status: 'pending' })).length, 0);

  // Entra com a provisória (a troca é exigida pela sessão); a troca a torna definitiva.
  const session = await env.auth.login({ login: 'provisoria@empresa.example', password: issued.temporaryPassword, clientKey: 'ip' });
  assert.equal(session.userId, userId);
  assert.equal(passwordChangeReason(await env.credentials.getSessionState(userId), new Date('2026-10-15T13:00:00.000Z')), 'provisoria');
  await env.accounts.changePassword({ userId }, { current: issued.temporaryPassword, next: 'Definitiva-Nova-2026!' });
  assert.equal((await env.usersService.get(env.as('admin'), userId)).password, 'final');
});

test('B5-TC-031 DA-39: ninguém gera para si mesmo; só quem edita usuários; usuário inativo ou inexistente recusado', async () => {
  const env = await setup();
  await assert.rejects(
    env.usersService.issueTemporaryPassword(env.as('admin'), env.as('admin').userId, 'c', { senhaAtual: SENHA_DE_CONFIRMACAO }),
    {
      code: 'self-issue',
      message: 'Você não pode gerar senha provisória para o seu próprio usuário: peça a outro administrador.',
    },
  );
  assert.equal((await env.usersService.get(env.as('admin'), env.as('admin').userId)).canIssuePassword, false);
  for (const key of ['operador', 'aprovador', 'financeiro', 'diretoria']) {
    await assert.rejects(
      env.usersService.issueTemporaryPassword(env.as(key), env.as('admin').userId, 'c', { senhaAtual: SENHA_DE_CONFIRMACAO }),
      AccessDeniedError,
      key,
    );
  }

  await assert.rejects(
    env.usersService.issueTemporaryPassword(env.as('admin'), 'nao-existe', 'c', { senhaAtual: SENHA_DE_CONFIRMACAO }),
    NotFoundError,
  );
  const userId = await createApprovedUser(env, 'inativo@empresa.example');
  await decide(env, 'admin2', await submit(() => env.usersService.setActive(env.as('admin'), userId, false, 'c')));
  await assert.rejects(env.usersService.issueTemporaryPassword(env.as('admin'), userId, 'c', { senhaAtual: SENHA_DE_CONFIRMACAO }), {
    code: 'inactive-user',
  });
  assert.equal((await env.usersService.get(env.as('admin'), userId)).canIssuePassword, false);
  assert.equal((await env.credentials.findAccount(userId)).passwordHash, null); // nada gravado
});

test('B5-TC-032 DA-39: nova provisória invalida a anterior e as sessões; provisória vencida (25 h) não entra; a senha definitiva vai para o histórico', async () => {
  const env = await setup();
  const userId = await createApprovedUser(env, 'renovar@empresa.example');
  const first = await env.usersService.issueTemporaryPassword(env.as('admin'), userId, 'c1', { senhaAtual: SENHA_DE_CONFIRMACAO });
  const version = (await env.credentials.getSessionState(userId)).sessionVersion;
  const second = await env.usersService.issueTemporaryPassword(env.as('admin2'), userId, 'c2', { senhaAtual: SENHA_DE_CONFIRMACAO });
  assert.notEqual(second.temporaryPassword, first.temporaryPassword);
  assert.equal((await env.credentials.getSessionState(userId)).sessionVersion, version + 1); // sessão com a anterior cai
  await assert.rejects(
    env.auth.login({ login: 'renovar@empresa.example', password: first.temporaryPassword, clientKey: 'ip' }),
    AuthenticationError,
  );
  env.advance(25 * 3_600_000);
  await assert.rejects(
    env.auth.login({ login: 'renovar@empresa.example', password: second.temporaryPassword, clientKey: 'ip' }),
    ProvisionalPasswordExpiredError,
  );
  // Senha errada continua genérica (não revela que a provisória venceu).
  const wrongPassword = 'Outra-2026-Senha!';
  await assert.rejects(env.auth.login({ login: 'renovar@empresa.example', password: wrongPassword, clientKey: 'ip' }), AuthenticationError);

  // Quem já tinha senha definitiva e esqueceu: a provisória nova guarda a anterior no histórico (não pode voltar a ela já).
  const third = await env.usersService.issueTemporaryPassword(env.as('admin'), userId, 'c3', { senhaAtual: SENHA_DE_CONFIRMACAO });
  await env.accounts.changePassword({ userId }, { current: third.temporaryPassword, next: 'Definitiva-Um-2026!' });
  const fourth = await env.usersService.issueTemporaryPassword(env.as('admin'), userId, 'c4', { senhaAtual: SENHA_DE_CONFIRMACAO });
  await assert.rejects(env.accounts.changePassword({ userId }, { current: fourth.temporaryPassword, next: 'Definitiva-Um-2026!' }), {
    code: 'reused-password',
  });
});

test('B5-TC-033 DA-39: a senha gerada usa o sorteio injetado (criptográfico na composição) e tem os quatro tipos de caractere', async () => {
  let calls = 0;
  const env = await createApprovalWorld({
    randomInt: (max) => {
      calls += 1;
      return (calls * 7) % max;
    },
  });
  const id = await submit(() =>
    env.usersService.create(env.as('admin'), { email: 'sorteio@empresa.example', profileIds: [env.world.profileIds.get('OPERADOR')] }, 'c'),
  );
  const { version } = await env.approvalStore.get(id);
  const userId = (await env.approvals.approve(env.as('admin2'), id, { version, correlationId: 'c' })).result.entityId;
  const issued = await env.usersService.issueTemporaryPassword(env.as('admin'), userId, 'c', { senhaAtual: SENHA_DE_CONFIRMACAO });
  assert.ok(calls >= 16);
  assert.match(issued.temporaryPassword, /[A-Z]/);
  assert.match(issued.temporaryPassword, /[a-z]/);
  assert.match(issued.temporaryPassword, /[2-9]/);
  assert.match(issued.temporaryPassword, /[!@#$%&*?]/);
});
