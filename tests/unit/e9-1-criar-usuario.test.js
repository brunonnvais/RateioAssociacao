// E9.1 (DA-80): criar UM usuário (não administrador) pelo comando do servidor, sem a fila (scripts/lib/bootstrap-users.js).
// Repositórios em memória; usuários de QA fictícios (@exemplo.test).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { createUserByServer, parseCreateUserArgs, renewBootstrapPassword } from '../../scripts/lib/bootstrap-users.js';
import { QA_USERS, seedFictitiousUsers } from '../../scripts/lib/fictitious-users.js';
import { createMemoryAccessStore } from '../../src/server/adapters/memory/memory-access-store.js';
import { createMemoryCredentialStore } from '../../src/server/adapters/memory/memory-credential-store.js';
import { createMemoryAuditStore } from '../../src/server/adapters/memory/memory-audit-store.js';
import { createMemoryTransaction } from '../../src/server/adapters/memory/memory-transaction.js';
import { createAuditTrail } from '../../src/server/core/audit/audit-trail.js';
import { createCurrentUserReader } from '../../src/server/core/auth/current-user.js';
import { verifyPassword } from '../../src/server/core/auth/password.js';
import { sequentialIds } from '../helpers/synthetic.js';

const ADMIN = 'qa.admin@exemplo.test';
const ADMIN2 = 'qa.admin2@exemplo.test';
const NEW = 'qa.pessoa.nova@exemplo.test';
const NOW = new Date('2026-11-18T13:00:00.000Z');

async function setup() {
  const access = createMemoryAccessStore();
  const credentials = createMemoryCredentialStore({ accessStore: access });
  const auditStore = createMemoryAuditStore();
  const password = `Qa-${randomBytes(12).toString('base64url')}`;
  await seedFictitiousUsers({ access, credentials, password, newId: sequentialIds('seed'), users: QA_USERS });
  const secrets = new Map();
  const released = [];
  return {
    access,
    credentials,
    auditStore,
    secrets,
    released,
    idOf: async (login) => (await credentials.findByLogin(login))?.userId ?? null,
    deps: {
      access,
      credentials,
      audit: createAuditTrail({ store: auditStore }),
      transaction: createMemoryTransaction([access, credentials, auditStore]),
      writeSecret: (file, content) => secrets.set(file, content),
      reserveFiles: (files) => ({ release: () => released.push(...files) }),
      newId: sequentialIds('cri'),
      now: () => NOW,
    },
  };
}

const input = (extra = {}) => ({ email: NEW, name: 'Pessoa  Nova ', groups: ['operador', 'DIRETORIA'], file: 'nova.txt', ...extra });
const serverCreates = async (env) =>
  (await env.auditStore.list({ entityType: 'user' })).filter((entry) => entry.context?.origin === 'server-create');

test('CRI-001 sem --confirmar só simula: nada gravado, nenhum arquivo, nenhum aviso', async () => {
  const env = await setup();
  const result = await createUserByServer({ ...env.deps, ...input() });
  assert.deepEqual(result, {
    email: NEW,
    name: 'Pessoa Nova',
    groups: ['OPERADOR', 'DIRETORIA'],
    file: 'nova.txt',
    simulated: true,
    expiresAt: null,
    notified: 2,
  });
  assert.equal(await env.idOf(NEW), null);
  assert.equal(env.secrets.size, 0);
  assert.deepEqual(await serverCreates(env), []);
  assert.deepEqual(await env.credentials.pendingRecoveryNotices(await env.idOf(ADMIN)), []);
});

