// E1 sobre a composição REAL (composition.js), Prisma e MySQL 8.4 (banco descartável pulso_test_*; nunca Development):
// cadastros, parâmetros com vigência e competência pela fila de verdade (OPERADOR pede, APROVADOR aprova — DA-41), com
// as chaves únicas do banco como última barreira e a trilha gravada na mesma transação. Clientes FICTÍCIOS (CLI-xx).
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

let groupId;

test('E1-IT-001 MySQL: grupo e cliente pela fila — OPERADOR pede (202), não decide; APROVADOR aprova; dados e trilha juntos', async () => {
  await approve(await send('POST', '/api/grupos', 'operador', { codigo: 'G3', nome: 'Galpão G3' }));
  groupId = (await query("SELECT `id` FROM `grupos` WHERE `code` = 'G3'"))[0].id;

  const sent = await send('POST', '/api/clientes', 'operador', {
    nome: 'CLI-01',
    cnpj: '11.222.333/0001-81',
    grupos: [{ grupo: groupId, inicio: '2026-01' }],
    fiscal: [{ emiteNf: true, pctImposto: '14,25', inicio: '2026-01' }],
    codigos: [{ rateio: 'G3', tipo: 'UC', codigo: 'UC-0001', inicio: '2026-01' }],
    aliases: [{ origem: 'G3', texto: 'CLIENTE UM LTDA' }],
  });
  const { aprovacao } = await sent.clone().json();
  assert.equal(await clientId('CLI-01'), undefined, 'nada grava antes de aprovar');
  const own = await (await get(`/api/aprovacoes/${aprovacao}`, 'operador')).json();
  assert.equal(own.podeDecidir, false, 'quem pede não aprova');
  await approve(sent);

  const id = await clientId('CLI-01');
  const detail = await (await get(`/api/clientes/${id}`, 'financeiro')).json();
  assert.deepEqual(
    [detail.cnpj, detail.cnpjFormatado, detail.grupos[0].codigo, detail.fiscal[0].pctImposto, detail.codigos[0].codigo],
    ['11222333000181', '11.222.333/0001-81', 'G3', '14.25', 'UC-0001'],
  );
  assert.deepEqual(detail.aliases, [{ origem: 'G3', texto: 'CLIENTE UM LTDA' }]);
  const [{ n }] = await query("SELECT COUNT(*) AS n FROM `audit_entries` WHERE `entity_type` = 'client' AND `entity_id` = ?", id);
  assert.equal(Number(n), 1, 'trilha da criação gravada com o cliente');
  assert.equal((await send('POST', '/api/clientes', 'financeiro', { nome: 'CLI-99' })).status, 403);
});

test('E1-IT-002 MySQL: nome (sem caixa), CNPJ e alias únicos — recusados no pedido, uma pendência por nome e chaves únicas no banco', async () => {
  for (const [body, campo] of [
    [{ nome: 'cli-01' }, 'nome'],
    [{ nome: 'CLI-02', cnpj: '11222333000181' }, 'cnpj'],
    [{ nome: 'CLI-02', aliases: [{ origem: 'G3', texto: 'CLIENTE UM LTDA' }] }, 'aliases'],
  ]) {
    const response = await send('POST', '/api/clientes', 'operador', body);
    assert.equal(response.status, 400, campo);
    assert.equal((await response.json()).campo, campo);
  }

  // Um pedido de "CLI-02" pendente segura outro do mesmo nome (sem caixa): uma pendência por registro (409).
  const first = await send('POST', '/api/clientes', 'operador', { nome: 'CLI-02' });
  const second = await send('POST', '/api/clientes', 'operador', { nome: 'Cli-02' });
  assert.deepEqual([first.status, second.status, (await second.json()).codigo], [202, 409, 'pendente']);
  await approve(first);

  // Última barreira: as chaves únicas do banco (nome sem caixa, CNPJ, origem + texto do alias).
  const id = await clientId('CLI-01');
  for (const sql of [
    "INSERT INTO `clientes` (`id`, `codigo`, `short_name`, `active`, `version`) VALUES (UUID(), 9001, 'cli-02', 1, 1)",
    "INSERT INTO `clientes` (`id`, `codigo`, `short_name`, `cnpj`, `active`, `version`) VALUES (UUID(), 9002, 'CLI-77', '11222333000181', 1, 1)",
    `INSERT INTO \`cliente_aliases\` (\`id\`, \`cliente_id\`, \`origem\`, \`texto\`) VALUES (UUID(), '${id}', 'G3', 'CLIENTE UM LTDA')`,
  ]) {
    await assert.rejects(query(sql), /Duplicate entry|Unique constraint/, sql);
  }
});

