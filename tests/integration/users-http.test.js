// Usuários e senha sobre a composição REAL (composition.js), Prisma e MySQL 8.4 (banco descartável pulso_test_*; nunca
// Development). Criar pela fila (o criador não aprova) → nasce sem senha → outro ADMIN gera a senha provisória (DA-39),
// mostrada uma vez e nunca gravada em claro nem na trilha → 1º acesso com troca obrigatória → inativar derruba a sessão.
// Sem envio de e-mail (DA-29) nem ferramentas de desenvolvimento (/api/dev/*). E-mails e senhas FICTÍCIOS.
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
import { seedFictitiousUsers } from '../../scripts/lib/fictitious-users.js';

let database;
const password = `Senha-${randomBytes(12).toString('base64url')}`;

before(async () => {
  database = await createTestDatabase();
  const context = createPrismaContext(database.prisma);
  await seedFictitiousUsers({
    access: createPrismaAccessStore(context),
    credentials: createPrismaCredentialStore(context),
    password,
    newId: randomUUID,
  });
});

after(async () => {
  await database?.drop();
});

async function withApp(environment, run) {
  const lines = [];
  const app = composeApp({
    prisma: database.prisma,
    logger: createLogger({ sink: (line) => lines.push(line) }),
    config: {
      environment,
      trustProxy: 'loopback',
      auth: { jwtSecret: randomBytes(32).toString('hex'), sessionMinutes: 30, maxSessionHours: 10, publicOrigin: null },
    },
  });
  const server = createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const login = async (user, secret = password) => {
    const response = await fetch(`${base}/api/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: base },
      body: JSON.stringify({ login: user, password: secret }),
    });
    return {
      status: response.status,
      cookie: response.headers.getSetCookie()[0]?.split(';')[0] ?? null,
      body: response.status === 204 ? null : await response.json(),
    };
  };
  const call = (cookie, method, path, body) =>
    fetch(`${base}${path}`, {
      method,
      headers: { 'content-type': 'application/json', origin: base, ...(cookie ? { cookie } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  const decide = async (cookie, id) => {
    const { versao } = await (await call(cookie, 'GET', `/api/aprovacoes/${id}`)).json();
    return call(cookie, 'POST', `/api/aprovacoes/${id}/decisao`, { decisao: 'aprovar', versao });
  };
  try {
    await run({ login, call, decide, lines });
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

const query = async (sql, ...params) => database.prisma.$queryRawUnsafe(sql, ...params);

test('USR-IT-050 MySQL: criar pela fila (o criador não aprova) → sem senha → outro ADMIN gera a provisória (DA-39) → 1º acesso obriga a troca → inativar', async () => {
  await withApp('test', async ({ login, call, decide, lines }) => {
    const admin = (await login('admin.ficticio')).cookie;
    const admin2 = (await login('admin2.ficticio')).cookie;
    const profiles = (await (await call(admin, 'GET', '/api/usuarios/perfis')).json()).itens;
    const sent = await call(admin, 'POST', '/api/usuarios', {
      email: 'Integracao@Empresa.Example',
      perfis: [profiles.find((p) => p.codigo === 'OPERADOR').id],
    });
    assert.equal(sent.status, 202);
    const { aprovacao } = await sent.json();
    assert.equal((await decide(admin, aprovacao)).status, 403); // quem criou não aprova
    assert.equal((await decide(admin2, aprovacao)).status, 200);

    // Aprovado: o usuário existe com o login, SEM senha, e não entra.
    const [created] = await query(
      'SELECT `id`, `password_hash` AS h, `must_change_password` AS m, `active` AS a FROM `users` WHERE `login` = ?',
      'integracao@empresa.example',
    );
    assert.deepEqual([created.h, Number(created.m), Number(created.a)], [null, 0, 1]);
    assert.equal((await login('integracao@empresa.example', '')).status, 401);
    const detail = await (await call(admin, 'GET', `/api/usuarios/${created.id}`)).json();
    assert.deepEqual([detail.senha, detail.podeGerarSenha], ['sem-senha', true]);

    // DA-39: outro ADMIN gera a provisória; ninguém gera para si mesmo.
    const self = await call(
      admin2,
      'POST',
      `/api/usuarios/${(await query('SELECT `id` FROM `users` WHERE `login` = ?', 'admin2.ficticio'))[0].id}/senha-provisoria`,
      { senhaAtual: password },
    );
    assert.deepEqual([self.status, (await self.json()).codigo], [400, 'self-issue']);
    // E9 (1.1): com a senha de quem gera errada, nada é gerado nem entra no histórico.
    const wrong = await call(admin2, 'POST', `/api/usuarios/${created.id}/senha-provisoria`, { senhaAtual: 'nao-e-a-senha' });
    assert.deepEqual([wrong.status, (await wrong.json()).codigo], [400, 'wrong-password']);
    assert.equal((await query('SELECT COUNT(*) AS n FROM `password_issuances` WHERE `user_id` = ?', created.id))[0].n, 0n);
    const issuedAt = Date.now();
    const issued = await call(admin2, 'POST', `/api/usuarios/${created.id}/senha-provisoria`, { senhaAtual: password });
    assert.equal(issued.status, 200);
    const { email, senhaProvisoria: temporary, validade } = await issued.json();
    assert.equal(email, 'integracao@empresa.example');
    const [row] = await query(
      'SELECT `password_hash` AS h, `must_change_password` AS m, `temporary_password_expires_at` AS e FROM `users` WHERE `id` = ?',
      created.id,
    );
    assert.equal(Number(row.m), 1);
    assert.equal(row.e.toISOString(), validade);
    const hours = (row.e.getTime() - issuedAt) / 3_600_000;
    assert.ok(hours > 23.9 && hours <= 24.01, `validade de 24 h (${hours})`);
    assert.ok(row.h.startsWith('scrypt$') && !row.h.includes(temporary)); // só o hash vai para o banco
    // A senha provisória não está na trilha, nos pedidos nem no log.
    assert.ok(!JSON.stringify(await query('SELECT `before`, `after`, `context` FROM `audit_entries`')).includes(temporary));
    assert.ok(!JSON.stringify(await query('SELECT * FROM `approval_requests`')).includes(temporary));
    assert.ok(!lines.join('\n').includes(temporary));
    const [trail] = await query(
      "SELECT JSON_UNQUOTE(JSON_EXTRACT(`context`, '$.actorLogin')) AS actor, JSON_UNQUOTE(JSON_EXTRACT(`context`, '$.exception')) AS exception FROM `audit_entries` WHERE `entity_id` = ? AND JSON_EXTRACT(`context`, '$.origin') = 'issue-temporary-password'",
      created.id,
    );
    assert.deepEqual([trail.actor, trail.exception], ['admin2.ficticio', 'DA-39']);
    // E9 (1.1): a geração entra no histórico (quem gerou e quando), no MySQL.
    const history = await query(
      'SELECT u.`login` AS por, p.`issued_at` AS em FROM `password_issuances` p JOIN `users` u ON u.`id` = p.`issued_by` WHERE p.`user_id` = ?',
      created.id,
    );
    assert.deepEqual(
      history.map((h) => h.por),
      ['admin2.ficticio'],
    );
    assert.ok(Math.abs(history[0].em.getTime() - issuedAt) < 60_000);

    // 1º acesso: só troca de senha; depois navega.
    const first = await login('integracao@empresa.example', temporary);
    assert.equal(first.status, 204);
    const blocked = await call(first.cookie, 'GET', '/api/aprovacoes/minhas');
    assert.equal(blocked.status, 403);
    assert.equal((await blocked.json()).codigo, 'troca-de-senha');
    const changed = await call(first.cookie, 'POST', '/api/senha', { senhaAtual: temporary, novaSenha: 'Acesso-Novo-2026!' });
    assert.equal(changed.status, 204);
    const fresh = changed.headers.getSetCookie()[0].split(';')[0];
    assert.equal((await call(fresh, 'GET', '/api/aprovacoes/minhas')).status, 200);
    assert.equal((await call(first.cookie, 'GET', '/api/usuarios/me')).status, 401); // a sessão antiga caiu
    const [after] = await query(
      'SELECT `must_change_password` AS m, `temporary_password_expires_at` AS e, JSON_LENGTH(`password_history`) AS h FROM `users` WHERE `id` = ?',
      created.id,
    );
    assert.deepEqual([Number(after.m), after.e, Number(after.h)], [0, null, 1]); // histórico = a provisória
    assert.equal((await login('integracao@empresa.example', temporary)).status, 401);

    // Inativar: aprovado, a sessão cai na próxima requisição.
    const off = await call(admin, 'PUT', `/api/usuarios/${created.id}/situacao`, { ativo: false });
    assert.equal(off.status, 202);
    assert.equal((await call(fresh, 'GET', '/api/usuarios/me')).status, 200);
    assert.equal((await decide(admin2, (await off.json()).aprovacao)).status, 200);
    assert.equal((await call(fresh, 'GET', '/api/usuarios/me')).status, 401);
    assert.equal((await login('integracao@empresa.example', 'Acesso-Novo-2026!')).status, 401);
    const inactive = await call(admin, 'POST', `/api/usuarios/${created.id}/senha-provisoria`, { senhaAtual: password });
    assert.deepEqual([inactive.status, (await inactive.json()).codigo], [400, 'inactive-user']);
  });
});

test('USR-IT-051 MySQL produção: sem /api/dev/* nem "esqueci a senha" (404/405); criar usuário vira pedido (202) como em teste', async () => {
  await withApp('production', async ({ login, call }) => {
    const admin = (await login('admin.ficticio')).cookie;
    assert.equal((await call(admin, 'GET', '/api/dev/caixa-de-saida')).status, 404);
    assert.equal((await call(admin, 'PUT', '/api/dev/relogio', { dias: 91 })).status, 405); // escrita em rota inexistente
    assert.equal((await call(null, 'POST', '/api/senha/esqueci', { email: 'admin.ficticio' })).status, 405);
    const me = await (await call(admin, 'GET', '/api/usuarios/me')).json();
    assert.ok(me.permissions.includes('users:create'));
    assert.ok(!me.permissions.some((permission) => permission.startsWith('dev-tools:')));
    const profiles = (await (await call(admin, 'GET', '/api/usuarios/perfis')).json()).itens;
    const sent = await call(admin, 'POST', '/api/usuarios', { email: 'producao@empresa.example', perfis: [profiles[0].id] });
    assert.equal(sent.status, 202);
    assert.equal(Number((await query('SELECT COUNT(*) AS n FROM `users` WHERE `login` = ?', 'producao@empresa.example'))[0].n), 0);
  });
});

test('USR-IT-052 MySQL, revisão da E0 (A1): users.password_issued_by grava quem gerou a provisória; essa pessoa nunca decide os pedidos dele', async () => {
  await withApp('test', async ({ login, call, decide }) => {
    const admin = (await login('admin.ficticio')).cookie;
    const admin2 = (await login('admin2.ficticio')).cookie;
    const [{ id: adminId }] = await query('SELECT `id` FROM `users` WHERE `login` = ?', 'admin.ficticio');
    const profiles = (await (await call(admin, 'GET', '/api/usuarios/perfis')).json()).itens;
    const sent = await call(admin, 'POST', '/api/usuarios', {
      email: 'novo.admin@empresa.example',
      perfis: [profiles.find((p) => p.codigo === 'ADMIN').id],
    });
    assert.equal((await decide(admin2, (await sent.json()).aprovacao)).status, 200);
    const [created] = await query(
      'SELECT `id`, `password_issued_by` AS issuer FROM `users` WHERE `login` = ?',
      'novo.admin@empresa.example',
    );
    assert.equal(created.issuer, null); // sem senha ainda

    const issued = await call(admin, 'POST', `/api/usuarios/${created.id}/senha-provisoria`, { senhaAtual: password });
    const temporary = (await issued.json()).senhaProvisoria;
    assert.equal((await query('SELECT `password_issued_by` AS issuer FROM `users` WHERE `id` = ?', created.id))[0].issuer, adminId);
    const first = await login('novo.admin@empresa.example', temporary);
    const changed = await call(first.cookie, 'POST', '/api/senha', { senhaAtual: temporary, novaSenha: 'Novo-Admin-2026!' });
    assert.equal(changed.status, 204);
    const novo = changed.headers.getSetCookie().at(-1).split(';')[0];
    // A troca pela própria pessoa não apaga quem gerou a provisória.
    assert.equal((await query('SELECT `password_issued_by` AS issuer FROM `users` WHERE `id` = ?', created.id))[0].issuer, adminId);

    // Pedido do admin: o novo admin não o vê para decidir e a decisão é recusada (403 com o motivo); o admin2 decide.
    const [financeiro] = await query("SELECT `id` FROM `profiles` WHERE `code` = 'FINANCEIRO'");
    const [operador] = await query("SELECT `id` FROM `users` WHERE `login` = 'operador.ficticio'");
    const request = await call(admin, 'PUT', `/api/perfis/${financeiro.id}/pessoas`, { usuario: operador.id, incluir: true });
    assert.equal(request.status, 202);
    const { aprovacao } = await request.json();
    assert.equal((await (await call(novo, 'GET', '/api/aprovacoes/decidir')).json()).total, 0);
    const denied = await call(novo, 'POST', `/api/aprovacoes/${aprovacao}/decisao`, { decisao: 'aprovar', versao: 1 });
    assert.equal(denied.status, 403);
    assert.match((await denied.json()).error, /senha provisória do seu usuário foi gerada por quem fez este pedido/);
    assert.equal((await decide(admin2, aprovacao)).status, 200);
    // Pedido do admin2: o novo admin decide normalmente.
    const other = await call(admin2, 'PUT', `/api/perfis/${financeiro.id}/pessoas`, { usuario: operador.id, incluir: false });
    assert.equal((await decide(novo, (await other.json()).aprovacao)).status, 200);
  });
});

test('USR-IT-053 MySQL, revisão da E0 (M1): nunca menos de dois aprovadores de acesso ativos (400 min-approvers, nada vai para a fila)', async () => {
  await withApp('test', async ({ login, call, decide }) => {
    const admin = (await login('admin.ficticio')).cookie;
    const admin2 = (await login('admin2.ficticio')).cookie;
    const [adminProfile] = await query("SELECT `id`, `version` FROM `profiles` WHERE `code` = 'ADMIN'");
    const approvers = async () =>
      Number(
        (
          await query(
            "SELECT COUNT(DISTINCT u.`id`) AS n FROM `users` u JOIN `user_profiles` up ON up.`user_id` = u.`id` JOIN `profiles` p ON p.`id` = up.`profile_id` JOIN `profile_grants` g ON g.`profile_id` = p.`id` WHERE u.`active` = 1 AND p.`active` = 1 AND g.`module` = 'approvals-access' AND g.`action` = 'approve'",
          )
        )[0].n,
      );
    assert.equal(await approvers(), 3); // admin, admin2 e o novo admin do teste anterior
    const pending = async () => Number((await query("SELECT COUNT(*) AS n FROM `approval_requests` WHERE `status` = 'pending'"))[0].n);
    const before = await pending();

    // Tirar "aprovar" do ADMIN deixaria zero aprovadores.
    const matrix = (
      await query(
        "SELECT `module`, `action` FROM `profile_grants` WHERE `profile_id` = ? AND `module` <> 'approvals-access'",
        adminProfile.id,
      )
    ).map((row) => ({ modulo: row.module, acao: row.action }));
    const revoke = await call(admin, 'PUT', `/api/perfis/${adminProfile.id}/permissoes`, {
      permissoes: matrix,
      versao: adminProfile.version,
    });
    assert.deepEqual([revoke.status, (await revoke.json()).codigo], [400, 'min-approvers']);

    // Inativar o novo admin: sobram dois → vira pedido e é aplicado.
    const [novo] = await query("SELECT `id` FROM `users` WHERE `login` = 'novo.admin@empresa.example'");
    const off = await call(admin, 'PUT', `/api/usuarios/${novo.id}/situacao`, { ativo: false });
    assert.equal(off.status, 202);
    assert.equal((await decide(admin2, (await off.json()).aprovacao)).status, 200);
    assert.equal(await approvers(), 2);
    // Agora inativar o admin2 deixaria um só: recusado na hora, sem pedido.
    const [second] = await query("SELECT `id` FROM `users` WHERE `login` = 'admin2.ficticio'");
    const refused = await call(admin, 'PUT', `/api/usuarios/${second.id}/situacao`, { ativo: false });
    const body = await refused.json();
    assert.deepEqual([refused.status, body.codigo], [400, 'min-approvers']);
    assert.match(body.error, /Pelo menos 2 pessoas ativas precisam poder aprovar/);

    // QA da E0 (passo 6): tirar o admin2 do ADMIN quando ele TEM outro perfil (DIRETORIA, que não aprova). A regra "pelo
    // menos um perfil" não se aplica; quem recusa é a dos dois aprovadores — pela mesma API da tela "Pessoas no perfil".
    const [diretoria] = await query("SELECT `id` FROM `profiles` WHERE `code` = 'DIRETORIA'");
    await query('INSERT INTO `user_profiles` (`user_id`, `profile_id`) VALUES (?, ?)', second.id, diretoria.id);
    const removal = await call(admin, 'PUT', `/api/perfis/${adminProfile.id}/pessoas`, { usuario: second.id, incluir: false });
    const removalBody = await removal.json();
    assert.deepEqual([removal.status, removalBody.codigo], [400, 'min-approvers']);
    assert.match(removalBody.error, /Pelo menos 2 pessoas ativas precisam poder aprovar/);
    assert.equal(await pending(), before);
  });
});
