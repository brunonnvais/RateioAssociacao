// Os 6 usuários fictícios do seed de desenvolvimento (dois ADMIN e um por perfil oficial) entram, recebem o perfil certo em
// /api/usuarios/me e saem — sobre a MESMA composição do servidor (composition.js), Prisma e MySQL 8.4 real. Banco descartável
// pulso_test_* (nunca Development); senha gerada no teste (o PULSO_DEV_USERS_PASSWORD do .env não é usado).
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { randomBytes, randomUUID } from 'node:crypto';
import { createTestDatabase } from '../helpers/test-database.js';
import { createPrismaContext } from '../../src/server/adapters/prisma/prisma-context.js';
import { createPrismaAccessStore } from '../../src/server/adapters/prisma/prisma-access-store.js';
import { createPrismaCredentialStore } from '../../src/server/adapters/prisma/prisma-credential-store.js';
import { composeApp } from '../../src/server/composition.js';
import { createLogger } from '../../src/server/logger.js';
import { INITIAL_GRANTS } from '../../src/server/core/access/seed.js';
import { FICTITIOUS_USERS, seedFictitiousUsers } from '../../scripts/lib/fictitious-users.js';

let database;
let server;
let base;
const password = `Senha-${randomBytes(12).toString('base64url')}`;

before(async () => {
  database = await createTestDatabase();
  const context = createPrismaContext(database.prisma);
  const deps = {
    access: createPrismaAccessStore(context),
    credentials: createPrismaCredentialStore(context),
    password,
    newId: randomUUID,
  };
  await seedFictitiousUsers(deps);
  await seedFictitiousUsers(deps); // idempotente: rodar de novo não duplica usuários nem perfis

  const app = composeApp({
    prisma: database.prisma,
    logger: createLogger({ sink: () => {} }),
    config: {
      environment: 'test',
      trustProxy: 'loopback',
      auth: { jwtSecret: randomBytes(32).toString('hex'), sessionMinutes: 30, maxSessionHours: 10, publicOrigin: null },
    },
  });
  server = createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  await new Promise((resolve) => (server ? server.close(resolve) : resolve()));
  await database?.drop();
});

const sessionCookie = (response) =>
  response.headers
    .getSetCookie()
    .find((cookie) => cookie.startsWith('__Host-pulso_session='))
    ?.split(';')[0];

/** Permissões ("módulo:ação") que o seed dá a cada perfil oficial. */
const permissionsOf = (profile) =>
  INITIAL_GRANTS.filter((grant) => grant.profile === profile)
    .map((grant) => `${grant.module}:${grant.action}`)
    .sort();

test('DEV-USERS-TC-001 o seed é idempotente: 5 perfis oficiais e 6 usuários (dois ADMIN), cada um num perfil', async () => {
  const [profiles] = await database.prisma.$queryRawUnsafe('SELECT COUNT(*) AS n FROM profiles');
  const [users] = await database.prisma.$queryRawUnsafe('SELECT COUNT(*) AS n FROM users');
  const [links] = await database.prisma.$queryRawUnsafe('SELECT COUNT(*) AS n FROM user_profiles');
  const [grants] = await database.prisma.$queryRawUnsafe('SELECT COUNT(*) AS n FROM profile_grants');
  assert.deepEqual([Number(profiles.n), Number(users.n), Number(links.n), Number(grants.n)], [5, 6, 6, INITIAL_GRANTS.length]);
});

