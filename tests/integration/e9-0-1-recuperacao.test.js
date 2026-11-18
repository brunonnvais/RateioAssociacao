// E9.0.1 (DA-79): a recuperação da senha de um administrador no MySQL 8.4 real (banco descartável pulso_test_*), com os
// repositórios Prisma e a API: a senha esquecida deixa de valer, a provisória entra com troca obrigatória, a trilha registra
// sem a senha, nada vai para password_issuances, e o aviso aparece em /api/usuarios/me até a pessoa confirmar (uma vez, só o
// seu). Usuários de QA fictícios (@exemplo.test).
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { randomBytes, randomUUID } from 'node:crypto';
import { createTestDatabase } from '../helpers/test-database.js';
import { createPrismaContext } from '../../src/server/adapters/prisma/prisma-context.js';
import { createPrismaAccessStore } from '../../src/server/adapters/prisma/prisma-access-store.js';
import { createPrismaCredentialStore } from '../../src/server/adapters/prisma/prisma-credential-store.js';
import { createPrismaAuditStore } from '../../src/server/adapters/prisma/prisma-audit-store.js';
import { createAuditTrail } from '../../src/server/core/audit/audit-trail.js';
import { composeApp } from '../../src/server/composition.js';
import { createLogger } from '../../src/server/logger.js';
import { QA_USERS, seedFictitiousUsers } from '../../scripts/lib/fictitious-users.js';
import { createUserByServer, recoverAdminPassword } from '../../scripts/lib/bootstrap-users.js';
import { loginCookie } from '../helpers/approval-http.js';

const ADMIN = 'qa.admin@exemplo.test';
const ADMIN2 = 'qa.admin2@exemplo.test';
let database;
let server;
let base;
let stores;
const password = `Qa-${randomBytes(12).toString('base64url')}`;
const logLines = [];

before(async () => {
  database = await createTestDatabase();
  const context = createPrismaContext(database.prisma);
  stores = {
    access: createPrismaAccessStore(context),
    credentials: createPrismaCredentialStore(context),
    audit: createAuditTrail({ store: createPrismaAuditStore(context) }),
    transaction: context.transaction,
  };
  await seedFictitiousUsers({ access: stores.access, credentials: stores.credentials, password, newId: randomUUID, users: QA_USERS });
  const app = composeApp({
    prisma: database.prisma,
    logger: createLogger({ sink: (line) => logLines.push(line) }),
    config: {
      environment: 'production',
      trustProxy: 'loopback',
      auth: { jwtSecret: randomBytes(32).toString('hex'), sessionMinutes: 30, maxSessionHours: 10, publicOrigin: null },
    },
  });
  server = createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  if (server) await new Promise((resolve) => server.close(resolve));
  await database?.drop();
});

const me = async (cookie) => (await fetch(`${base}/api/usuarios/me`, { headers: { cookie } })).json();
const seen = (cookie, id) =>
  fetch(`${base}/api/avisos/recuperacao/${encodeURIComponent(id)}/visto`, { method: 'POST', headers: { origin: base, cookie } });
