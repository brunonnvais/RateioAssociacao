// Login próprio sobre HTTP (F-01/F-03): cookie HttpOnly/Secure/SameSite=Strict, sessão curta, CSRF por origem,
// falha genérica, limite de tentativas, /api/usuarios/me. Usuário e senha FICTÍCIOS gerados no teste.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { randomBytes } from 'node:crypto';
import { createApp } from '../../src/server/http/app.js';
import { createLogger } from '../../src/server/logger.js';
import { createJwtSessions } from '../../src/server/adapters/auth/jwt-sessions.js';
import { hashPassword } from '../../src/server/core/auth/password.js';
import { createProgressiveDelay } from '../../src/server/core/auth/progressive-delay.js';
import { createAuthenticationService } from '../../src/server/core/auth/authentication-service.js';
import { createCurrentUserReader } from '../../src/server/core/auth/current-user.js';
import { createAuthorizer, unionOfActiveProfiles } from '../../src/server/core/access/authorizer.js';
import { createMemoryAccessStore } from '../../src/server/adapters/memory/memory-access-store.js';
import { createMemoryCredentialStore } from '../../src/server/adapters/memory/memory-credential-store.js';

const secret = randomBytes(32).toString('hex');

async function withAuthServer(run, { clock = () => new Date() } = {}) {
  const accessStore = createMemoryAccessStore();
  await accessStore.insertProfile({
    id: 'p-op',
    systemKey: 'system:operador',
    code: 'OPERADOR',
    name: 'Operador (Facilities)',
    active: true,
    version: 1,
  });
  await accessStore.saveUser({ id: 'u-op', active: true, profileIds: ['p-op'] });
  const credentials = createMemoryCredentialStore({ accessStore });
  const password = `Senha-${randomBytes(9).toString('base64url')}`;
  await credentials.setCredentials('u-op', 'operador.ficticio', await hashPassword(password));
  const sessions = createJwtSessions({ secret, sessionMinutes: 30, maxSessionHours: 10, clock });
  const lines = [];
  const app = createApp({
    logger: createLogger({ sink: (line) => lines.push(line) }),
    auth: {
      service: createAuthenticationService({
        credentials,
        accountLimiter: createProgressiveDelay({ freeAttempts: 5, clock }), // como na composição (E9)
        originLimiter: createProgressiveDelay({ freeAttempts: 30, clock }),
      }),
      sessions,
      sessionState: credentials,
      describeUser: createCurrentUserReader({
        accessStore,
        credentials,
        authorizer: createAuthorizer({ store: accessStore, combineProfiles: unionOfActiveProfiles }),
      }),
    },
  });
  const server = createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const post = (path, body, headers = {}) =>
    fetch(`${base}${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: base, ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  try {
    await run({ base, post, password, accessStore, credentials, sessions, lines });
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

const sessionCookieOf = (response) => response.headers.getSetCookie().find((cookie) => cookie.startsWith('__Host-pulso_session='));
const tokenOf = (cookie) => cookie.split(';')[0].slice('__Host-pulso_session='.length);

test('HTTP-AUTH-TC-001 login certo: 204 e cookie HttpOnly, Secure, SameSite=Strict, Path=/, 30 min; nada no corpo', async () => {
  await withAuthServer(async ({ post, password }) => {
    const response = await post('/api/login', { login: 'operador.ficticio', password });
    assert.equal(response.status, 204);
    const cookie = sessionCookieOf(response);
    assert.ok(cookie, 'cookie de sessão');
    for (const flag of ['HttpOnly', 'Secure', 'SameSite=Strict', 'Path=/', 'Max-Age=1800']) {
      assert.ok(cookie.includes(flag), flag);
    }

    assert.equal(await response.text(), '');
  });
});

test('HTTP-AUTH-TC-002 /api/usuarios/me: 401 sem sessão; 200 com login e perfis ativos; sem senha nem hash', async () => {
  await withAuthServer(async ({ base, post, password }) => {
    assert.equal((await fetch(`${base}/api/usuarios/me`)).status, 401);
    const cookie = sessionCookieOf(await post('/api/login', { login: 'operador.ficticio', password }));
    const me = await fetch(`${base}/api/usuarios/me`, { headers: { cookie: cookie.split(';')[0] } });
    assert.equal(me.status, 200);
    const body = await me.json();
    // permissions: o perfil deste teste não tem permissões gravadas (o seed não é aplicado aqui).
    assert.deepEqual(body, {
      id: 'u-op',
      login: 'operador.ficticio',
      profiles: [{ code: 'OPERADOR', name: 'Operador (Facilities)' }],
      permissions: [],
      senhaProvisoria: null, // E9 (1.1): sem provisória pendente, sem o aviso de quem a gerou
      avisos: [], // E9.0.1 (DA-79): sem senha de administrador recuperada pelo comando
      trocaDeSenha: null, // nada a trocar
    });
    assert.ok(!JSON.stringify(body).includes('scrypt'));
  });
});

test('HTTP-AUTH-TC-003 falha genérica 401 (senha errada e usuário inexistente) sem eco da senha; log sem senha nem login', async () => {
  await withAuthServer(async ({ post, password, lines }) => {
    const wrong = `${password}x`;
    for (const body of [
      { login: 'operador.ficticio', password: wrong },
      { login: 'nao.existe', password },
    ]) {
      const response = await post('/api/login', body);
      assert.equal(response.status, 401);
      const text = await response.text();
      assert.equal(JSON.parse(text).error, 'Usuário ou senha inválidos.');
      assert.ok(!text.includes(wrong) && !text.includes(password));
      assert.equal(sessionCookieOf(response), undefined);
    }

    const log = lines.join('\n');
    assert.ok(!log.includes(password) && !log.includes('operador.ficticio') && !log.includes('nao.existe'));
  });
});

test('HTTP-AUTH-TC-004 CSRF: POST sem Origin/Referer ou de outra origem é recusado (403); corpo não-JSON (415); JSON quebrado (400)', async () => {
  await withAuthServer(async ({ base, post, password }) => {
    const noOrigin = await fetch(`${base}/api/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
    assert.equal(noOrigin.status, 403);
    assert.equal(
      (await post('/api/login', { login: 'operador.ficticio', password }, { origin: 'https://site-malicioso.example' })).status,
      403,
    );
    assert.equal((await post('/api/logout', undefined, { origin: 'https://site-malicioso.example' })).status, 403);
    const form = await fetch(`${base}/api/login`, {
      method: 'POST',
      headers: { origin: base, 'content-type': 'application/x-www-form-urlencoded' },
      body: 'login=a',
    });
    assert.equal(form.status, 415);
    const broken = await fetch(`${base}/api/login`, {
      method: 'POST',
      headers: { origin: base, 'content-type': 'application/json' },
      body: '{"login":',
    });
    assert.equal(broken.status, 400);
  });
});

