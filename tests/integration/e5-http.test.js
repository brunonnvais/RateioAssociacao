// E5 no MySQL 8.4 real (banco descartável pulso_test_*), pela API: parâmetros e distribuições pela fila, entradas do mês, cálculo
// do gerador e do lixo contra o oráculo do SIGA (± R$ 0,01; Σ = total exato), trava do fechamento (DA-54), foto (DA-49) e
// permissões. Clientes CLI-xx (DA-35).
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
import { fixtureGerador, fixtureLixo } from '../aceite/montar-gerador-lixo.js';

let database;
let server;
let base;
const password = `Senha-${randomBytes(12).toString('base64url')}`;
const sessions = new Map();
const MONTH = '2026-08';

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
  assert.equal(sent.status, 202, await sent.clone().text());
  return approveSent(base, sent, [await cookieOf('aprovador')]);
};
const reais = (text) => Number(text.replace('R$ ', '').replaceAll('.', '').replace(',', '.'));
const near = (actual, expected, label) => assert.ok(Math.abs(actual - expected) <= 0.01, `${label}: ${actual} × ${expected}`);

/** Grupo, clientes, mês aberto e os parâmetros da fixture pela fila. */
async function load(fx, extraValues = {}) {
  if (!(await (await get('/api/grupos', 'operador')).json()).itens.some((g) => g.codigo === 'E5')) {
    await approve(await send('POST', '/api/grupos', 'operador', { codigo: 'E5', nome: 'Grupo da E5' }));
  }

  const group = (await (await get('/api/grupos', 'operador')).json()).itens.find((g) => g.codigo === 'E5').id;
  const known = (await (await get('/api/clientes/opcoes', 'operador')).json()).itens.map((c) => c.nome);
  for (const nome of fx.clientes.filter((n) => !known.includes(n))) {
    await approve(await send('POST', '/api/clientes', 'operador', { nome, grupos: [{ grupo: group, inicio: MONTH }] }));
  }

  const clients = (await (await get('/api/clientes/opcoes', 'operador')).json()).itens;
  const clientId = (code) => clients.find((c) => c.nome === code).id;
  const opened = await send('POST', '/api/competencias', 'operador', { mes: MONTH });
  assert.ok([200, 400].includes(opened.status));
  const vig = { inicio: MONTH, justificativa: 'Carga da fixture de aceite' };
  for (const [chave, value] of Object.entries({ ...fx.parametros, ...extraValues })) {
    const valor = /^CLI-\d+$/.test(value) ? clientId(value) : ptbr(value);
    await approve(await send('POST', `/api/parametros/${chave}/vigencias`, 'operador', { valor, ...vig }));
  }

  return { clientId, vig };
}

