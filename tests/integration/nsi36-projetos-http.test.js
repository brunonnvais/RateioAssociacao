// NSI-36 (PROJETOS/GEP) sobre a composição REAL (composition.js), Prisma e MySQL 8.4 (banco descartável pulso_test_*;
// nunca Development). Nenhum perfil oficial tem o módulo (aguardando Pedro, GEP-4): o teste dá "Projetos × ver/criar/
// editar" ao OPERADOR pelo caminho de sempre (pedido do ADMIN, aprovado por OUTRO ADMIN). Usuários e dados FICTÍCIOS.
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
import { approveSent } from '../helpers/approval-http.js';
import { planilhaGepFicticia } from '../helpers/planilha-gep-ficticia.js';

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
      environment: 'test',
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

async function cookieOf(login) {
  if (!sessions.has(login)) {
    const response = await fetch(`${base}/api/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: base },
      body: JSON.stringify({ login, password }),
    });
    assert.equal(response.status, 204, login);
    sessions.set(login, response.headers.getSetCookie()[0].split(';')[0]);
  }

  return sessions.get(login);
}

const call = async (method, path, login, body) =>
  fetch(`${base}${path}`, {
    method,
    headers: { 'content-type': 'application/json', origin: base, cookie: await cookieOf(login) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
const query = async (sql, ...params) => database.prisma.$queryRawUnsafe(sql, ...params);

async function grantOperador() {
  const [{ id, version }] = await query("SELECT `id`, `version` FROM `profiles` WHERE `code` = 'OPERADOR'");
  const atuais = (await query('SELECT `module`, `action` FROM `profile_grants` WHERE `profile_id` = ?', id)).map((row) => ({
    modulo: row.module,
    acao: row.action,
  }));
  const permissoes = [...atuais, ...['view', 'create', 'edit'].map((acao) => ({ modulo: 'projetos', acao }))];
  const sent = await call('PUT', `/api/perfis/${id}/permissoes`, 'admin.ficticio', { permissoes, versao: Number(version) });
  await approveSent(base, sent, [await cookieOf('admin2.ficticio')]);
}

test('NSI36-IT-01 MySQL: sem permissão em perfil oficial, ninguém vê nem grava projetos (403 antes de ler o corpo)', async () => {
  for (const login of ['admin.ficticio', 'operador.ficticio', 'aprovador.ficticio', 'financeiro.ficticio', 'diretoria.ficticio']) {
    assert.equal((await call('GET', '/api/projetos', login)).status, 403, login);
    assert.equal((await call('POST', '/api/projetos', login, { nome: 'Projeto fictício' })).status, 403, login);
  }

  assert.equal(Number((await query('SELECT COUNT(*) AS n FROM `projetos`'))[0].n), 0);
});

test('NSI36-IT-02 MySQL: com a permissão aprovada, criar, editar (versão), arquivar e reativar; trilha na mesma transação', async () => {
  await grantOperador();
  const login = 'operador.ficticio';

  const invalido = await call('POST', '/api/projetos', login, { nome: '   ' });
  assert.equal(invalido.status, 400);
  assert.equal((await invalido.json()).campo, 'nome');

  const criado = await call('POST', '/api/projetos', login, { nome: '  Projeto   fictício A ', descricao: 'Descrição fictícia' });
  assert.equal(criado.status, 201);
  const { id, versao } = await criado.json();
  assert.equal(versao, 1);

  const detalhe = await (await call('GET', `/api/projetos/${id}`, login)).json();
  assert.deepEqual(
    [detalhe.nome, detalhe.situacao, detalhe.criadoPor, detalhe.podeEditar],
    ['Projeto fictício A', 'ATIVO', 'operador.ficticio', true],
  );

  const editado = await call('PUT', `/api/projetos/${id}`, login, { nome: 'Projeto fictício B', descricao: '', versao: 1 });
  assert.deepEqual(await editado.json(), { versao: 2 });
  assert.equal((await call('PUT', `/api/projetos/${id}`, login, { nome: 'Outro', descricao: '', versao: 1 })).status, 409);
  assert.deepEqual(
    await (await call('PUT', `/api/projetos/${id}`, login, { nome: 'Projeto fictício B', descricao: '', versao: 2 })).json(),
    {
      semMudanca: true,
    },
  );

  assert.equal((await call('POST', `/api/projetos/${id}/arquivar`, login, { justificativa: 'curta', versao: 2 })).status, 400);
  const arquivado = await call('POST', `/api/projetos/${id}/arquivar`, login, {
    justificativa: 'Justificativa fictícia de arquivamento',
    versao: 2,
  });
  assert.deepEqual(await arquivado.json(), { versao: 3, situacao: 'ARQUIVADO' });
  assert.equal((await call('PUT', `/api/projetos/${id}`, login, { nome: 'Projeto fictício C', descricao: '', versao: 3 })).status, 409);

  const ativos = await (await call('GET', '/api/projetos', login)).json();
  assert.equal(ativos.itens.length, 0);
  const arquivados = await (await call('GET', '/api/projetos?situacao=ARQUIVADO', login)).json();
  assert.deepEqual(
    arquivados.itens.map((p) => [p.nome, p.justificativa]),
    [['Projeto fictício B', 'Justificativa fictícia de arquivamento']],
  );

  const reativado = await call('POST', `/api/projetos/${id}/reativar`, login, {
    justificativa: 'Justificativa fictícia de reativação',
    versao: 3,
  });
  assert.deepEqual(await reativado.json(), { versao: 4, situacao: 'ATIVO' });

  const trilha = await query(
    "SELECT `operation` FROM `audit_entries` WHERE `entity_type` = 'projeto' AND `entity_id` = ? ORDER BY `seq`",
    id,
  );
  assert.equal(trilha.length, 4);
  const historico = await (await call('GET', `/api/projetos/${id}/historico`, login)).json();
  assert.ok(historico.itens.length >= 4, JSON.stringify(historico).slice(0, 200));

  assert.equal((await call('GET', `/api/projetos/${randomUUID()}`, login)).status, 404);
  assert.equal((await call('GET', `/api/projetos/${id}`, 'diretoria.ficticio')).status, 403);
});

test('NSI36-IT-03 MySQL: regras do SIGA v39.68 — parâmetros, etapas, status, diário, saídas e importação da planilha', async () => {
  const login = 'operador.ficticio';
  if ((await call('GET', '/api/projetos', login)).status === 403) await grantOperador();

  // Sem os parâmetros do GEP: o avanço fica sem conta (aviso) e a pauta pede a janela.
  const sem = await (await call('GET', '/api/projetos', login)).json();
  assert.match(sem.problemaPesos, /Sem peso vigente/);
  assert.equal((await call('GET', '/api/projetos/pauta', login)).status, 409);

  // Os parâmetros entram pelo caminho de sempre: pedido do OPERADOR, aprovado pelo APROVADOR (valores fictícios de teste).
  const pesos = { abertura: 5, diagnostico: 10, planejamento: 15, execucao: 50, testes: 10, entrega: 5, pos_implantacao: 5 };
  const lote = await call('POST', '/api/parametros/lote', login, {
    itens: [
      ...Object.entries(pesos).map(([k, v]) => ({ chave: `projetos.peso_${k}`, valor: String(v) })),
      { chave: 'projetos.dias_sem_atualizacao', valor: '15' },
      { chave: 'projetos.pauta_janela_dias', valor: '7' },
    ],
    inicio: '2026-01',
    justificativa: 'Parâmetros fictícios do GEP para o teste',
  });
  await approveSent(base, lote, [await cookieOf('aprovador.ficticio')]);

  const criado = await call('POST', '/api/projetos', login, {
    nome: 'Projeto fictício GEP',
    responsavel: 'Responsável fictício',
    prioridade: 'ALTA',
    orcamentoPrevisto: '2.000,00',
    orcamentoReal: '2.500,00',
  });
  assert.equal(criado.status, 201);
  const { id, codigo } = await criado.json();
  assert.match(codigo, /^GEP-\d{3}$/);
  const etapa = await call('PUT', `/api/projetos/${id}/etapas/3`, login, { pct: 50, responsavel: 'Equipe fictícia', versao: 1 });
  assert.deepEqual(await etapa.json(), { versao: 2 });
  assert.equal((await call('PUT', `/api/projetos/${id}/etapas/7`, login, { pct: 50, versao: 2 })).status, 404);
  let ficha = await (await call('GET', `/api/projetos/${id}`, login)).json();
  assert.deepEqual([ficha.avanco, ficha.fase, ficha.status], [25, 'Abertura', 'EM_ANDAMENTO']);
  assert.equal(ficha.etapas[3].responsavel, 'Equipe fictícia');
  assert.equal(ficha.catalogo.etapas.length, 7);

  assert.equal((await call('PUT', `/api/projetos/${id}/status`, login, { statusManual: 'BLOQUEADO', motivo: '', versao: 2 })).status, 400);
  await call('PUT', `/api/projetos/${id}/status`, login, { statusManual: 'BLOQUEADO', motivo: 'Aguardando material fictício', versao: 2 });
  const reg = await call('POST', `/api/projetos/${id}/diario`, login, { tipo: 'DECISAO', texto: 'Decisão fictícia', versao: 3 });
  assert.equal(reg.status, 201);
  const { id: registro } = await reg.json();
  const anulado = await call('POST', `/api/projetos/${id}/diario/${registro}/anular`, login, {
    justificativa: 'Registro fictício anulado',
    versao: 4,
  });
  assert.deepEqual(await anulado.json(), { versao: 5 });
  ficha = await (await call('GET', `/api/projetos/${id}`, login)).json();
  assert.equal(ficha.status, 'BLOQUEADO');
  assert.deepEqual(
    ficha.diario.map((d) => [d.tipo, d.anulado, d.motivoAnulacao]),
    [['DECISAO', true, 'Registro fictício anulado']],
  );
  assert.equal(Number((await query('SELECT COUNT(*) AS n FROM `projeto_diario` WHERE `projeto_id` = ?', id))[0].n), 1);

  // Saídas: pauta (tela, texto, .eml), texto da ficha, resumo em PDF e planilha. Nada é enviado.
  const pauta = await (await call('GET', '/api/projetos/pauta', login)).json();
  assert.ok(pauta.grupos.find((g) => g.chave === 'BLOQUEADOS').itens.some((i) => i.id === id));
  assert.match(pauta.texto, /Reunião semanal de projetos \(GEP\)/);
  const eml = await call('GET', '/api/projetos/pauta.eml', login);
  assert.equal(eml.headers.get('content-type'), 'message/rfc822');
  assert.match(await eml.text(), /^Subject: =\?UTF-8\?B\?.*\r\nX-Unsent: 1\r\n/);
  assert.match((await (await call('GET', `/api/projetos/${id}/texto`, login)).json()).texto, /Status: Bloqueado/);
  const pdf = await call('GET', '/api/projetos/resumo.pdf?mes=2026-12', login);
  assert.equal(pdf.headers.get('content-type'), 'application/pdf');
  assert.equal(
    Buffer.from(await pdf.arrayBuffer())
      .subarray(0, 4)
      .toString(),
    '%PDF',
  );
  assert.equal((await call('GET', '/api/projetos/resumo.pdf?mes=2026-13', login)).status, 400);
  const xlsx = await call('GET', '/api/projetos/planilha.xlsx', login);
  assert.match(xlsx.headers.get('content-disposition'), /Pulso-Projetos-GEP-\d{4}-\d{2}\.xlsx/);
  assert.equal(
    Buffer.from(await xlsx.arrayBuffer())
      .subarray(0, 2)
      .toString(),
    'PK',
  );

  // Importação da planilha GEP fictícia: prévia (nada gravado), depois a importação.
  const arquivo = planilhaGepFicticia().toString('base64');
  const antes = Number((await query('SELECT COUNT(*) AS n FROM `projetos`'))[0].n);
  const previa = await (await call('POST', '/api/projetos/importacao/previa', login, { arquivo, nome: 'gep-ficticia.xlsx' })).json();
  assert.deepEqual([previa.novos, previa.erros], [2, []]);
  assert.equal(Number((await query('SELECT COUNT(*) AS n FROM `projetos`'))[0].n), antes);
  assert.equal((await call('POST', '/api/projetos/importacao', 'diretoria.ficticio', { arquivo })).status, 403);
  assert.equal((await call('POST', '/api/projetos/importacao', login, { arquivo: 'não é base64' })).status, 400);
  const feito = await call('POST', '/api/projetos/importacao', login, { arquivo, nome: 'gep-ficticia.xlsx' });
  assert.equal(feito.status, 200, await feito.clone().text());
  const lista = await (await call('GET', '/api/projetos?busca=GEP-901', login)).json();
  const imp = lista.itens[0];
  assert.deepEqual(
    [imp.nome, imp.prioridade, imp.orcamentoPrevistoCentavos, imp.orcamentoRealCentavos],
    ['Projeto fictício importado 1', 'ALTA', 150050, 120000],
  );
  assert.deepEqual(
    imp.etapas.map((e) => e.pct),
    [100, 100, 100, 50, 0, 0, 0],
  );
  assert.equal(imp.riscosAbertos, 1);
  const bloqueado = (await (await call('GET', '/api/projetos?busca=GEP-902', login)).json()).itens[0];
  assert.deepEqual([bloqueado.status, bloqueado.statusMotivo, bloqueado.prioridade], ['BLOQUEADO', 'importado da planilha', 'MEDIA']);
  // De novo, a mesma planilha: nada muda (o % só sobe, o risco igual não se repete).
  const denovo = await (await call('POST', '/api/projetos/importacao/previa', login, { arquivo })).json();
  assert.deepEqual([denovo.novos, denovo.atualizados], [0, 0]);
});