test('HTTP-AUTH-TC-005 token adulterado, de outro segredo ou expirado não dá sessão', async () => {
  let now = new Date('2026-10-08T12:00:00Z');
  await withAuthServer(
    async ({ base, post, password }) => {
      const token = tokenOf(sessionCookieOf(await post('/api/login', { login: 'operador.ficticio', password })));
      const me = (value) => fetch(`${base}/api/usuarios/me`, { headers: { cookie: `__Host-pulso_session=${value}` } });
      assert.equal((await me(token)).status, 200);
      const [header, , signature] = token.split('.');
      const forged = { sub: 'u-admin', sv: 0, at: 1, iat: 1, exp: 9999999999, iss: 'rateio' };
      const forgedPayload = Buffer.from(JSON.stringify(forged)).toString('base64url');
      assert.equal((await me(`${header}.${forgedPayload}.${signature}`)).status, 401);
      const otherSessions = createJwtSessions({
        secret: randomBytes(32).toString('hex'),
        sessionMinutes: 30,
        maxSessionHours: 10,
        clock: () => now,
      });
      const otherSecret = otherSessions.issue({ userId: 'u-op', sessionVersion: 0 });
      assert.equal((await me(otherSecret)).status, 401);
      now = new Date(now.getTime() + 31 * 60_000);
      assert.equal((await me(token)).status, 401);
    },
    { clock: () => now },
  );
});

