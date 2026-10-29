// E2 (início) sobre a composição REAL, Prisma e MySQL 8.4 (banco descartável ra_test_*): DA-47 (o cadastro do cliente não
// reescreve mês fechado: 409 pela API) e DA-48 (cancelar vigência: a migration nova e o repositório Prisma). OPERADOR pede,
// APROVADOR aprova. Clientes FICTÍCIOS (CLI-xx); valores inventados.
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
      environment: 'production', // a fila vale em todo ambiente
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
const send = async (method, path, who, body) =>
  fetch(`${base}${path}`, {
    method,
    headers: { 'content-type': 'application/json', origin: base, cookie: await cookieOf(who) },
    body: JSON.stringify(body),
  });
/** O pedido (202) é aprovado pelo APROVADOR; o OPERADOR que pediu não decide (K06). */
const approve = async (sent) => approveSent(base, sent, [await cookieOf('aprovador')]);
const query = async (sql, ...params) => database.prisma.$queryRawUnsafe(sql, ...params);
const clientId = async (name) => (await query('SELECT `id` FROM `clientes` WHERE `short_name` = ?', name))[0]?.id;

/** Abre (se preciso), manda para conferência e fecha um rateio do mês pela fila. */
async function closeMonth(mes, rateio) {
  const opened = await send('POST', '/api/competencias', 'operador', { mes });
  assert.ok([200, 400].includes(opened.status));
  assert.equal((await send('POST', `/api/competencias/${mes}/${rateio}/conferencia`, 'operador', {})).status, 200);
  await approve(await send('POST', `/api/competencias/${mes}/${rateio}/fechamento`, 'operador', {}));
}

test('E2-IT-001 MySQL (DA-47): imposto que valeu em set/2026 fechado não muda (409 pela API); linha nova a partir de 10/2026 passa', async () => {
  await approve(await send('POST', '/api/grupos', 'operador', { codigo: 'G3', nome: 'Galpão G3' }));
  const g3 = (await query("SELECT `id` FROM `grupos` WHERE `code` = 'G3'"))[0].id;
  const base = { nome: 'CLI-01', grupos: [{ grupo: g3, inicio: '2026-01' }] };
  await approve(
    await send('POST', '/api/clientes', 'operador', { ...base, fiscal: [{ emiteNf: true, pctImposto: '14,25', inicio: '2026-01' }] }),
  );
  await closeMonth('2026-09', 'G3');
  const id = await clientId('CLI-01');
  const versao = async () => (await (await get(`/api/clientes/${id}`, 'operador')).json()).versao;

  const refused = await send('PUT', `/api/clientes/${id}`, 'operador', {
    ...base,
    fiscal: [{ emiteNf: true, pctImposto: '16', inicio: '2026-01' }],
    versao: await versao(),
  });
  assert.equal(refused.status, 409);
  assert.match((await refused.json()).error, /09\/2026.*10\/2026.*reabra o mês/);

  await approve(
    await send('PUT', `/api/clientes/${id}`, 'operador', {
      ...base,
      fiscal: [
        { emiteNf: true, pctImposto: '14,25', inicio: '2026-01', fim: '2026-09' },
        { emiteNf: true, pctImposto: '16', inicio: '2026-10' },
      ],
      versao: await versao(),
    }),
  );
  const rows = await query('SELECT `inicio`, `fim`, `pct_imposto` AS p FROM `cliente_fiscal` WHERE `cliente_id` = ? ORDER BY `inicio`', id);
  assert.deepEqual(
    rows.map((row) => [row.inicio, row.fim, row.p]),
    [
      ['2026-01', '2026-09', '14.25'],
      ['2026-10', null, '16'],
    ],
  );
});

