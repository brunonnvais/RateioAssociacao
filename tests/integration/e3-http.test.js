// E3 sobre a composição REAL, Prisma e MySQL 8.4 (banco descartável ra_test_*): a fixture de aceite do G1+G2 de set/2026
// carregada pela API (categorias pela fila, custos e consumos), o cálculo pela API comparado com o oráculo (o resíduo de
// 1 centavo do SIGA fecha: Σ = R$ 338.322,23), o fechamento grava a foto e o mês não recalcula. Clientes FICTÍCIOS (CLI-xx).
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
import { ptbr } from '../helpers/g3-fixture.js';
import { carregarOraculo, fixture } from '../oraculo/carregar.js';
import { fixtureG1G2 } from '../aceite/montar-g1g2.js';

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
  assert.equal(sent.status, 202);
  return approveSent(base, sent, [await cookieOf('aprovador')]);
};
const reais = (text) => Number(text.replace('R$ ', '').replaceAll('.', '').replace(',', '.'));

test('E3-IT-001 G1+G2 ponta a ponta: fixture de set/2026 pela API → cálculo = oráculo (± R$ 0,01), Σ = R$ 338.322,23; foto no fechamento', async () => {
  const fx = fixtureG1G2('2026-09');
  const month = fx.mes;
  await approve(await send('POST', '/api/grupos', 'operador', { codigo: 'G1', nome: 'Galpão G1' }));
  const g1 = (await (await get('/api/grupos', 'operador')).json()).itens.find((g) => g.codigo === 'G1').id;
  for (const nome of fx.clientes)
    await approve(await send('POST', '/api/clientes', 'operador', { nome, grupos: [{ grupo: g1, inicio: month }] }));
  const clients = (await (await get('/api/clientes/opcoes', 'operador')).json()).itens;
  const clientId = (code) => clients.find((c) => c.nome === code).id;
  assert.equal((await send('POST', '/api/competencias', 'operador', { mes: month })).status, 200);

  // Categorias pela fila; o FINANCEIRO não cadastra; papel é recusado no G1+G2.
  assert.equal((await send('POST', '/api/g1g2/cadastros/categorias', 'financeiro', { nome: 'X', ordem: 1 })).status, 403);
  assert.equal(
    (
      await send('POST', '/api/g1g2/cadastros/categorias', 'operador', {
        nome: 'X',
        ordem: 1,
        inicio: month,
        justificativa: 'x',
        papel: 'VUC',
      })
    ).status,
    400,
  );
  for (const c of fx.cadastro.categorias) {
    await approve(
      await send('POST', '/api/g1g2/cadastros/categorias', 'operador', {
        nome: c.nome,
        ordem: c.ordem,
        inicio: month,
        justificativa: 'Fixture',
        ...(c.nome === 'ENEL' ? { descricaoCliente: 'ENEL TUSD' } : {}),
      }),
    );
  }

  const [enel] = await database.prisma.$queryRawUnsafe(
    "SELECT descricao_cliente AS d FROM categorias_custo WHERE rateio = 'G1G2' AND nome = 'ENEL'",
  );
  assert.equal(enel.d, 'ENEL TUSD', 'descrição para o cliente gravada no banco');

  const screenAnswer = await get(`/api/g1g2/meses/${month}/entradas`, 'operador');
  const screen = await screenAnswer.json();
  assert.equal(screenAnswer.status, 200, JSON.stringify(screen));
  const idOf = (chave) => screen.custos.find((row) => row.nome === fx.cadastro.categorias.find((f) => f.chave === chave).nome).categoria;
  const put = async (section, itens, versao) => {
    const answer = await send('PUT', `/api/g1g2/meses/${month}/entradas/${section}`, 'operador', { itens, versao });
    assert.equal(answer.status, 200, `${section}: ${await answer.clone().text()}`);
    return (await answer.json()).versao;
  };
  const v1 = await put(
    'custos',
    fx.entradas.custos.map((row) => ({ categoria: idOf(row.categoria), valor: ptbr(row.valor) })),
    screen.versao,
  );
  await put(
    'consumos',
    fx.entradas.consumos.map((row) => ({ cliente: clientId(row.cliente), kwh: ptbr(row.kwh) })),
    v1,
  );

  const answer = await send('POST', `/api/g1g2/meses/${month}/calculo`, 'operador');
  assert.equal(answer.status, 200);
  const { calculo } = await answer.json();
  const { energiaTarifa } = carregarOraculo('g1g2');
  const m = fixture('g1g2')[month];
  assert.equal(calculo.resumo.tarifa, String(energiaTarifa(m).toFixed(10)).replace('.', ','));
  for (const c of m.clientes) {
    const line = calculo.linhas.find((l) => l.cliente === c.nome);
    assert.ok(Math.abs(reais(line.total) - c.kwh * energiaTarifa(m)) <= 0.01, `${c.nome}: ${line.total}`);
  }

  assert.equal(calculo.resumo.totalCobrado, 'R$ 338.322,23');
  assert.equal(calculo.resumo.totalCustos, 'R$ 338.322,23');
  const [{ soma }] = await database.prisma.$queryRawUnsafe(
    "SELECT SUM(l.centavos) AS soma FROM calculo_linhas l JOIN calculos c ON c.id = l.calculo_id WHERE c.rateio = 'G1G2'",
  );
  assert.equal(String(soma), '33832223');

  assert.equal((await send('POST', `/api/competencias/${month}/G1G2/conferencia`, 'operador')).status, 200);
  await approve(await send('POST', `/api/competencias/${month}/G1G2/fechamento`, 'operador'));
  const view = await (await get(`/api/g1g2/meses/${month}/calculo`, 'diretoria')).json();
  assert.deepEqual([view.foto.calculoVersao, view.foto.calculoConfere], [1, true]);
  assert.equal((await send('POST', `/api/g1g2/meses/${month}/calculo`, 'operador')).status, 409);
  assert.equal((await send('PUT', `/api/g1g2/meses/${month}/entradas/custos`, 'operador', { itens: [], versao: 2 })).status, 409);
});