test('HTTP-AUTH-TC-006 sessão deslizante: depois de metade da validade, a resposta renova o cookie', async () => {
  let now = new Date('2026-10-08T12:00:00Z');
  await withAuthServer(
    async ({ base, post, password }) => {
      const first = tokenOf(sessionCookieOf(await post('/api/login', { login: 'operador.ficticio', password })));
      const early = await fetch(`${base}/api/usuarios/me`, { headers: { cookie: `__Host-pulso_session=${first}` } });
      assert.equal(sessionCookieOf(early), undefined);
      now = new Date(now.getTime() + 16 * 60_000);
      const late = await fetch(`${base}/api/usuarios/me`, { headers: { cookie: `__Host-pulso_session=${first}` } });
      const renewed = sessionCookieOf(late);
      assert.ok(renewed && tokenOf(renewed) !== first);
    },
    { clock: () => now },
  );
});

test('HTTP-AUTH-TC-007 usuário inativado depois do login perde a sessão na próxima requisição', async () => {
  await withAuthServer(async ({ base, post, password, accessStore }) => {
    const cookie = sessionCookieOf(await post('/api/login', { login: 'operador.ficticio', password })).split(';')[0];
    await accessStore.saveUser({ id: 'u-op', active: false, profileIds: ['p-op'] });
    const me = await fetch(`${base}/api/usuarios/me`, { headers: { cookie } });
    assert.equal(me.status, 401);
    assert.ok(sessionCookieOf(me).includes('Max-Age=0'));
  });
});

test('HTTP-AUTH-TC-008 logout limpa o cookie; limite de tentativas responde 429', async () => {
  await withAuthServer(async ({ post, password }) => {
    const logout = await post('/api/logout');
    assert.equal(logout.status, 204);
    assert.ok(sessionCookieOf(logout).includes('Max-Age=0'));
    for (let i = 0; i < 5; i += 1) {
      assert.equal((await post('/api/login', { login: 'operador.ficticio', password: `${password}x` })).status, 401);
    }

    const blocked = await post('/api/login', { login: 'operador.ficticio', password });
    assert.equal(blocked.status, 429);
  });
});

const meWith = (base, token) => fetch(`${base}/api/usuarios/me`, { headers: { cookie: `__Host-pulso_session=${token}` } });

test('HTTP-AUTH-TC-009 Sair invalida TODAS as sessões do usuário: um token copiado antes deixa de valer', async () => {
  await withAuthServer(async ({ base, post, password }) => {
    const copied = tokenOf(sessionCookieOf(await post('/api/login', { login: 'operador.ficticio', password })));
    const other = tokenOf(sessionCookieOf(await post('/api/login', { login: 'operador.ficticio', password })));
    assert.equal((await meWith(base, copied)).status, 200);
    const logout = await post('/api/logout', undefined, { cookie: `__Host-pulso_session=${other}` });
    assert.equal(logout.status, 204);
    assert.equal((await meWith(base, copied)).status, 401);
    assert.equal((await meWith(base, other)).status, 401);
  });
});

test('HTTP-AUTH-TC-010 renovação só em chamadas de API; duração máxima absoluta de 10 h desde o login', async () => {
  let now = new Date('2026-10-08T08:00:00Z');
  await withAuthServer(
    async ({ base, post, password }) => {
      let token = tokenOf(sessionCookieOf(await post('/api/login', { login: 'operador.ficticio', password })));
      now = new Date(now.getTime() + 20 * 60_000);
      const asset = await fetch(`${base}/health/live`, { headers: { cookie: `__Host-pulso_session=${token}` } });
      assert.equal(sessionCookieOf(asset), undefined, 'arquivo/health não renova a sessão');
      // Renovando pela API a cada 20 min, a sessão vale até 10 h depois do login, nunca além.
      for (let minutes = 20; minutes < 10 * 60; minutes += 20) {
        const response = await meWith(base, token);
        assert.equal(response.status, 200, `${minutes} min`);
        const renewed = sessionCookieOf(response);
        if (renewed) token = tokenOf(renewed);
        now = new Date(now.getTime() + 20 * 60_000);
      }

      assert.equal((await meWith(base, token)).status, 401, 'depois de 10 h do login, mesmo renovada, a sessão termina');
    },
    { clock: () => now },
  );
});