test('CRI-002 com --confirmar: ativo, perfis, provisória de 24 h só no arquivo, troca obrigatória, trilha e aviso aos ADMIN', async () => {
  const env = await setup();
  const result = await createUserByServer({ ...env.deps, ...input({ email: ` ${NEW.toUpperCase()} `, confirm: true }) });
  assert.equal(result.simulated, false);
  assert.equal(result.expiresAt, '2026-11-19T13:00:00.000Z');
  assert.equal(result.notified, 2);

  const id = await env.idOf(NEW);
  const user = await env.access.getUser(id);
  assert.equal(user.active, true);
  const codes = (await env.access.getProfiles(user.profileIds)).map((profile) => profile.code).sort();
  assert.deepEqual(codes, ['DIRETORIA', 'OPERADOR']);

  const account = await env.credentials.findByLogin(NEW);
  const temporary = /: (\S+)\n$/.exec(env.secrets.get('nova.txt'))[1];
  assert.match(env.secrets.get('nova.txt'), /^Usuário: qa\.pessoa\.nova@exemplo\.test\n/);
  assert.equal(await verifyPassword(temporary, account.passwordHash), true);
  assert.equal(account.mustChangePassword, true);
  assert.equal(account.temporaryPasswordExpiresAt, '2026-11-19T13:00:00.000Z');
  assert.deepEqual(await env.credentials.issuancesFor(id), [], 'nada em password_issuances: ninguém viu a senha na tela');

  const [entry, ...others] = await serverCreates(env);
  assert.equal(others.length, 0);
  assert.equal(entry.operation, 'create');
  assert.equal(entry.entityId, id);
  assert.deepEqual(entry.after, {
    login: NEW,
    nome: 'Pessoa Nova',
    profiles: ['DIRETORIA', 'OPERADOR'],
    active: true,
    createdByServer: true,
  });
  assert.equal(entry.context.exception, 'DA-80');
  // Texto, não expressão regular: a senha aleatória pode começar com "*" ou ter "+" (o teste falhava de vez em quando).
  assert.ok(!JSON.stringify(entry).includes(temporary), 'a senha nunca vai para a trilha');

  for (const admin of [ADMIN, ADMIN2]) {
    const notices = await env.credentials.pendingRecoveryNotices(await env.idOf(admin));
    assert.deepEqual(
      notices.map(({ kind, recoveredLogin, recoveredAt }) => ({ kind, recoveredLogin, recoveredAt })),
      [{ kind: 'usuario-criado', recoveredLogin: NEW, recoveredAt: NOW.toISOString() }],
    );
  }

  assert.deepEqual(await env.credentials.pendingRecoveryNotices(await env.idOf('qa.operador@exemplo.test')), []);
});

test('CRI-003 recusa perfil inexistente, ADMIN, segregação (DA-41), e-mail repetido ou inválido, nome vazio e arquivo existente', async () => {
  const env = await setup();
  const reject = (extra, pattern) => assert.rejects(createUserByServer({ ...env.deps, ...input({ confirm: true, ...extra }) }), pattern);
  await reject({ groups: ['OPERADOR', 'NAOEXISTE'] }, /Perfil inexistente ou inativo: NAOEXISTE/);
  await reject({ groups: ['ADMIN'] }, /Administrador não é criado por este comando/);
  await reject({ email: ADMIN }, /Já existe um usuário/);
  await reject({ email: 'sem-arroba' }, /E-mail inválido/);
  await reject({ name: '   ' }, /Informe o nome/);
  await reject({ name: 'x'.repeat(101) }, /Informe o nome/);
  await reject({ groups: [] }, /Informe --perfis/);
  await assert.rejects(
    createUserByServer({ ...env.deps, ...input({ confirm: true }), fileAvailable: () => false }),
    /já existe: escolha um nome novo/,
  );

  // revisão da E9.1 (M1): um perfil que administra acesso, com qualquer nome, é recusado sozinho (e somado ao APROVADOR, que
  // a segregação também barraria); só ver usuários já basta
  await env.access.insertProfile({ id: 'perfil-x', code: 'GESTAO_USUARIOS', name: 'Gestão de usuários', active: true, version: 1 });
  await env.access.addGrant({ profileId: 'perfil-x', module: 'users', action: 'edit' });
  await reject({ groups: ['GESTAO_USUARIOS'] }, /O perfil GESTAO_USUARIOS administra acesso \(users\)/);
  await reject({ groups: ['APROVADOR', 'GESTAO_USUARIOS'] }, /administra acesso/);
  await env.access.insertProfile({ id: 'perfil-y', code: 'VE_PERFIS', name: 'Vê perfis', active: true, version: 1 });
  await env.access.addGrant({ profileId: 'perfil-y', module: 'access-profiles', action: 'view' });
  await reject({ groups: ['OPERADOR', 'VE_PERFIS'] }, /O perfil VE_PERFIS administra acesso \(access-profiles\)/);

  assert.equal(await env.idOf(NEW), null);
  assert.equal(env.secrets.size, 0);
  assert.deepEqual(await serverCreates(env), []);
});

test('CRI-004 o --renovar aceita quem foi criado pelo comando e ainda não fez o 1º acesso', async () => {
  const env = await setup();
  await createUserByServer({ ...env.deps, ...input({ confirm: true }) });
  const renewed = await renewBootstrapPassword({ ...env.deps, email: NEW, file: 'nova-2.txt' });
  assert.equal(renewed.email, NEW);
  const account = await env.credentials.findByLogin(NEW);
  const temporary = /: (\S+)\n$/.exec(env.secrets.get('nova-2.txt'))[1];
  assert.equal(await verifyPassword(temporary, account.passwordHash), true);
  // quem foi criado pela tela (sem o comando) continua recusado
  await assert.rejects(
    renewBootstrapPassword({ ...env.deps, email: 'qa.operador@exemplo.test', file: 'op.txt' }),
    /não é de uma pessoa criada por comando no servidor/,
  );
});

