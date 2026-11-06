// Aceite ponta a ponta do G3 (plano da E2, seção 7): a fixture de set/2026 carregada num banco de TESTE (pulso_test_*) pela API
// de verdade — cadastro e parâmetros pela fila, entradas e ajustes —, o cálculo pela API e a comparação com o CT06/CT07 do
// PMBOK (R$ 0,01). Depois o fechamento grava a foto (DA-49), que confere com o cálculo. Clientes FICTÍCIOS (CLI-xx).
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
const approve = async (sent) => approveSent(base, sent, [await cookieOf('aprovador')]);

/** "R$ 366.965,18" → 366965.18 */
const reais = (text) => Number(text.replace('R$ ', '').replaceAll('.', '').replace(',', '.'));
const perto = (got, expected, label) => assert.ok(Math.abs(got - expected) <= 0.01, `${label}: ${got} × ${expected} (± 0,01)`);

test('E2-IT-005 aceite ponta a ponta: fixture de set/2026 pela API → cálculo pela API = CT06/CT07 (± R$ 0,01); fechamento grava a foto', async () => {
  await loadG3FixtureHttp({ send, get, approve }, fixtureAceite('2026-09'));
  assert.equal((await send('POST', '/api/g3/meses/2026-09/calculo', 'financeiro')).status, 403);
  const answer = await send('POST', '/api/g3/meses/2026-09/calculo', 'operador');
  assert.equal(answer.status, 200);
  const { calculo } = await answer.json();

  // CT06
  assert.equal(calculo.resumo.tarifa, '0,3687575101');
  perto(reais(calculo.resumo.c), 2236755.4663, 'C');
  perto(reais(calculo.resumo.baseMenos85), 2222390.4663, 'C − manutenção 85%');
  assert.equal(calculo.resumo.somaCm, '106,20%');

  // CT07
  const ct07 = {
    'CLI-01': 366965.1796,
    'CLI-02': 228612.9621,
    'CLI-03': 645284.0919,
    'CLI-04': 689167.1928,
    'CLI-05': 459805.606,
    'CLI-06': 2356.3605,
  };
  assert.deepEqual(calculo.linhas.map((l) => l.cliente).sort(), Object.keys(ct07).sort());
  for (const line of calculo.linhas) perto(reais(line.total), ct07[line.cliente], line.cliente);
  assert.ok(calculo.avisos.some((a) => a.nivel === 'INFO' && a.texto.includes('DA-01')));

  // Gravado: Σ das linhas por componente = total do cálculo, exato em centavos.
  const [{ total }] = await database.prisma.$queryRawUnsafe("SELECT total_centavos AS total FROM calculos WHERE mes = '2026-09'");
  const [{ soma }] = await database.prisma.$queryRawUnsafe('SELECT SUM(centavos) AS soma FROM calculo_linhas');
  assert.equal(String(soma), String(total));
  assert.equal(String(total), '239219139');

  // Fechar: a foto grava as entradas e confere com o cálculo (DA-49); depois disso o mês não recalcula.
  assert.equal((await send('POST', '/api/competencias/2026-09/G3/conferencia', 'operador')).status, 200);
  await approve(await send('POST', '/api/competencias/2026-09/G3/fechamento', 'operador'));
  const view = await (await get('/api/g3/meses/2026-09/calculo', 'diretoria')).json();
  assert.deepEqual([view.foto.calculoVersao, view.foto.calculoConfere, view.foto.hash], [1, true, calculo.hash]);
  assert.equal((await send('POST', '/api/g3/meses/2026-09/calculo', 'operador')).status, 409);
});
