// Os 6 usuários fictícios do seed de desenvolvimento (dois ADMIN e um por perfil oficial) entram, recebem o perfil certo em
// /api/usuarios/me e saem — sobre a MESMA composição do servidor (composition.js), Prisma e MySQL 8.4 real. Banco descartável
// ra_test_* (nunca Development); senha gerada no teste (o RA_DEV_USERS_PASSWORD do .env não é usado).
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
    .find((cookie) => cookie.startsWith('__Host-ra_session='))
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