test('E1-IT-003 MySQL: parâmetro — nova vigência fecha a anterior no mês de antes; tabela soma-100 exata; consulta por mês', async () => {
  const propose = async (chave, body) => approve(await send('POST', `/api/parametros/${chave}/vigencias`, 'operador', body));
  await propose('lixo.adm_pct', { valor: '10', inicio: '2026-01', justificativa: 'Valor inicial fictício' });
  await propose('lixo.adm_pct', { valor: '12,5', inicio: '2026-07', justificativa: 'Reajuste fictício' });
  const detail = await (await get('/api/parametros/lixo.adm_pct', 'diretoria')).json();
  assert.deepEqual(
    detail.vigencias.map((v) => [v.inicio, v.fim, v.valor]),
    [
      ['2026-07', null, '12.5'],
      ['2026-01', '2026-06', '10'],
    ],
  );
  const listed = async (mes) =>
    (await (await get(`/api/parametros?mes=${mes}`, 'operador')).json()).itens.find((item) => item.chave === 'lixo.adm_pct').vigente;
  assert.notDeepEqual(await listed('2026-06'), await listed('2026-07'));

  const ids = [await clientId('CLI-01'), await clientId('CLI-02')];
  const bad = await send('POST', '/api/parametros/g3.vestiario/vigencias', 'operador', {
    itens: [
      { cliente: ids[0], percentual: '50' },
      { cliente: ids[1], percentual: '49,999999' },
    ],
    inicio: '2026-01',
    justificativa: 'Fictício',
  });
  assert.equal(bad.status, 400);
  await propose('g3.vestiario', {
    itens: [
      { cliente: ids[0], percentual: '66,666667' },
      { cliente: ids[1], percentual: '33,333333' },
    ],
    inicio: '2026-01',
    justificativa: 'Fictício',
  });
  const rows = await query(
    'SELECT i.`percentual` AS p FROM `distribuicao_itens` i JOIN `distribuicoes` d ON d.`id` = i.`distribuicao_id` WHERE d.`chave` = ? ORDER BY i.`ordem`',
    'g3.vestiario',
  );
  assert.deepEqual(
    rows.map((row) => String(row.p)),
    ['66.666667', '33.333333'],
  );
});

test('E1-IT-004 MySQL: mês — abrir, conferência, fechamento pela fila; fechado recusa ajuste (409) e não reabre (DA-69); ajuste no mês seguinte com a referência', async () => {
  const opened = await send('POST', '/api/competencias', 'operador', { mes: '2026-09' });
  assert.equal(opened.status, 200);
  assert.equal((await send('POST', '/api/competencias', 'operador', { mes: '2026-11' })).status, 400, 'só o mês seguinte');
  const path = '/api/competencias/2026-09/ABL';
  assert.equal((await send('POST', `${path}/conferencia`, 'operador', {})).status, 200);
  // ABL sem lançamento: só fecha com a confirmação "nenhum lançamento neste mês" (DA-54).
  await approve(await send('POST', `${path}/fechamento`, 'operador', { confirmarSemLancamentos: true }));
  const state = async () =>
    (
      await query(
        "SELECT r.`estado` AS e FROM `competencia_rateios` r JOIN `competencias` c ON c.`id` = r.`competencia_id` WHERE c.`mes` = '2026-09' AND r.`rateio` = 'ABL'",
      )
    )[0].e;
  assert.equal(await state(), 'FECHADO');

  const adjustment = {
    cliente: await clientId('CLI-01'),
    tipo: 'VALOR',
    valor: '-150,25',
    justificativa: 'Crédito fictício',
    mostrar: true,
  };
  const refused = await send('POST', `${path}/ajustes`, 'operador', adjustment);
  assert.equal(refused.status, 409);
  // DA-69: a rota de reabertura não existe mais; o mês continua fechado.
  const reopen = await send('POST', `${path}/reabertura`, 'operador', { justificativa: 'Nota fiscal corrigida' });
  assert.ok([404, 405].includes(reopen.status), `reabertura: ${reopen.status}`);
  assert.equal(await state(), 'FECHADO');

  // Revisão de 07/11/2026 (1.2): no mês seguinte, o ABL recusa ajuste (DA-74), mesmo com a referência ao mês fechado.
  assert.equal((await send('POST', '/api/competencias', 'operador', { mes: '2026-10' })).status, 200);
  const ablRefused = await send('POST', '/api/competencias/2026-10/ABL/ajustes', 'operador', { ...adjustment, mesReferencia: '2026-09' });
  assert.equal(ablRefused.status, 400);
  assert.equal((await ablRefused.json()).codigo, 'adjustments-not-applicable');

  // O erro vira ajuste no mês seguinte, com a referência ao mês fechado (só um mês fechado anterior do mesmo rateio). O exemplo
  // era o ABL; passa a ser o lixo. Fechar o lixo pela fila pediria o cálculo do mês inteiro, que este teste não monta: o lixo de
  // set/2026 é marcado FECHADO direto no banco de TESTE — o que se prova aqui é o ajuste com a referência, gravado no MySQL.
  await database.prisma.$executeRawUnsafe(
    "UPDATE `competencia_rateios` r JOIN `competencias` c ON c.`id` = r.`competencia_id` SET r.`estado` = 'FECHADO' WHERE c.`mes` = '2026-09' AND r.`rateio` = 'LIXO'",
  );
  const next = '/api/competencias/2026-10/LIXO';
  const october = await (await get('/api/competencias/2026-10', 'operador')).json();
  assert.deepEqual(october.rateios.find((r) => r.rateio === 'LIXO').mesesReferencia, [{ valor: '2026-09', rotulo: '09/2026' }]);
  assert.equal((await send('POST', `${next}/ajustes`, 'operador', { ...adjustment, mesReferencia: '2026-10' })).status, 400);
  const added = await send('POST', `${next}/ajustes`, 'operador', { ...adjustment, mesReferencia: '2026-09' });
  assert.equal(added.status, 200, JSON.stringify(await added.clone().json()));
  const [row] = await query(
    'SELECT `valor_centavos` AS v, `justificativa` AS j, `mes_referencia` AS r FROM `ajustes` WHERE `id` = ?',
    (await added.json()).id,
  );
  assert.deepEqual([String(row.v), row.j, row.r], ['-15025', 'Crédito fictício', '2026-09']);
  const detail = await (await get('/api/competencias/2026-10', 'financeiro')).json();
  assert.deepEqual(
    detail.rateios.find((r) => r.rateio === 'LIXO').ajustes.map((a) => a.mesReferencia),
    ['09/2026'],
  );
  assert.deepEqual(
    (await (await get('/api/competencias/2026-09', 'financeiro')).json()).rateios.map((r) => [r.rateio, r.estado]),
    [
      ['G3', 'ABERTO'],
      ['G1G2', 'ABERTO'],
      ['ABL', 'FECHADO'],
      ['GERADOR', 'ABERTO'],
      ['LIXO', 'FECHADO'],
    ],
  );
});