test('E2-IT-002 MySQL (DA-48): cancelar a vigência futura pela fila (linha fica "CANCELADA"); a usada em mês fechado → 409', async () => {
  const propose = async (valor, inicio) =>
    approve(await send('POST', '/api/parametros/abl.tx_adm_padrao/vigencias', 'operador', { valor, inicio, justificativa: 'Fictício' }));
  await propose('15', '2026-01');
  await propose('16', '2027-01');
  const detail = async () => (await (await get('/api/parametros/abl.tx_adm_padrao', 'operador')).json()).vigencias;
  const [future, first] = await detail();
  assert.deepEqual([future.inicio, future.podeCancelar, first.inicio], ['2027-01', true, '2026-01']);

  await closeMonth('2026-10', 'ABL'); // o mês seguinte ao último aberto (set/2026, do teste anterior)
  const usedPath = `/api/parametros/abl.tx_adm_padrao/vigencias/${first.id}/cancelamento`;
  const used = await send('POST', usedPath, 'operador', { justificativa: 'x' });
  assert.equal(used.status, 409);
  assert.match((await used.json()).error, /10\/2026/);

  const path = `/api/parametros/abl.tx_adm_padrao/vigencias/${future.id}/cancelamento`;
  assert.equal((await send('POST', path, 'operador', { justificativa: ' ' })).status, 400);
  await approve(await send('POST', path, 'operador', { justificativa: 'Início lançado por engano' }));
  const [row] = await query(
    'SELECT `situacao`, `motivo_cancelamento` AS m, `cancelada_por` AS por FROM `parametro_valores` WHERE `id` = ?',
    future.id,
  );
  assert.deepEqual([row.situacao, row.m, row.por !== null], ['CANCELADA', 'Início lançado por engano', true]);
  const after = await detail();
  assert.deepEqual(
    after.map((v) => [v.inicio, v.fim, v.situacao]),
    [
      ['2027-01', null, 'cancelada'],
      ['2026-01', null, 'vigente'],
    ],
  );
  const listed = await (await get('/api/parametros?mes=2027-03', 'operador')).json();
  assert.match(listed.itens.find((item) => item.chave === 'abl.tx_adm_padrao').vigente.texto, /^15%/);
});

test('E2-IT-003 MySQL: cadastros do G3 pela fila — linha, categoria e relógio; papel único e nome único também no banco', async () => {
  const create = async (type, body) => send('POST', `/api/g3/cadastros/${type}`, 'operador', body);
  await approve(await create('linhas', { nome: 'Consumo ponta TUSD', unidade: 'kWh', papel: 'KWH_PONTA', ordem: 5 }));
  await approve(await create('categorias', { nome: 'Mercado Livre', entraEmA: true, papel: 'MERCADO_LIVRE', ordem: 2 }));
  const cli = await clientId('CLI-01');
  await approve(await create('relogios', { nome: 'Relógio 3', unidade: 'KWH', destino: 'CLIENTE', cliente: cli, ordem: 2 }));

  const listed = await (await get('/api/g3/cadastros', 'financeiro')).json();
  assert.equal(listed.podeEditar, false);
  assert.deepEqual(
    [listed.linhas[0].papel, listed.categorias[0].papel, listed.relogios[0].clienteNome],
    ['KWH_PONTA', 'MERCADO_LIVRE', 'CLI-01'],
  );
  assert.equal((await create('linhas', { nome: 'Outra', unidade: 'kWh', papel: 'KWH_PONTA', ordem: 6 })).status, 400);
  assert.equal((await send('POST', '/api/g3/cadastros/linhas', 'financeiro', { nome: 'X', unidade: '', ordem: 1 })).status, 403);
  await assert.rejects(
    query(
      "INSERT INTO `g3_linhas_espelho` (`id`, `nome`, `unidade`, `ordem`, `ativo`, `version`) VALUES (UUID(), 'Consumo ponta TUSD', 'kWh', 9, 1, 1)",
    ),
    /Duplicate entry|Unique constraint/,
  );

  const line = listed.linhas[0];
  await approve(
    await send('PUT', `/api/g3/cadastros/linhas/${line.id}`, 'operador', {
      nome: line.nome,
      unidade: 'kWh',
      papel: 'KWH_PONTA',
      ordem: 1,
      versao: line.versao,
    }),
  );
  const [row] = await query('SELECT `ordem`, `version` AS v FROM `g3_linhas_espelho` WHERE `id` = ?', line.id);
  assert.deepEqual([row.ordem, Number(row.v)], [1, 2]);
  const [{ n }] = await query("SELECT COUNT(*) AS n FROM `audit_entries` WHERE `entity_type` = 'g3-linha' AND `entity_id` = ?", line.id);
  assert.equal(Number(n), 2, 'criação e alteração na trilha');
});