test('CRI-005 /api/usuarios/me traz o aviso "usuario-criado" a cada administrador até confirmar', async () => {
  const env = await setup();
  await createUserByServer({ ...env.deps, ...input({ confirm: true }) });
  const describe = createCurrentUserReader({
    accessStore: env.access,
    credentials: env.credentials,
    authorizer: { permissionsOf: async () => [] },
  });
  const adminId = await env.idOf(ADMIN);
  const me = await describe(adminId);
  assert.deepEqual(
    me.avisos.map(({ tipo, login, em }) => ({ tipo, login, em })),
    [{ tipo: 'usuario-criado', login: NEW, em: NOW.toISOString() }],
  );
  assert.equal(await env.credentials.markRecoveryNoticeSeen(me.avisos[0].id, adminId, NOW.toISOString()), true);
  assert.deepEqual((await describe(adminId)).avisos, []);
});

test('CRI-006 argumentos: ordem fixa, todos obrigatórios, --confirmar só no fim', () => {
  assert.equal(parseCreateUserArgs(['--recuperar', NEW]), null);
  assert.deepEqual(
    parseCreateUserArgs(['--criar-usuario', NEW, '--nome', 'Pessoa Nova', '--perfis', 'OPERADOR,DIRETORIA', '--arquivo', 'a.txt']),
    {
      email: NEW,
      name: 'Pessoa Nova',
      groups: ['OPERADOR', 'DIRETORIA'],
      file: 'a.txt',
      confirm: false,
    },
  );
  assert.equal(
    parseCreateUserArgs(['--criar-usuario', NEW, '--nome', 'P', '--perfis', 'OPERADOR', '--arquivo', 'a.txt', '--confirmar']).confirm,
    true,
  );
  for (const argv of [
    ['--criar-usuario'],
    ['--criar-usuario', NEW, '--perfis', 'OPERADOR', '--arquivo', 'a.txt'],
    ['--criar-usuario', NEW, '--nome', '--perfis', 'OPERADOR', '--arquivo', 'a.txt'],
    ['--criar-usuario', NEW, '--nome', 'P', '--perfis', 'OPERADOR', '--arquivo'],
    ['--criar-usuario', NEW, '--nome', 'P', '--arquivo', 'a.txt', '--perfis', 'OPERADOR'],
    ['--criar-usuario', NEW, '--nome', 'P', '--perfis', 'OPERADOR', '--arquivo', 'a.txt', '--confirma'],
    ['--criar-usuario', NEW, '--nome', 'P', '--perfis', 'OPERADOR', '--arquivo', 'a.txt', '--confirmar', 'x'],
  ]) {
    assert.throws(() => parseCreateUserArgs(argv), /Uso da criação/, argv.join(' '));
  }
});

test('CRI-007 (revisão, B1) e-mail de usuário criado pela tela e ainda sem senha também é recusado', async () => {
  const env = await setup();
  await env.access.saveUser({ id: 'sem-senha', active: true, profileIds: [] });
  await env.credentials.setCredentials('sem-senha', NEW, null);
  await assert.rejects(createUserByServer({ ...env.deps, ...input() }), /Já existe um usuário/);
});

test('CRI-008 (revisão, B4) falha no banco libera o arquivo reservado; falha ao gravar o arquivo diz que o usuário foi criado', async () => {
  const env = await setup();
  const failing = {
    ...env.deps,
    audit: {
      record: async () => {
        throw new Error('banco fora do ar');
      },
    },
  };
  await assert.rejects(createUserByServer({ ...failing, ...input({ confirm: true }) }), /banco fora do ar/);
  assert.deepEqual(env.released, ['nova.txt']);
  assert.equal(await env.idOf(NEW), null, 'nada ficou gravado');

  const noFile = {
    ...env.deps,
    writeSecret: () => {
      throw Object.assign(new Error('sem permissão'), { code: 'EACCES' });
    },
  };
  await assert.rejects(createUserByServer({ ...noFile, ...input({ confirm: true }) }), (error) => {
    assert.match(error.message, /O USUÁRIO FOI CRIADO/);
    assert.match(error.message, /--renovar qa\.pessoa\.nova@exemplo\.test/);
    return true;
  });
});