const loginStatus = async (login, secret) =>
  (
    await fetch(`${base}/api/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: base },
      body: JSON.stringify({ login, password: secret }),
    })
  ).status;

test('E9.0.1-REC-INT-001 MySQL + API: recuperação, troca obrigatória, trilha sem a senha, aviso único a cada administrador', async () => {
  const oldSession = await loginCookie(base, ADMIN, password);
  const admin2Session = await loginCookie(base, ADMIN2, password);
  const secrets = new Map();

  const result = await recoverAdminPassword({
    ...stores,
    email: ADMIN,
    file: 'recuperacao.txt',
    confirm: true,
    writeSecret: (file, content) => secrets.set(file, content),
  });
  assert.equal(result.notified, 2);
  const temporary = /: (\S+)\n$/.exec(secrets.get('recuperacao.txt'))[1];

  // a sessão aberta antes caiu; a senha esquecida não entra mais; a provisória entra com troca obrigatória
  assert.equal((await fetch(`${base}/api/usuarios/me`, { headers: { cookie: oldSession } })).status, 401);
  assert.equal(await loginStatus(ADMIN, password), 401);
  const newSession = await loginCookie(base, ADMIN, temporary);
  const recovered = await me(newSession);
  assert.ok(recovered.trocaDeSenha, 'troca de senha obrigatória');

  // trilha: uma linha server-recovery, sem a senha; nada em password_issuances
  const trail = await database.prisma.$queryRawUnsafe(
    "SELECT `before`, `after`, context FROM audit_entries WHERE JSON_UNQUOTE(JSON_EXTRACT(context, '$.origin')) = 'server-recovery'",
  );
  assert.equal(trail.length, 1);
  assert.equal(JSON.stringify(trail[0]).includes(temporary), false);
  assert.equal(Number((await database.prisma.$queryRawUnsafe('SELECT COUNT(*) AS n FROM password_issuances'))[0].n), 0);

  // aviso: o outro administrador vê, confirma uma vez, e não vê mais; o aviso de outra pessoa não é dele
  const [notice] = (await me(admin2Session)).avisos;
  assert.equal(notice.tipo, 'senha-recuperada');
  assert.equal(notice.login, ADMIN);
  const [ownNotice] = recovered.avisos;
  // revisão (B3): POST de outra origem é recusado (403); com a troca de senha pendente, a confirmação também (403)
  const foreign = await fetch(`${base}/api/avisos/recuperacao/${encodeURIComponent(notice.id)}/visto`, {
    method: 'POST',
    headers: { origin: 'https://outro-site.example', cookie: admin2Session },
  });
  assert.equal(foreign.status, 403);
  assert.equal((await seen(newSession, ownNotice.id)).status, 403, 'troca de senha pendente: só a troca, /me e sair');
  assert.equal((await seen(admin2Session, ownNotice.id)).status, 404);
  assert.equal((await seen(admin2Session, notice.id)).status, 204);
  assert.equal((await seen(admin2Session, notice.id)).status, 404);
  assert.deepEqual((await me(admin2Session)).avisos, []);

  // sem sessão: 401; os outros perfis não recebem aviso
  assert.equal(
    (await fetch(`${base}/api/avisos/recuperacao/${notice.id}/visto`, { method: 'POST', headers: { origin: base } })).status,
    401,
  );
  const operator = await loginCookie(base, 'qa.operador@exemplo.test', password);
  assert.deepEqual((await me(operator)).avisos, []);

  // o log nunca leva a senha nem o login de quem foi recuperado
  const log = logLines.join('\n');
  assert.equal(log.includes(temporary), false);
});

test('E9.1-CRI-INT-001 MySQL + API: usuário criado pelo comando do servidor entra com a provisória, troca obrigatória, aviso "usuario-criado"', async () => {
  const admin2Session = await loginCookie(base, ADMIN2, password);
  const secrets = new Map();
  const login = 'qa.criado.servidor@exemplo.test';
  const result = await createUserByServer({
    ...stores,
    email: login,
    name: 'Pessoa Fictícia',
    groups: ['OPERADOR', 'DIRETORIA'],
    file: 'criado.txt',
    confirm: true,
    writeSecret: (file, content) => secrets.set(file, content),
  });
  assert.equal(result.simulated, false);
  const temporary = /: (\S+)\n$/.exec(secrets.get('criado.txt'))[1];

  const session = await loginCookie(base, login, temporary);
  const created = await me(session);
  assert.ok(created.trocaDeSenha, 'troca de senha obrigatória');

  const trail = await database.prisma.$queryRawUnsafe(
    "SELECT `after`, context FROM audit_entries WHERE JSON_UNQUOTE(JSON_EXTRACT(context, '$.origin')) = 'server-create'",
  );
  assert.equal(trail.length, 1);
  assert.equal(JSON.stringify(trail[0]).includes(temporary), false);
  assert.equal(Number((await database.prisma.$queryRawUnsafe('SELECT COUNT(*) AS n FROM password_issuances'))[0].n), 0);

  const notice = (await me(admin2Session)).avisos.find((item) => item.tipo === 'usuario-criado');
  assert.equal(notice.login, login);
  assert.equal((await seen(admin2Session, notice.id)).status, 204);
  assert.equal(
    (await me(admin2Session)).avisos.some((item) => item.id === notice.id),
    false,
  );
  assert.equal(logLines.join('\n').includes(temporary), false);
});