test('HTTP-AUTH-TC-011 usuário inativado: sessão não é renovada nem reconhecida em nenhuma rota', async () => {
  let now = new Date('2026-10-08T12:00:00Z');
  await withAuthServer(
    async ({ base, post, password, accessStore }) => {
      const token = tokenOf(sessionCookieOf(await post('/api/login', { login: 'operador.ficticio', password })));
      await accessStore.saveUser({ id: 'u-op', active: false, profileIds: ['p-op'] });
      now = new Date(now.getTime() + 16 * 60_000);
      const response = await fetch(`${base}/api/qualquer`, { headers: { cookie: `__Host-pulso_session=${token}` } });
      const cookie = sessionCookieOf(response);
      assert.ok(cookie && cookie.includes('Max-Age=0'), 'cookie limpo, não renovado');
    },
    { clock: () => now },
  );
});

test('HTTP-AUTH-TC-012 limite sequencial (E9: espera progressiva): a 5ª errada ainda é 401; a 6ª imediata é 429 com Retry-After de 1 s e a mensagem com a espera; depois dobra', async () => {
  let now = new Date('2026-10-08T12:00:00Z');
  await withAuthServer(
    async ({ post, password }) => {
      const wrong = `${password}x`;
      for (let attempt = 1; attempt <= 5; attempt += 1) {
        assert.equal((await post('/api/login', { login: 'qa.limite', password: wrong })).status, 401, `tentativa ${attempt}`);
      }

      const sixth = await post('/api/login', { login: 'qa.limite', password: wrong });
      assert.equal(sixth.status, 429);
      assert.equal(sixth.headers.get('retry-after'), '1', 'espera de 1 s, não de 15 min');
      assert.equal((await sixth.json()).error, 'Muitas tentativas seguidas. Aguarde 1 segundo e tente novamente.');
      now = new Date(now.getTime() + 1000);
      assert.equal((await post('/api/login', { login: 'qa.limite', password: wrong })).status, 401, 'esperou: avaliada');
      assert.equal((await post('/api/login', { login: 'qa.limite', password: wrong })).headers.get('retry-after'), '2', 'a espera dobra');
      // Outro login da mesma origem segue com o próprio limite.
      assert.equal((await post('/api/login', { login: 'qa.outro', password: wrong })).status, 401);
      // Com a senha certa, depois da espera, entra.
      now = new Date(now.getTime() + 2000);
      assert.equal((await post('/api/login', { login: 'operador.ficticio', password })).status, 204);
    },
    { clock: () => now },
  );
});

test('E9-LOGIN-HTTP-001 o log das falhas e da espera traz o IP de cada máquina (via proxy confiável), nunca o login digitado nem a senha', async () => {
  const now = new Date('2026-11-13T12:00:00Z');
  await withAuthServer(
    async ({ post, password, lines }) => {
      const wrong = `${password}x`;
      const fromA = { 'x-forwarded-for': '10.100.2.71' }; // máquina A (o proxy repassa o IP do cliente)
      const fromB = { 'x-forwarded-for': '10.100.2.72' }; // máquina B
      assert.equal((await post('/api/login', { login: 'operador.ficticio', password: wrong }, fromA)).status, 401);
      assert.equal((await post('/api/login', { login: 'operador.ficticio', password: wrong }, fromB)).status, 401);
      for (let i = 0; i < 4; i += 1) await post('/api/login', { login: 'operador.ficticio', password: wrong }, fromA);
      assert.equal((await post('/api/login', { login: 'operador.ficticio', password }, fromA)).status, 429);
      // A máquina B tem o próprio limite (a origem é confiável): entra com a senha certa.
      assert.equal((await post('/api/login', { login: 'operador.ficticio', password }, fromB)).status, 204);

      const entries = lines.map((line) => JSON.parse(line));
      const refused = entries.filter((entry) => entry.message === 'Login recusado.');
      assert.deepEqual(
        refused.map((entry) => entry.ip),
        ['10.100.2.71', '10.100.2.72', '10.100.2.71', '10.100.2.71', '10.100.2.71', '10.100.2.71'],
      );
      const waiting = entries.find((entry) => entry.message === 'Login em espera por excesso de tentativas.');
      assert.equal(waiting.ip, '10.100.2.71');
      assert.equal(waiting.esperaSegundos, 1);
      const log = lines.join('\n');
      assert.ok(!log.includes(password) && !log.includes('operador.ficticio'), 'sem senha nem login no log');
    },
    { clock: () => now },
  );
});
