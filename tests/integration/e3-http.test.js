// E3 sobre a composição REAL, Prisma e MySQL 8.4 (banco descartável pulso_test_*): a fixture de aceite do G1+G2 de set/2026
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

// E6 — emissão dos demonstrativos no MySQL, sobre o G1+G2 de set/2026 que o E3-IT-001 deixou FECHADO neste banco.
test('E6-IT-001 emissão do G1+G2 pela API: prévia sem número; pedido na fila; RA-AAAA-NNNNNN; arquivo igual ao hash; reemissão v2', async () => {
  const month = '2026-09';
  const listed = await (await get(`/api/demonstrativos/${month}`, 'operador')).json();
  const g1g2 = listed.rateios.find((r) => r.rateio === 'G1G2');
  assert.equal(g1g2.emitivel, true, g1g2.motivo);
  assert.ok(g1g2.previas.length > 1);

  const excel = await get(`/api/demonstrativos/${month}/G1G2/excel`, 'financeiro');
  assert.equal(excel.status, 200);
  assert.equal(excel.headers.get('content-type'), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  assert.match(excel.headers.get('content-disposition'), /RELATORIO-INTERNO_Rateio-Energia-G1G2-\d{4}-\d{2}\.xlsx/);
  assert.equal(
    Buffer.from(await excel.arrayBuffer())
      .subarray(0, 2)
      .toString('latin1'),
    'PK',
  ); // zip do .xlsx

  const preview = await get(`/api/demonstrativos/${month}/G1G2/previa/${g1g2.previas[0].id}`, 'financeiro');
  assert.equal(preview.status, 200);
  assert.equal(preview.headers.get('content-type'), 'application/pdf');
  assert.equal(
    Buffer.from(await preview.arrayBuffer())
      .subarray(0, 5)
      .toString(),
    '%PDF-',
  );
  assert.equal((await send('POST', `/api/demonstrativos/${month}/G1G2/emissao`, 'financeiro')).status, 403);

  await approve(await send('POST', `/api/demonstrativos/${month}/G1G2/emissao`, 'operador'));
  const docs = (await (await get(`/api/demonstrativos/${month}`, 'diretoria')).json()).documentos;
  assert.equal(docs.length, g1g2.previas.length);
  assert.ok(docs.every((d) => /^RA-\d{4}-\d{6}$/.test(d.numero) && d.versao === 1 && d.situacao === 'VIGENTE'));
  const file = await get(`/api/demonstrativos/arquivos/${docs[0].id}`, 'financeiro');
  const bytes = Buffer.from(await file.arrayBuffer());
  const { createHash } = await import('node:crypto');
  assert.equal(createHash('sha256').update(bytes).digest('hex'), docs[0].sha256, 'o arquivo baixado é o guardado');
  assert.equal(file.headers.get('x-content-sha256'), docs[0].sha256);

  await approve(
    await send('POST', `/api/demonstrativos/arquivos/${docs[0].id}/reemissao`, 'operador', { motivo: 'Segunda via corrigida' }),
  );
  const after = (await (await get(`/api/demonstrativos/${month}`, 'operador')).json()).documentos.filter(
    (d) => d.numero === docs[0].numero,
  );
  assert.deepEqual(
    after.map((d) => [d.versao, d.situacao]),
    [
      [1, 'SUBSTITUIDO'],
      [2, 'VIGENTE'],
    ],
  );
  const [{ total }] = await database.prisma.$queryRawUnsafe('SELECT COUNT(*) AS total FROM demonstrativos WHERE mapa_letras IS NOT NULL');
  assert.equal(Number(total), 0, 'o G1+G2 não cita outros clientes: sem letras');
});

test('E72-IT-001 manutenção G1/G2 (DA-23) no MySQL: papel no cadastro pela fila; % e justificativa gravados e lidos pela API', async () => {
  const month = '2026-10';
  const vig = { inicio: month, justificativa: 'Teste de integração' };
  await approve(
    await send('POST', '/api/g1g2/cadastros/categorias', 'operador', {
      nome: 'Manutenção IT',
      ordem: 50,
      papel: 'MANUTENCAO_G1G2',
      ...vig,
    }),
  );
  const setup = await (await get('/api/g1g2/cadastros', 'operador')).json();
  assert.equal(setup.categorias.find((c) => c.nome === 'Manutenção IT').papel, 'MANUTENCAO_G1G2');
  assert.deepEqual(
    setup.opcoes.papeisCategoria.map((p) => p.valor),
    ['MANUTENCAO_G1G2'],
  );
  for (const [chave, valor] of [
    ['g1g2.manutencao_pct_padrao', '15'],
    ['g1g2.manutencao_pct_maximo', '25'],
  ]) {
    await approve(await send('POST', `/api/parametros/${chave}/vigencias`, 'operador', { valor, ...vig }));
  }

  assert.equal((await send('POST', '/api/competencias', 'operador', { mes: month })).status, 200);
  const entries = async () => (await get(`/api/g1g2/meses/${month}/entradas`, 'operador')).json();
  let data = await entries();
  assert.equal(data.manutencaoPctPadrao, '15');
  const index = data.custos.findIndex((c) => c.manutencao);
  const row = data.custos[index];
  assert.equal(row.nome, 'Manutenção IT');
  const itens = data.custos.map((c) =>
    c.manutencao ? { categoria: c.categoria, valor: '1.000,00', pctManutencao: '30' } : { categoria: c.categoria, valor: '' },
  );
  const refused = await send('PUT', `/api/g1g2/meses/${month}/entradas/custos`, 'operador', { itens, versao: data.versao });
  assert.equal(refused.status, 400);
  assert.equal((await refused.json()).campo, `itens.${index}.pctManutencao`);

  itens[index] = { ...itens[index], pctManutencao: '20', justificativaManutencao: 'Serviço maior no G1' };
  assert.equal((await send('PUT', `/api/g1g2/meses/${month}/entradas/custos`, 'operador', { itens, versao: data.versao })).status, 200);
  const saved = await database.prisma.custoMes.findFirst({ where: { mes: month, rateio: 'G1G2', categoriaId: row.categoria } });
  assert.deepEqual([saved.valor, saved.pctManutencao, saved.justificativaManutencao], ['1000', '20', 'Serviço maior no G1']);
  const others = await database.prisma.custoMes.findMany({ where: { mes: month, rateio: 'G1G2', NOT: { categoriaId: row.categoria } } });
  assert.ok(others.every((r) => r.pctManutencao === null && r.justificativaManutencao === null));
  data = await entries();
  assert.deepEqual(
    [data.custos[index].valor, data.custos[index].pctManutencao, data.custos[index].justificativaManutencao, data.custos[index].revisar],
    ['1.000,00', '20', 'Serviço maior no G1', false],
  );
});
