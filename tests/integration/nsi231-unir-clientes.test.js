// NSI-231 (Teste do Pedro de 12/12, item 2) sobre a composição REAL, Prisma e MySQL 8.4 (banco descartável pulso_test_*):
// unir um cadastro duplicado no que fica — prévia sem gravar, UM pedido na fila (quem pede não aprova), aplicado com a trilha;
// os aliases, códigos, contatos e a área do ABL mudam de dono, o duplicado fica inativo; repetir = nada muda (idempotente);
// recusa quando o duplicado já participou de um lançamento. E as rotas novas do ABL (NSI-34): prévia e histórico.
// Clientes FICTÍCIOS (CLI-xx).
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
import { approveSent, loginCookie } from '../helpers/approval-http.js';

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

const cookieOf = async (who) => {
  if (!sessions.has(who)) sessions.set(who, await loginCookie(base, `${who}.ficticio`, password));
  return sessions.get(who);
};
const get = async (path, who) => fetch(`${base}${path}`, { headers: { cookie: await cookieOf(who) } });
const send = async (method, path, who, body = {}) =>
  fetch(`${base}${path}`, {
    method,
    headers: { 'content-type': 'application/json', origin: base, cookie: await cookieOf(who) },
    body: JSON.stringify(body),
  });
const approve = async (sent) => {
  assert.equal(sent.status, 202, `esperava a fila: ${await sent.clone().text()}`);
  return approveSent(base, sent, [await cookieOf('aprovador')]);
};

test('NSI231-IT-001 unir duplicado: prévia, pedido aprovado, donos trocados, duplicado inativo, idempotente; recusa com lançamento', async () => {
  const month = '2026-10';
  const vig = { inicio: month, justificativa: 'Cenário da união' };
  for (const codigo of ['G3', 'DIV']) await approve(await send('POST', '/api/grupos', 'operador', { codigo, nome: `Grupo ${codigo}` }));
  const groups = (await (await get('/api/grupos', 'operador')).json()).itens;
  const groupId = (code) => groups.find((g) => g.codigo === code).id;
  const g3 = [{ grupo: groupId('G3'), inicio: '2026-01' }];
  await approve(await send('POST', '/api/clientes', 'operador', { nome: 'CLI-51', grupos: g3 }));
  await approve(
    await send('POST', '/api/clientes', 'operador', {
      nome: 'CLI-51 antigo',
      grupos: g3,
      codigos: [{ rateio: 'LIXO', tipo: 'CV', codigo: '2210', inicio: '2026-01' }],
      aliases: [{ origem: 'LIXO', texto: 'Cli 51 (planilha antiga)' }],
    }),
  );
  await approve(await send('POST', '/api/clientes', 'operador', { nome: 'CLI-52', grupos: g3 }));
  const clients = (await (await get('/api/clientes/opcoes', 'operador')).json()).itens;
  const id = (nome) => clients.find((c) => c.nome === nome).id;
  await approve(
    await send('POST', '/api/abl/cadastros/areas', 'operador', {
      cliente: id('CLI-51 antigo'),
      grupo: groupId('DIV'),
      area: '120',
      ...vig,
    }),
  );
  await approve(
    await send('POST', '/api/abl/cadastros/areas', 'operador', { cliente: id('CLI-52'), grupo: groupId('DIV'), area: '80', ...vig }),
  );

  // Prévia: nada gravado.
  const pair = { manter: id('CLI-51'), juntar: id('CLI-51 antigo') };
  const preview = await (await send('POST', '/api/clientes/unir/previa', 'operador', pair)).json();
  assert.deepEqual(preview.bloqueios, []);
  assert.equal(preview.resumo['Muda de dono: áreas do ABL'], '1');
  assert.equal(preview.resumo['Muda de dono: nomes das planilhas'], '1');
  assert.equal(preview.resumo['Muda de dono: códigos (CV/UC)'], '1');
  assert.equal((await (await get(`/api/clientes/${pair.juntar}`, 'operador')).json()).ativo, true, 'a prévia não grava');

  // Pedido: quem pede não aprova; o aprovador aplica.
  await approve(await send('POST', '/api/clientes/unir', 'operador', pair));
  const kept = await (await get(`/api/clientes/${pair.manter}`, 'operador')).json();
  const dropped = await (await get(`/api/clientes/${pair.juntar}`, 'operador')).json();
  assert.equal(dropped.ativo, false);
  assert.deepEqual(
    kept.aliases.map((a) => a.texto),
    ['Cli 51 (planilha antiga)'],
  );
  assert.deepEqual(
    kept.codigos.map((c) => c.codigo),
    ['2210'],
  );
  const setup = await (await get('/api/abl/cadastros', 'operador')).json();
  assert.ok(
    setup.areas.some((a) => a.cliente === pair.manter && a.grupo === groupId('DIV')),
    'a área mudou de dono',
  );
  assert.ok(!setup.areas.some((a) => a.cliente === pair.juntar));
  const history = await (await get(`/api/clientes/${pair.juntar}/historico`, 'admin')).json();
  assert.ok(JSON.stringify(history).includes('Duplicado (fica inativo)'), 'a trilha da união');

  // De novo: já unido, nada muda.
  const again = await send('POST', '/api/clientes/unir', 'operador', pair);
  assert.equal(again.status, 200);
  assert.deepEqual(await again.json(), { semMudanca: true });

  // Com lançamento: recusa (o histórico não é reescrito). Prévia e histórico do lançamento (NSI-34) pelas rotas novas.
  await approve(await send('POST', '/api/parametros/abl.tx_adm_padrao/vigencias', 'operador', { valor: '10', ...vig }));
  assert.equal((await send('POST', '/api/competencias', 'operador', { mes: month })).status, 200);
  const input = {
    descricao: 'Serviço',
    data: `${month}-05`,
    valorTotal: '1.000,00',
    grupos: [groupId('DIV')],
    participantes: [
      { cliente: id('CLI-51'), grupo: groupId('DIV') },
      { cliente: id('CLI-52'), grupo: groupId('DIV') },
    ],
  };
  const previa = await (await send('POST', '/api/abl/lancamentos/previa', 'operador', input)).json();
  assert.deepEqual(
    previa.linhas.map((l) => [l.clienteNome, l.participacao]),
    [
      ['CLI-51', '60,00'],
      ['CLI-52', '40,00'],
    ],
  );
  const created = await send('POST', '/api/abl/lancamentos', 'operador', input);
  assert.equal(created.status, 200, await created.clone().text());
  const { id: lancId } = await created.json();
  const lancHistory = await (await get(`/api/abl/lancamentos/${lancId}/historico`, 'operador')).json();
  assert.equal(lancHistory.itens.length, 1);
  const blocked = await (
    await send('POST', '/api/clientes/unir/previa', 'operador', { manter: id('CLI-51'), juntar: id('CLI-52') })
  ).json();
  assert.ok(
    blocked.bloqueios.some((b) => /participação/.test(b)),
    JSON.stringify(blocked),
  );
  assert.equal((await send('POST', '/api/clientes/unir', 'operador', { manter: id('CLI-51'), juntar: id('CLI-52') })).status, 400);
});
