// E9, item 10 (revisão técnica de 07/11/2026, 3.13): concorrência REAL no MySQL 8.4 (banco descartável pulso_test_*), pela
// composição de verdade e pela API. (1) Dois "Calcular" ao mesmo tempo: nenhuma versão repetida, cada sucesso é uma linha, o
// mesmo resultado. (2) A aprovação do fechamento × a gravação de uma entrada do mês, ao mesmo tempo: nunca os dois passam — o
// mês não fecha com entradas diferentes das do cálculo (a foto confere). Fixture de aceite do G3 (clientes CLI-xx).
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
import { loadG3FixtureHttp } from '../helpers/g3-fixture-http.js';
import { fixtureAceite } from '../aceite/montar-g3.js';

const MONTH = '2026-09';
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
  await loadG3FixtureHttp({ send, get, approve }, fixtureAceite(MONTH));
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
const approve = async (sent) => approveSent(base, sent, [await cookieOf('aprovador')]);
const query = async (sql, ...params) => database.prisma.$queryRawUnsafe(sql, ...params);

test('E9-CONC-001 MySQL: dois "Calcular" ao mesmo tempo — versões sem repetição, uma linha por sucesso, o mesmo hash', async (t) => {
  const answers = await Promise.all([1, 2].map(() => send('POST', `/api/g3/meses/${MONTH}/calculo`, 'operador')));
  const statuses = answers.map((answer) => answer.status);
  assert.ok(
    statuses.every((status) => [200, 409].includes(status)),
    `respostas: ${statuses}`,
  );
  const ok = statuses.filter((status) => status === 200).length;
  t.diagnostic(`respostas: ${statuses.join(', ')}`);
  assert.ok(ok >= 1, 'pelo menos um cálculo passa');
  const rows = await query("SELECT versao, hash FROM calculos WHERE mes = ? AND rateio = 'G3' ORDER BY versao", MONTH);
  assert.equal(rows.length, ok, 'cada sucesso é uma linha; nada pela metade');
  assert.deepEqual(
    rows.map((row) => Number(row.versao)),
    rows.map((_, index) => index + 1),
    'versões 1..n, sem repetição',
  );
  assert.equal(new Set(rows.map((row) => row.hash)).size, 1, 'as mesmas entradas dão o mesmo resultado');
});

test('E9-CONC-002 MySQL: pedir o fechamento × gravar uma entrada ao mesmo tempo, e depois aprovar — o mês nunca fecha com entradas diferentes das do cálculo', async (t) => {
  // Revisão independente da E9 (3): com o pedido já na fila, a gravação é recusada sempre (pendência); a janela de risco é o
  // PEDIDO do fechamento disputando com a gravação. Depois, a aprovação (que confere de novo as entradas × o cálculo).
  assert.equal((await send('POST', `/api/competencias/${MONTH}/G3/conferencia`, 'operador')).status, 200);
  const screen = await (await get(`/api/g3/meses/${MONTH}/entradas`, 'operador')).json();
  const itens = screen.custos
    .filter((row) => row.valor !== null && row.valor !== '')
    .map((row, index) => ({ categoria: row.categoria, valor: index === 0 ? '1,00' : row.valor }));

  const [requested, saved] = await Promise.all([
    send('POST', `/api/competencias/${MONTH}/G3/fechamento`, 'operador'),
    send('PUT', `/api/g3/meses/${MONTH}/entradas/custos`, 'operador', { itens, versao: screen.versao }),
  ]);
  const savedBody = await saved.clone().text();
  t.diagnostic(`pedido de fechamento ${requested.status}, entrada ${saved.status}: ${savedBody.slice(0, 140)}`);
  assert.ok([202, 409].includes(requested.status), `pedido: ${requested.status}`);
  assert.ok([200, 409].includes(saved.status), `entrada: ${saved.status} ${savedBody}`);

  let closed = false;
  if (requested.status === 202) {
    const { aprovacao } = await requested.json();
    const detail = await (await get(`/api/aprovacoes/${aprovacao}`, 'aprovador')).json();
    const decided = await send('POST', `/api/aprovacoes/${aprovacao}/decisao`, 'aprovador', { decisao: 'aprovar', versao: detail.versao });
    closed = decided.status === 200 && (await decided.clone().json()).situacao === 'aprovada';
    t.diagnostic(`aprovação ${decided.status}: ${(await decided.clone().text()).slice(0, 140)}`);
    // A entrada mudou depois do cálculo: a aprovação PRECISA recusar (a trava do fechamento confere as entradas).
    if (saved.status === 200) assert.equal(closed, false, 'fechou com a entrada mudada depois do cálculo');
  }

  const [{ estado }] = await query(
    'SELECT r.estado FROM competencia_rateios r JOIN competencias c ON c.id = r.competencia_id WHERE c.mes = ? AND r.rateio = ?',
    MONTH,
    'G3',
  );
  assert.equal(estado === 'FECHADO', closed);
  if (closed) {
    const view = await (await get(`/api/g3/meses/${MONTH}/calculo`, 'diretoria')).json();
    assert.equal(view.foto.calculoConfere, true, 'fechado: a foto confere com o cálculo (entradas iguais às do cálculo)');
  }
});
