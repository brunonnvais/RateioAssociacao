// Perfis de acesso sobre a composição REAL (composition.js), Prisma e MySQL 8.4 (banco descartável pulso_test_*; nunca
// Development). Os perfis do seed; efeito imediato; matriz e trilha na mesma transação; nunca sem administrador sob
// concorrência. Toda mudança vira pedido (em todo ambiente) e só vale depois de aprovada por OUTRO ADMIN (admin2).
// Usuários e dados FICTÍCIOS.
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
import { approveSent } from '../helpers/approval-http.js';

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
  const app = composeApp({
    prisma: database.prisma,
    logger: createLogger({ sink: () => {} }),
    config: {
      environment,
      trustProxy: 'loopback',
      auth: { jwtSecret: randomBytes(32).toString('hex'), sessionMinutes: 30, maxSessionHours: 10, publicOrigin: null },
    },
  });
  const server = createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const sessions = new Map();
  const cookieOf = async (login) => {
    if (!sessions.has(login)) {
      const response = await fetch(`${base}/api/login`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: base },
        body: JSON.stringify({ login, password }),
      });
      assert.equal(response.status, 204, login);
      sessions.set(login, response.headers.getSetCookie()[0].split(';')[0]);
    }

    return sessions.get(login);
  };
  const get = async (path, login) => fetch(`${base}${path}`, { headers: { cookie: await cookieOf(login) } });
  const put = async (path, login, body) =>
    fetch(`${base}${path}`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json', origin: base, cookie: await cookieOf(login) },
      body: JSON.stringify(body),
    });
  /** Decide um pedido como `login` (versão lida na hora). */
  const decideAs = async (login, id) => {
    const { versao } = await (await get(`/api/aprovacoes/${id}`, login)).json();
    return fetch(`${base}/api/aprovacoes/${id}/decisao`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: base, cookie: await cookieOf(login) },
      body: JSON.stringify({ decisao: 'aprovar', versao }),
    });
  };
  const approve = async (sent) => approveSent(base, sent, [await cookieOf('admin2.ficticio')]);
  try {
    await run({ get, put, approve, decideAs });
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

const query = async (sql, ...params) => database.prisma.$queryRawUnsafe(sql, ...params);
const profileId = async (code) => (await query('SELECT `id` FROM `profiles` WHERE `code` = ?', code))[0].id;
const versionOf = async (id) => Number((await query('SELECT `version` AS v FROM `profiles` WHERE `id` = ?', id))[0].v);
const matrixOf = async (code) =>
  (
    await query(
      'SELECT g.`module`, g.`action` FROM `profile_grants` g JOIN `profiles` p ON p.`id` = g.`profile_id` WHERE p.`code` = ? ORDER BY g.`module`, g.`action`',
      code,
    )
  ).map((row) => ({ modulo: row.module, acao: row.action }));

test('PERFIS-IT-050 MySQL: só o ADMIN administra perfis; dar "Usuários × ver" à DIRETORIA vale assim que aprovado (mesma sessão); matriz + trilha juntas', async () => {
  await withApp('test', async ({ get, put, approve }) => {
    assert.equal((await get('/api/perfis', 'admin.ficticio')).status, 200);
    for (const login of ['operador.ficticio', 'aprovador.ficticio', 'financeiro.ficticio', 'diretoria.ficticio']) {
      assert.equal((await get('/api/perfis', login)).status, 403, login);
    }

    assert.equal((await get('/api/usuarios', 'diretoria.ficticio')).status, 403);
    const diretoria = await profileId('DIRETORIA');
    const auditBefore = Number((await query('SELECT COUNT(*) AS n FROM `audit_entries` WHERE `entity_id` = ?', diretoria))[0].n);
    const withUsers = [...(await matrixOf('DIRETORIA')), { modulo: 'users', acao: 'view' }];
    const saved = await put(`/api/perfis/${diretoria}/permissoes`, 'admin.ficticio', { permissoes: withUsers, versao: 1 });
    assert.equal((await get('/api/usuarios', 'diretoria.ficticio')).status, 403); // pedido: ainda não mudou
    const approved = await approve(saved);
    assert.equal(approved.situacao, 'aprovada');
    assert.equal((await get('/api/usuarios', 'diretoria.ficticio')).status, 200); // sem novo login
    assert.equal(Number((await query('SELECT COUNT(*) AS n FROM `audit_entries` WHERE `entity_id` = ?', diretoria))[0].n), auditBefore + 1);
    assert.equal(await versionOf(diretoria), 2);
    const [grant] = await query(
      "SELECT JSON_UNQUOTE(JSON_EXTRACT(`context`, '$.approvedBy')) AS approvedBy, JSON_UNQUOTE(JSON_EXTRACT(`context`, '$.actorLogin')) AS actor FROM `audit_entries` WHERE `entity_id` = ? AND `operation` = 'grant'",
      diretoria,
    );
    assert.deepEqual([grant.actor, grant.approvedBy], ['admin.ficticio', 'admin2.ficticio']);

    await approve(
      await put(`/api/perfis/${diretoria}/permissoes`, 'admin.ficticio', { permissoes: [{ modulo: 'audit', acao: 'view' }], versao: 2 }),
    );
    assert.equal((await get('/api/usuarios', 'diretoria.ficticio')).status, 403);
  });
});

test('PERFIS-IT-052 MySQL produção: a fila vale em todo ambiente — a matriz vira pedido (202) e nada muda até aprovar', async () => {
  await withApp('production', async ({ put }) => {
    const financeiro = await profileId('FINANCEIRO');
    const before = await matrixOf('FINANCEIRO');
    const response = await put(`/api/perfis/${financeiro}/permissoes`, 'admin.ficticio', {
      permissoes: [...before, { modulo: 'audit', acao: 'view' }],
      versao: await versionOf(financeiro),
    });
    assert.equal(response.status, 202);
    assert.deepEqual(await matrixOf('FINANCEIRO'), before); // nada mudou
    const [{ n }] = await query("SELECT COUNT(*) AS n FROM `approval_requests` WHERE `status` = 'pending' AND `entity_id` = ?", financeiro);
    assert.equal(Number(n), 1);
    // Uma pendência por registro, também no banco: o segundo pedido no mesmo perfil espera (409).
    const second = await put(`/api/perfis/${financeiro}/situacao`, 'admin.ficticio', { ativo: false, versao: await versionOf(financeiro) });
    assert.deepEqual([second.status, (await second.json()).codigo], [409, 'pendente']);
  });
});

test('PERFIS-IT-053 MySQL: "Inativação"/"Ativação" é só o nome exibido; as linhas gravadas da trilha não mudam ao ler', async () => {
  await withApp('test', async ({ get, put, approve }) => {
    const operador = await profileId('OPERADOR');
    const version = await versionOf(operador);
    await approve(await put(`/api/perfis/${operador}/situacao`, 'admin.ficticio', { ativo: false, versao: version }));
    await approve(await put(`/api/perfis/${operador}/situacao`, 'admin.ficticio', { ativo: true, versao: version + 1 }));
    const rows = () =>
      query(
        "SELECT `id`, `operation`, CAST(`before` AS CHAR) AS b, CAST(`after` AS CHAR) AS a FROM `audit_entries` WHERE `entity_type` = 'profile' AND `entity_id` = ? ORDER BY `seq`",
        operador,
      );
    const recorded = await rows();
    const history = await (await get(`/api/perfis/${operador}/historico`, 'admin.ficticio')).json();
    assert.deepEqual(
      history.itens.slice(0, 2).map((item) => [item.operacao, item.aprovadoPor]),
      [
        ['Ativação', 'admin2.ficticio'],
        ['Inativação', 'admin2.ficticio'],
      ],
    );
    assert.deepEqual(
      recorded.slice(-2).map((row) => row.operation),
      ['update', 'update'],
    );
    assert.deepEqual(await rows(), recorded); // a leitura não reescreve a trilha
  });
});

// Por último: depois dele, o ADMIN pode ter perdido "editar perfis" (o APROVADOR passa a administrar).
test('PERFIS-IT-051 MySQL: duas aprovações simultâneas não removem juntas os dois últimos perfis administradores', async () => {
  await withApp('test', async ({ put, approve, decideAs }) => {
    // Segundo perfil administrador: o APROVADOR ganha ver+editar perfis.
    const aprovador = await profileId('APROVADOR');
    const admin = await profileId('ADMIN');
    const aprovadorVersion = await versionOf(aprovador);
    const aprovadorAdmin = [
      { modulo: 'access-profiles', acao: 'view' },
      { modulo: 'access-profiles', acao: 'edit' },
    ];
    await approve(
      await put(`/api/perfis/${aprovador}/permissoes`, 'admin.ficticio', { permissoes: aprovadorAdmin, versao: aprovadorVersion }),
    );

    const adminWithoutEdit = (await matrixOf('ADMIN')).filter((item) => !(item.modulo === 'access-profiles' && item.acao === 'edit'));
    // Dois pedidos do admin (perfis diferentes: não se bloqueiam) e as duas aprovações do admin2 AO MESMO TEMPO.
    const one = await (
      await put(`/api/perfis/${admin}/permissoes`, 'admin.ficticio', { permissoes: adminWithoutEdit, versao: await versionOf(admin) })
    ).json();
    const two = await (
      await put(`/api/perfis/${aprovador}/permissoes`, 'admin.ficticio', { permissoes: [], versao: aprovadorVersion + 1 })
    ).json();
    const [first, second] = await Promise.all([decideAs('admin2.ficticio', one.aprovacao), decideAs('admin2.ficticio', two.aprovacao)]);
    const statuses = [first.status, second.status].sort();
    assert.equal(statuses[0], 200);
    // Recusado pela regra do último administrador (400/409) ou, se o pedido que tira o "editar" do ADMIN aplicar primeiro, porque
    // o outro pedido é reexecutado como o admin, que já não edita perfis (403) — a ordem depende de quem chega antes.
    assert.ok([400, 403, 409].includes(statuses[1]), `um dos dois é recusado (${statuses})`);
    const admins = await query(
      "SELECT COUNT(DISTINCT p.`id`) AS n FROM `profiles` p WHERE p.`active` = 1 AND EXISTS (SELECT 1 FROM `profile_grants` g WHERE g.`profile_id` = p.`id` AND g.`module` = 'access-profiles' AND g.`action` = 'view') AND EXISTS (SELECT 1 FROM `profile_grants` g WHERE g.`profile_id` = p.`id` AND g.`module` = 'access-profiles' AND g.`action` = 'edit')",
    );
    assert.ok(Number(admins[0].n) >= 1, 'sempre fica pelo menos um perfil administrando perfis');
  });
});