test('E5-IT-001 lixo ponta a ponta: fixture de ago/2026 pela API → R$ 25.046,60 exato; contrato R$ 3.500,00; ± R$ 0,01 do SIGA; trava', async () => {
  const fx = fixtureLixo(MONTH);
  const { clientId, vig } = await load(fx, { 'lixo.cliente_g2g3': fx.clienteDividido, 'lixo.cliente_contrato': fx.clienteContrato });
  const itens = fx.distribuicao.map((d) => ({
    cliente: clientId(d.cliente),
    percentual: ptbr(d.percentual),
    extras: { ajusteAdm: ptbr(d.ajusteAdm) },
  }));
  await approve(await send('POST', '/api/parametros/lixo.clientes/vigencias', 'operador', { itens, ...vig }));
  const screen = await (await get(`/api/lixo/meses/${MONTH}/entradas`, 'operador')).json();
  // Permissão no servidor: sem sessão 401; quem só consulta não grava nem calcula (403).
  assert.equal((await fetch(`${base}/api/lixo/meses/${MONTH}/entradas`)).status, 401);
  assert.equal((await send('PUT', `/api/lixo/meses/${MONTH}/entradas/valores`, 'financeiro', { lixoG12: '1,00', versao: 0 })).status, 403);
  assert.equal((await send('POST', `/api/lixo/meses/${MONTH}/calculo`, 'diretoria')).status, 403);
  assert.equal((await get(`/api/lixo/meses/${MONTH}/entradas`, 'diretoria')).status, 200);
  const put = (body, versao) => send('PUT', `/api/lixo/meses/${MONTH}/entradas/valores`, 'operador', { ...body, versao });
  const ambiguous = await put({ lixoG12: '1.234' }, screen.versao);
  assert.deepEqual([ambiguous.status, (await ambiguous.json()).campo], [400, 'lixoG12']);
  assert.equal((await put({ lixoG12: '3.405,12', lixoG3: '12.504,52', cadri: '' }, screen.versao)).status, 200);

  // Sem cálculo, o fechamento é recusado (DA-54).
  assert.equal((await send('POST', `/api/competencias/${MONTH}/LIXO/conferencia`, 'operador')).status, 200);
  const refused = await send('POST', `/api/competencias/${MONTH}/LIXO/fechamento`, 'operador');
  assert.deepEqual([refused.status, (await refused.json()).codigo], [409, 'no-calculation']);

  const calc = (await (await send('POST', `/api/lixo/meses/${MONTH}/calculo`, 'operador')).json()).calculo;
  assert.equal(calc.resumo.totalCobrado, 'R$ 25.046,60');
  const r = carregarOraculo('lixo').lixoCalc(fixture('lixo')[MONTH]);
  const siga = { 'CLI-29': r.cli29.total, 'CLI-32': r.cli32.total, ...Object.fromEntries(r.clientes.map((c) => [c.nome, c.total])) };
  for (const [name, value] of Object.entries(siga)) near(reais(calc.linhas.find((l) => l.cliente === name).total), value, name);
  assert.equal(calc.linhas.find((l) => l.cliente === 'CLI-32').total, 'R$ 3.500,00');
  assert.equal(calc.linhas.find((l) => l.cliente === 'CLI-32').papel, 'Contrato fixo');

  const id = await send('POST', `/api/competencias/${MONTH}/LIXO/fechamento`, 'operador');
  const decided = await approve(id);
  assert.equal(decided.situacao, 'aprovada');
  const view = await (await get(`/api/lixo/meses/${MONTH}/calculo`, 'diretoria')).json();
  assert.deepEqual([view.foto.calculoVersao, view.foto.calculoConfere], [1, true]);
  assert.equal((await put({ lixoG12: '1,00' }, 2)).status, 409, 'mês fechado não aceita entrada');
});

// Depois do E5-IT-001 (agosto fechado no lixo), nenhum cliente novo nasce valendo em agosto (DA-47): os do gerador já existem.
test('E5-IT-002 gerador ponta a ponta: fixture de ago/2026 pela API → R$ 1.561,64 (± R$ 0,01 do SIGA por cliente); trava; foto', async () => {
  const fx = fixtureGerador(MONTH);
  const { clientId, vig } = await load(fx);
  const itens = fx.distribuicao.map((d) => ({ cliente: clientId(d.cliente), percentual: ptbr(d.percentual) }));
  await approve(await send('POST', '/api/parametros/gerador.clientes/vigencias', 'operador', { itens, ...vig }));
  const screen = await (await get(`/api/gerador/meses/${MONTH}/entradas`, 'operador')).json();
  assert.equal(screen.podeEditar, true);
  const saved = await send('PUT', `/api/gerador/meses/${MONTH}/entradas/ocorrencias`, 'operador', {
    itens: fx.ocorrencias,
    versao: screen.versao,
  });
  assert.equal(saved.status, 200, await saved.clone().text());

  assert.equal((await send('POST', `/api/gerador/meses/${MONTH}/calculo`, 'financeiro')).status, 403);
  const calc = (await (await send('POST', `/api/gerador/meses/${MONTH}/calculo`, 'operador')).json()).calculo;
  const m = fixture('gerador')[MONTH];
  const total = carregarOraculo('gerador').gerCalc(m).tot.valor;
  assert.equal(calc.resumo.totalCobrado, 'R$ 1.561,64');
  for (const c of m.clientes) near(reais(calc.linhas.find((l) => l.cliente === c.nome).total), (total * c.pct) / 100, c.nome);
  assert.equal(calc.ocorrencias[0].horas, '0:20');

  assert.equal((await send('POST', `/api/competencias/${MONTH}/GERADOR/conferencia`, 'operador')).status, 200);
  await approve(await send('POST', `/api/competencias/${MONTH}/GERADOR/fechamento`, 'operador'));
  const view = await (await get(`/api/gerador/meses/${MONTH}/calculo`, 'financeiro')).json();
  assert.deepEqual([view.foto.calculoVersao, view.foto.calculoConfere], [1, true]);
});
