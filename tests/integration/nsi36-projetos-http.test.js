// NSI-36 (PROJETOS/GEP) sobre a composição REAL (composition.js), Prisma e MySQL 8.4 (banco descartável pulso_test_*;
// nunca Development). Nenhum perfil oficial tem o módulo (aguardando Pedro, GEP-4): o teste dá "Projetos × ver/criar/
// editar" ao OPERADOR pelo caminho de sempre (pedido do ADMIN, aprovado por OUTRO ADMIN). Usuários e dados FICTÍCIOS.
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
let server;
let base;
const password = `Senha-${randomBytes(12).toString('base64url')}`;
const sessions = new Map();

before(async () => {
  database = await createTestDatabase();
  const context = createPrismaContext(database.prisma);
  await seedFictitiousUsers({
    access: createPrismaAccessStore(context),
    credentials: createPrismaCredentialStore(context),
    password,
    newId: randomUUID,
  });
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
  if (server) await new Promise((resolve) => server.close(resolve));
  await database?.drop();
});

async function cookieOf(login) {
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
}

const call = async (method, path, login, body) =>
  fetch(`${base}${path}`, {
    method,
    headers: { 'content-type': 'application/json', origin: base, cookie: await cookieOf(login) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
const query = async (sql, ...params) => database.prisma.$queryRawUnsafe(sql, ...params);

async function grantOperador() {
  const [{ id, version }] = await query("SELECT `id`, `version` FROM `profiles` WHERE `code` = 'OPERADOR'");
  const atuais = (await query('SELECT `module`, `action` FROM `profile_grants` WHERE `profile_id` = ?', id)).map((row) => ({
    modulo: row.module,
    acao: row.action,
  }));
  const permissoes = [...atuais, ...['view', 'create', 'edit'].map((acao) => ({ modulo: 'projetos', acao }))];
  const sent = await call('PUT', `/api/perfis/${id}/permissoes`, 'admin.ficticio', { permissoes, versao: Number(version) });
  await approveSent(base, sent, [await cookieOf('admin2.ficticio')]);
}

test('NSI36-IT-01 MySQL: sem permissão em perfil oficial, ninguém vê nem grava projetos (403 antes de ler o corpo)', async () => {
  for (const login of ['admin.ficticio', 'operador.ficticio', 'aprovador.ficticio', 'financeiro.ficticio', 'diretoria.ficticio']) {
    assert.equal((await call('GET', '/api/projetos', login)).status, 403, login);
    assert.equal((await call('POST', '/api/projetos', login, { nome: 'Projeto fictício' })).status, 403, login);
  }

  assert.equal(Number((await query('SELECT COUNT(*) AS n FROM `projetos`'))[0].n), 0);
});

test('NSI36-IT-02 MySQL: com a permissão aprovada, criar, editar (versão), arquivar e reativar; trilha na mesma transação', async () => {
  await grantOperador();
  const login = 'operador.ficticio';

  const invalido = await call('POST', '/api/projetos', login, { nome: '   ' });
  assert.equal(invalido.status, 400);
  assert.equal((await invalido.json()).campo, 'nome');

  const criado = await call('POST', '/api/projetos', login, { nome: '  Projeto   fictício A ', descricao: 'Descrição fictícia' });
  assert.equal(criado.status, 201);
  const { id, versao } = await criado.json();
  assert.equal(versao, 1);

  const detalhe = await (await call('GET', `/api/projetos/${id}`, login)).json();
  assert.deepEqual(
    [detalhe.nome, detalhe.situacao, detalhe.criadoPor, detalhe.podeEditar],
    ['Projeto fictício A', 'ATIVO', 'operador.ficticio', true],
  );

  const editado = await call('PUT', `/api/projetos/${id}`, login, { nome: 'Projeto fictício B', descricao: '', versao: 1 });
  assert.deepEqual(await editado.json(), { versao: 2 });
  assert.equal((await call('PUT', `/api/projetos/${id}`, login, { nome: 'Outro', descricao: '', versao: 1 })).status, 409);
  assert.deepEqual(
    await (await call('PUT', `/api/projetos/${id}`, login, { nome: 'Projeto fictício B', descricao: '', versao: 2 })).json(),
    {
      semMudanca: true,
    },
  );

  assert.equal((await call('POST', `/api/projetos/${id}/arquivar`, login, { justificativa: 'curta', versao: 2 })).status, 400);
  const arquivado = await call('POST', `/api/projetos/${id}/arquivar`, login, {
    justificativa: 'Justificativa fictícia de arquivamento',
    versao: 2,
  });
  assert.deepEqual(await arquivado.json(), { versao: 3, situacao: 'ARQUIVADO' });
  assert.equal((await call('PUT', `/api/projetos/${id}`, login, { nome: 'Projeto fictício C', descricao: '', versao: 3 })).status, 409);

  const ativos = await (await call('GET', '/api/projetos', login)).json();
  assert.equal(ativos.itens.length, 0);
  const arquivados = await (await call('GET', '/api/projetos?situacao=ARQUIVADO', login)).json();
  assert.deepEqual(
    arquivados.itens.map((p) => [p.nome, p.justificativa]),
    [['Projeto fictício B', 'Justificativa fictícia de arquivamento']],
  );

  const reativado = await call('POST', `/api/projetos/${id}/reativar`, login, {
    justificativa: 'Justificativa fictícia de reativação',
    versao: 3,
  });
  assert.deepEqual(await reativado.json(), { versao: 4, situacao: 'ATIVO' });

  const trilha = await query(
    "SELECT `operation` FROM `audit_entries` WHERE `entity_type` = 'projeto' AND `entity_id` = ? ORDER BY `seq`",
    id,
  );
  assert.equal(trilha.length, 4);
  const historico = await (await call('GET', `/api/projetos/${id}/historico`, login)).json();
  assert.ok(historico.itens.length >= 4, JSON.stringify(historico).slice(0, 200));

  assert.equal((await call('GET', `/api/projetos/${randomUUID()}`, login)).status, 404);
  assert.equal((await call('GET', `/api/projetos/${id}`, 'diretoria.ficticio')).status, 403);
});