test('E1-IT-005 MySQL: pedido de contatos — o APROVADOR decide sem ver nome e e-mail; quem pediu (com "Contatos × ver") vê (achado A1)', async () => {
  const id = await clientId('CLI-01');
  const sent = await send('PUT', `/api/clientes/${id}/contatos`, 'operador', {
    contatos: [{ nome: 'Contato Fictício', email: 'contato.ficticio@example.com' }],
  });
  assert.equal(sent.status, 202);
  const { aprovacao } = await sent.clone().json();
  const seenBy = async (who) => JSON.stringify((await (await get(`/api/aprovacoes/${aprovacao}`, who)).json()).mudancas);
  const approver = await seenBy('aprovador');
  assert.ok(!approver.includes('example.com') && !approver.includes('Fictício'), approver);
  assert.match(approver, /Dado pessoal/);
  assert.match(await seenBy('operador'), /contato\.ficticio@example\.com/);
  await approve(sent);
  const detail = await (await get(`/api/clientes/${id}`, 'operador')).json();
  assert.deepEqual(
    detail.contatos.map((c) => c.email),
    ['contato.ficticio@example.com'],
  );
  assert.equal((await (await get(`/api/clientes/${id}`, 'diretoria')).json()).contatos, null);
});

test('E1-IT-006 MySQL: cliente num grupo que foi inativado continua editável (o grupo inativo aparece nas opções dele)', async () => {
  await approve(await send('POST', '/api/grupos', 'operador', { codigo: 'G9', nome: 'Galpão G9' }));
  const g9 = (await query("SELECT `id`, `version` AS v FROM `grupos` WHERE `code` = 'G9'"))[0];
  await approve(
    await send('POST', '/api/clientes', 'operador', { nome: 'CLI-09', grupos: [{ grupo: g9.id, inicio: '2026-01', fim: '2026-06' }] }),
  );
  await approve(await send('PUT', `/api/grupos/${g9.id}`, 'operador', { nome: 'Galpão G9', ativo: false, versao: Number(g9.v) }));
  const id = await clientId('CLI-09');
  const detail = await (await get(`/api/clientes/${id}`, 'operador')).json();
  assert.deepEqual(
    detail.opcoes.grupos.filter((g) => g.codigo === 'G9').map((g) => g.nome),
    ['Galpão G9 (inativo)'],
  );
  assert.equal(
    (await (await get('/api/clientes/formulario', 'operador')).json()).grupos.some((g) => g.codigo === 'G9'),
    false,
  );
  const { versao, grupos } = detail;
  const edited = await send('PUT', `/api/clientes/${id}`, 'operador', {
    nome: 'CLI-09',
    razaoSocial: 'Cliente Nove (fictício)',
    grupos: grupos.map((g) => ({ grupo: g.grupo, inicio: g.inicio, fim: g.fim })),
    versao,
  });
  assert.equal(edited.status, 202, await edited.clone().text());
});
