// E4 sobre a composição REAL, Prisma e MySQL 8.4 (banco descartável pulso_test_*): o ABL do OPS-3641 pela API — grupos,
// clientes com a NF do cadastro, áreas e o modelo do comunicado pela fila, a tx adm. padrão —, o lançamento comparado com o
// oráculo do SIGA (± R$ 0,01), a exceção de pagamento, o número OPS-AAAA-NNNN, o fechamento com a foto e o 409 depois.
// Clientes FICTÍCIOS (CLI-xx, vacância e "Outros").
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
import { ablFixture, MODELO_TESTE } from '../helpers/abl-fixture.js';
import { carregarOraculo, fixture } from '../oraculo/carregar.js';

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
const reais = (text) => Number(text.replaceAll('.', '').replace(',', '.'));

test('E4-IT-001 ABL ponta a ponta: OPS-3641 pela API = oráculo (± R$ 0,01); exceção; número OPS; foto no fechamento; 409 depois', async () => {
  const fx = ablFixture();
  const month = fx.mes;
  const vig = { inicio: month, justificativa: 'Fixture' };
  for (const code of [...new Set(fx.areas.map((a) => a.grupo))])
    await approve(await send('POST', '/api/grupos', 'operador', { codigo: code, nome: `Grupo ${code}` }));
  const groups = (await (await get('/api/grupos', 'operador')).json()).itens;
  const groupId = (code) => groups.find((g) => g.codigo === code.toLocaleUpperCase('pt-BR')).id;
  const nf = new Map(fx.lancamento.participantes.filter((p) => p.emiteNf).map((p) => [p.cliente, p.pctImposto]));
  for (const nome of fx.clientes) {
    const fiscal = nf.has(nome) ? [{ emiteNf: true, pctImposto: ptbr(nf.get(nome)), inicio: '2026-01' }] : [];
    await approve(await send('POST', '/api/clientes', 'operador', { nome, grupos: [{ grupo: groupId('G3'), inicio: '2026-01' }], fiscal }));
  }

  const clients = (await (await get('/api/clientes/opcoes', 'operador')).json()).itens;
  const clientId = (code) => clients.find((c) => c.nome === code).id;
  for (const a of fx.areas) {
    await approve(
      await send('POST', '/api/abl/cadastros/areas', 'operador', {
        cliente: clientId(a.cliente),
        grupo: groupId(a.grupo),
        area: ptbr(a.area),
        marcadoPorPadrao: a.marcadoPorPadrao,
        ...vig,
      }),
    );
  }

  assert.equal(
    (await send('POST', '/api/abl/cadastros/areas', 'financeiro', { cliente: clientId('CLI-01'), grupo: groupId('G1'), area: '1', ...vig }))
      .status,
    403,
  );
  await approve(
    await send('POST', '/api/abl/cadastros/modelos', 'operador', { nome: 'Comunicado padrão', texto: MODELO_TESTE, ordem: 1, ...vig }),
  );
  await approve(await send('POST', '/api/parametros/abl.tx_adm_padrao/vigencias', 'operador', { valor: '15', ...vig }));
  assert.equal((await send('POST', '/api/competencias', 'operador', { mes: month })).status, 200);

  // Candidatos: vacância desmarcada (DA-21); tx adm. padrão.
  const prepared = await (
    await get(`/api/abl/meses/${month}/candidatos?grupos=${groupId('G3')},${groupId('Diversos')}`, 'operador')
  ).json();
  assert.equal(prepared.txAdmPadrao, '15');
  assert.equal(prepared.candidatos.find((c) => c.clienteNome.startsWith('Vacância')).marcado, false);
  // Teste do Pedro (12/12), item 16: os grupos vêm com o nome (não só o código) e em ordem pelo nome.
  const groupNames = prepared.grupos.map((g) => g.nome);
  assert.ok(
    groupNames.every((name) => name.startsWith('Grupo ')),
    groupNames.join(', '),
  );
  assert.deepEqual(
    groupNames,
    [...groupNames].sort((a, b) => a.localeCompare(b, 'pt-BR', { numeric: true, sensitivity: 'base' })),
  );
  assert.ok(prepared.candidatos.every((c) => c.grupos.every((g) => g.nome.toLocaleUpperCase('pt-BR') === `GRUPO ${g.codigo}`)));

  const lancamento = (changes = {}) => ({
    descricao: fx.lancamento.descricao,
    data: fx.lancamento.data,
    valorTotal: '19.470,00',
    grupos: fx.lancamento.grupos.map(groupId),
    participantes: fx.lancamento.participantes.map((p) => ({
      cliente: clientId(p.cliente),
      grupo: groupId(p.grupo),
      ...(changes[p.cliente] ?? {}),
    })),
  });
  assert.equal((await send('POST', '/api/abl/lancamentos', 'financeiro', lancamento())).status, 403);
  const created = await send('POST', '/api/abl/lancamentos', 'operador', lancamento());
  assert.equal(created.status, 200);
  assert.equal((await created.json()).numero, 'OPS-2026-0001');
  const second = await send(
    'POST',
    '/api/abl/lancamentos',
    'operador',
    lancamento({ 'CLI-01': { valorNegociado: '5.000,00', justificativaExcecao: 'Acordo' } }),
  );
  assert.equal((await second.json()).numero, 'OPS-2026-0002');

  const listed = await (await get(`/api/abl/meses/${month}/lancamentos`, 'diretoria')).json();
  const [plain, negotiated] = listed.lancamentos;
  assert.ok(
    plain.grupos.every((g) => g.nome.toLocaleUpperCase('pt-BR') === `GRUPO ${g.codigo}`),
    'item 16: o nome do grupo no lançamento',
  );
  assert.ok(plain.participantes.every((p) => p.grupoNome.toLocaleUpperCase('pt-BR') === `GRUPO ${p.grupoCodigo}`));
  const { valorBaseCalculado, calcularValoresFinais } = carregarOraculo('abl');
  const l = fixture('abl').lancamentos[0];
  for (const c of l.clientes) {
    const p = plain.participantes.find((x) => x.clienteNome === c.nome);
    assert.equal(reais(p.valorBase), c.valor, `${c.nome} base`);
    assert.ok(Math.abs(reais(p.valorFinal) - valorBaseCalculado(c, l.txAdm)) <= 0.01, `${c.nome} final`);
  }

  Object.assign(
    l.clientes.find((c) => c.nome === 'CLI-01'),
    { excecaoPagamento: true, valorAPagar: 5000 },
  );
  for (const [nome, value] of Object.entries(calcularValoresFinais(l))) {
    assert.ok(
      Math.abs(reais(negotiated.participantes.find((x) => x.clienteNome === nome).valorFinal) - value) <= 0.01,
      `${nome} com exceção`,
    );
  }

  assert.match(plain.participantes[0].comunicado, /^Cliente: CLI-\d+ · Área: /);
  const [{ n }] = await database.prisma.$queryRawUnsafe('SELECT COUNT(*) AS n FROM abl_participantes');
  assert.equal(Number(n), 12);

  assert.equal((await send('POST', `/api/competencias/${month}/ABL/conferencia`, 'operador')).status, 200);
  await approve(await send('POST', `/api/competencias/${month}/ABL/fechamento`, 'operador'));
  const [foto] = await database.prisma.$queryRawUnsafe("SELECT entradas FROM fotos_fechamento WHERE rateio = 'ABL'");
  assert.deepEqual(
    JSON.parse(foto.entradas).lancamentos.map((x) => x.numero),
    ['OPS-2026-0001', 'OPS-2026-0002'],
  );
  assert.equal((await send('POST', '/api/abl/lancamentos', 'operador', lancamento())).status, 409);
});