for (const { login, profile } of FICTITIOUS_USERS) {
  test(`DEV-USERS-TC-002 ${login}: login, perfil ${profile} em /api/usuarios/me, permissões do seed, logout e sessão encerrada`, async () => {
    const loginResponse = await fetch(`${base}/api/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: base },
      body: JSON.stringify({ login, password }),
    });
    assert.equal(loginResponse.status, 204, 'login');
    const cookie = sessionCookie(loginResponse);
    assert.ok(cookie, 'cookie de sessão');

    const me = await fetch(`${base}/api/usuarios/me`, { headers: { cookie } });
    assert.equal(me.status, 200);
    const body = await me.json();
    assert.equal(body.login, login);
    assert.deepEqual(
      body.profiles.map((item) => item.code),
      [profile],
    );
    assert.equal(JSON.stringify(body).includes(password), false, 'a senha nunca volta na resposta');
    assert.deepEqual([...body.permissions].sort(), permissionsOf(profile));
    assert.equal(body.trocaDeSenha, null); // a senha do seed é definitiva
    assert.equal((await fetch(`${base}/api/usuarios`, { headers: { cookie } })).status, profile === 'ADMIN' ? 200 : 403);

    const logout = await fetch(`${base}/api/logout`, { method: 'POST', headers: { cookie, origin: base } });
    assert.equal(logout.status, 204, 'logout');
    // O logout invalida a sessão no servidor: o mesmo cookie, reapresentado, não vale mais.
    const afterLogout = await fetch(`${base}/api/usuarios/me`, { headers: { cookie } });
    assert.equal(afterLogout.status, 401);
  });
}

test('DEV-USERS-TC-003 banco já semeado sem uma permissão inicial: o seed (só dev/teste) acrescenta a que falta, sem duplicar', async () => {
  const other = await createTestDatabase();
  try {
    const context = createPrismaContext(other.prisma);
    const access = createPrismaAccessStore(context);
    const credentials = createPrismaCredentialStore(context);
    await seedFictitiousUsers({ access, credentials, password, newId: randomUUID });
    const diretoria = (await access.listProfiles()).find((item) => item.code === 'DIRETORIA');
    await access.removeGrant({ profileId: diretoria.id, module: 'audit', action: 'view' });
    assert.equal((await access.listGrants()).length, INITIAL_GRANTS.length - 1);

    const lines = [];
    await seedFictitiousUsers({ access, credentials, password, newId: randomUUID, log: (line) => lines.push(line) });
    assert.equal((await access.listGrants()).length, INITIAL_GRANTS.length);
    assert.ok(lines.some((line) => line.includes('DIRETORIA × audit × view')));
    assert.ok(!lines.join('\n').includes(password), 'o log do seed nunca mostra a senha');
  } finally {
    await other.drop();
  }
});

test('DEV-USERS-TC-004 banco de dev antigo (semeado na E0, sem aprovador/financeiro/diretoria): a semente completa a matriz E0+E1+E2 e os 6 usuários', async () => {
  const old = await createTestDatabase();
  try {
    const context = createPrismaContext(old.prisma);
    const deps = {
      access: createPrismaAccessStore(context),
      credentials: createPrismaCredentialStore(context),
      password,
      newId: randomUUID,
    };
    await seedFictitiousUsers(deps);
    // Como estava o banco de dev do QA: só as permissões da E0 e sem os três usuários criados depois.
    const E0 = new Set(['access-profiles', 'users', 'approvals-access', 'audit']);
    const modules = [...new Set(INITIAL_GRANTS.map((grant) => grant.module))].filter((module) => !E0.has(module));
    await old.prisma.$executeRawUnsafe(`DELETE FROM profile_grants WHERE module IN (${modules.map(() => '?').join(',')})`, ...modules);
    const late = ['aprovador.ficticio', 'financeiro.ficticio', 'diretoria.ficticio'];
    const ids = (await old.prisma.$queryRawUnsafe(`SELECT id FROM users WHERE login IN (?, ?, ?)`, ...late)).map((row) => row.id);
    await old.prisma.$executeRawUnsafe(`DELETE FROM user_profiles WHERE user_id IN (?, ?, ?)`, ...ids);
    await old.prisma.$executeRawUnsafe(`DELETE FROM users WHERE id IN (?, ?, ?)`, ...ids);

    const lines = [];
    await seedFictitiousUsers({ ...deps, log: (line) => lines.push(line) });

    const rows = await old.prisma.$queryRawUnsafe(
      'SELECT p.code, g.module, g.action FROM profile_grants g JOIN profiles p ON p.id = g.profile_id',
    );
    for (const profile of ['ADMIN', 'OPERADOR', 'APROVADOR', 'FINANCEIRO', 'DIRETORIA']) {
      const got = rows
        .filter((row) => row.code === profile)
        .map((row) => `${row.module}:${row.action}`)
        .sort();
      assert.deepEqual(got, permissionsOf(profile), `matriz do ${profile}`);
    }

    const users = await old.prisma.$queryRawUnsafe(
      'SELECT u.login, p.code FROM users u JOIN user_profiles up ON up.user_id = u.id JOIN profiles p ON p.id = up.profile_id',
    );
    assert.deepEqual(
      users.map((row) => `${row.login}:${row.code}`).sort(),
      FICTITIOUS_USERS.map((user) => `${user.login}:${user.profile}`).sort(),
    );
    assert.ok(lines.some((line) => line.startsWith('Matriz conferida:')));
  } finally {
    await old.drop();
  }
});

test('E9-LOGIN-IT-001 composição real: PULSO_LOGIN_LIMITE_POR_IP=0 desliga o limite por IP; o padrão (30) faz esperar 1 s, sem bloqueio de 15 min', async () => {
  const lines = [];
  const startWith = async (loginLimitPerIp) => {
    const app = composeApp({
      prisma: database.prisma,
      logger: createLogger({ sink: (line) => lines.push(line) }),
      config: {
        environment: 'test',
        trustProxy: 'loopback',
        auth: { jwtSecret: randomBytes(32).toString('hex'), sessionMinutes: 30, maxSessionHours: 10, publicOrigin: null, loginLimitPerIp },
      },
    });
    const instance = createServer(app);
    await new Promise((resolve) => instance.listen(0, '127.0.0.1', resolve));
    const url = `http://127.0.0.1:${instance.address().port}`;
    const post = (body) =>
      fetch(`${url}/api/login`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: url },
        body: JSON.stringify(body),
      });
    return { post, close: () => new Promise((resolve) => instance.close(resolve)) };
  };
  const { login } = FICTITIOUS_USERS[0];

  for (const [limit, expected] of [
    [0, 204], // desligado: 30 falhas no mesmo IP não fazem ninguém esperar
    [undefined, 429], // padrão (30): depois de 30 falhas, a próxima tentativa do IP espera 1 s
  ]) {
    const instance = await startWith(limit);
    try {
      for (let n = 0; n < 30; n += 1) {
        assert.equal((await instance.post({ login: `nao.existe${n}`, password: `${password}x` })).status, 401);
      }

      const response = await instance.post({ login, password });
      assert.equal(response.status, expected, `limite ${limit}`);
      if (expected === 429) assert.equal(response.headers.get('retry-after'), '1');
    } finally {
      await instance.close();
    }
  }

  assert.ok(lines.filter((line) => line.includes('"Login recusado."')).every((line) => JSON.parse(line).ip === '127.0.0.1'));
});
