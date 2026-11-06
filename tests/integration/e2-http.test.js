// E2 (início) sobre a composição REAL, Prisma e MySQL 8.4 (banco descartável pulso_test_*): DA-47 (o cadastro do cliente não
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

/**
 * Abre (se preciso), manda para conferência e fecha um rateio do mês. O ABL sem lançamento fecha pela fila com a confirmação
 * "nenhum lançamento neste mês" (DA-54). O G3 aqui é só o CENÁRIO "mês fechado" para as proteções do cadastro e das
 * entradas: sem cálculo, a trava do fechamento (DA-54) recusa o pedido, então o estado é montado direto no banco de teste.
 * O fechamento real do G3, com cálculo e trava, está em e2-aceite-http.test.js e em e4-qa-fechamento.test.js.
 */
async function closeMonth(mes, rateio) {
  const opened = await send('POST', '/api/competencias', 'operador', { mes });
  assert.ok([200, 400].includes(opened.status));
  assert.equal((await send('POST', `/api/competencias/${mes}/${rateio}/conferencia`, 'operador', {})).status, 200);
  if (rateio === 'ABL') {
    await approve(await send('POST', `/api/competencias/${mes}/ABL/fechamento`, 'operador', { confirmarSemLancamentos: true }));
    return;
  }

  // Sem cálculo não fecha: o painel de conferência recusa primeiro (400, ERRO do cálculo, E6); sem painel seria a trava (409).
  const refused = await send('POST', `/api/competencias/${mes}/${rateio}/fechamento`, 'operador', {});
  assert.deepEqual([refused.status, (await refused.json()).codigo], [400, 'conference-errors'], 'sem cálculo não fecha');
  await database.prisma.$executeRawUnsafe(
    "UPDATE `competencia_rateios` r JOIN `competencias` c ON c.`id` = r.`competencia_id` SET r.`estado` = 'FECHADO', r.`version` = r.`version` + 1 WHERE c.`mes` = ? AND r.`rateio` = ?",
    mes,
    rateio,
  );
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
  assert.match((await refused.json()).error, /09\/2026.*10\/2026.*ajuste no mês seguinte.*DA-69/);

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

test('E2-IT-003 MySQL: cadastros do G3 pela fila, com vigência (DA-49): criar, alterar, 409 em mês fechado e cancelar', async () => {
  const VIG = { inicio: '2026-10', justificativa: 'Cadastro inicial' }; // set/2026 do G3 está fechado (E2-IT-001)
  const create = async (type, body) => send('POST', `/api/g3/cadastros/${type}`, 'operador', { ...VIG, ...body });
  await approve(await create('linhas', { nome: 'Consumo ponta TUSD', unidade: 'kWh', papel: 'KWH_PONTA', ordem: 5 }));
  await approve(await create('categorias', { nome: 'Mercado Livre', entraEmA: true, papel: 'MERCADO_LIVRE', ordem: 2 }));
  const cli = await clientId('CLI-01');
  await approve(await create('relogios', { nome: 'Relógio 3', unidade: 'KWH', destino: 'CLIENTE', cliente: cli, ordem: 2 }));

  const listed = await (await get('/api/g3/cadastros', 'financeiro')).json();
  assert.equal(listed.podeEditar, false);
  assert.ok(listed.proximoInicio >= '2026-10', 'depois do último mês fechado do G3');
  assert.deepEqual(
    [listed.linhas[0].papel, listed.categorias[0].papel, listed.relogios[0].clienteNome, listed.linhas[0].inicio],
    ['KWH_PONTA', 'MERCADO_LIVRE', 'CLI-01', '2026-10'],
  );
  assert.equal((await create('linhas', { nome: 'Outra', unidade: 'kWh', papel: 'KWH_PONTA', ordem: 6 })).status, 400);
  assert.equal((await send('POST', '/api/g3/cadastros/linhas', 'financeiro', { nome: 'X', unidade: '', ordem: 1 })).status, 403);
  assert.equal((await create('linhas', { nome: 'Nova', unidade: '', ordem: 7, inicio: '2026-09' })).status, 409, 'mês fechado do G3');

  const line = listed.linhas[0];
  const edit = (inicio, versao = line.versao) =>
    send('PUT', `/api/g3/cadastros/linhas/${line.id}`, 'operador', {
      nome: line.nome,
      unidade: 'kWh',
      papel: 'KWH_PONTA',
      ordem: 1,
      inicio,
      justificativa: 'Reordenar',
      versao,
    });
  assert.equal((await edit('2026-11', 'versao-velha')).status, 409);
  await approve(await edit('2026-11'));
  const rows = await query(
    'SELECT `id`, `inicio`, `fim`, `ordem`, `situacao` FROM `g3_linhas_espelho` WHERE `item_id` = ? ORDER BY `inicio`',
    line.id,
  );
  assert.deepEqual(
    rows.map((r) => [r.inicio, r.fim, r.ordem, r.situacao]),
    [
      ['2026-10', '2026-10', 5, 'VIGENTE'],
      ['2026-11', null, 1, 'VIGENTE'],
    ],
  );
  await approve(
    await send('POST', `/api/g3/cadastros/linhas/vigencias/${rows[1].id}/cancelamento`, 'operador', { justificativa: 'Errado' }),
  );
  const [first, canceled] = await query(
    'SELECT `fim`, `situacao`, `motivo_cancelamento` AS m FROM `g3_linhas_espelho` WHERE `item_id` = ? ORDER BY `inicio`',
    line.id,
  );
  assert.deepEqual([first.fim, canceled.situacao, canceled.m], [null, 'CANCELADA', 'Errado'], 'a anterior volta a valer');
  const [{ n }] = await query("SELECT COUNT(*) AS n FROM `audit_entries` WHERE `entity_type` = 'g3-linha' AND `entity_id` = ?", line.id);
  assert.equal(Number(n), 3, 'criação, alteração e cancelamento na trilha');
});

test('E2-IT-004 MySQL: entradas do mês do G3 — seção inteira, pt-BR, versão do mês, 409 no mês fechado, só OPERADOR lança', async () => {
  const listed = await (await get('/api/g3/cadastros', 'operador')).json();
  const line = listed.linhas[0]; // "Consumo ponta TUSD" desde 10/2026 (E2-IT-003)
  const put = (who, section, body, mes = '2026-10') => send('PUT', `/api/g3/meses/${mes}/entradas/${section}`, who, body);
  assert.equal((await put('financeiro', 'espelho', { itens: [], versao: 0 })).status, 403);
  assert.equal((await put('operador', 'espelho', { itens: [], versao: 0 }, '2026-09')).status, 409, 'G3 de 09/2026 fechado');
  const saved = await put('operador', 'espelho', {
    itens: [{ linha: line.id, quantidade: '1.000.000,5', valor: '400.000,00' }],
    versao: 0,
  });
  assert.equal(saved.status, 200);
  assert.deepEqual(await saved.json(), { versao: 1 });
  assert.equal(
    (await put('operador', 'mes', { cmFonte: 'REGRA', manutencaoDesignada: '5.544,33', versao: 0 })).status,
    409,
    'versão velha',
  );
  assert.equal((await put('operador', 'mes', { cmFonte: 'REGRA', manutencaoDesignada: '5.544,33', versao: 1 })).status, 200);
  assert.equal((await put('operador', 'espelho', { itens: [{ linha: line.id, valor: '1.234' }], versao: 2 })).status, 400, 'ambíguo');

  const body = await (await get('/api/g3/meses/2026-10/entradas', 'diretoria')).json();
  assert.deepEqual([body.versao, body.podeEditar], [2, false]);
  assert.deepEqual(
    body.espelho.map((l) => [l.nome, l.quantidade, l.valor]),
    [['Consumo ponta TUSD', '1.000.000,5', '400.000,00']],
  );
  assert.deepEqual(body.campos, { baseAj9: '', cmFonte: 'REGRA', vucKwh: '', manutencaoDesignada: '5.544,33' });
  const [row] = await query('SELECT `quantidade`, `valor` FROM `g3_espelho_enel` WHERE `mes` = ?', '2026-10');
  assert.deepEqual([row.quantidade, row.valor], ['1000000.5', '400000'], 'texto canônico no banco');
  const [{ n }] = await query(
    "SELECT COUNT(*) AS n FROM `audit_entries` WHERE `entity_type` LIKE 'g3-entrada-%' AND `entity_id` = '2026-10'",
  );
  assert.equal(Number(n), 2, 'cada seção gravada na trilha');
});
