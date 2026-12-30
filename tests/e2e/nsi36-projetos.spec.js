// NSI-36 (PROJETOS/GEP) no navegador real (Edge), servidor real (PULSO_ENV=test) e banco de TESTE pulso_test_e2e.
// Nenhum perfil oficial tem o módulo (GEP-4): primeiro o OPERADOR não vê nada; depois o ADMIN pede "Projetos ×
// ver/criar/editar" para o OPERADOR, o admin2 aprova, e o OPERADOR cria, altera, arquiva e reativa um projeto, mexe no status,
// nas etapas e no diário, troca as vistas da carteira, abre a pauta e importa uma planilha GEP fictícia pela tela. No fim a
// matriz do OPERADOR volta ao que era (os outros specs dependem dela). Dados FICTÍCIOS.
import { planilhaGepFicticia } from '../helpers/planilha-gep-ficticia.js';
import { test, expect } from '@playwright/test';
import { openSession } from './e2e-approvals.js';
import { deleteE2EApprovals } from './e2e-cleanup.js';

let approver;
let admin;
let original;

const api = (page, method, path, body) =>
  page.evaluate(
    async ({ verb, url, payload }) => {
      const response = await fetch(url, {
        method: verb,
        headers: payload === undefined ? {} : { 'content-type': 'application/json' },
        body: payload === undefined ? undefined : JSON.stringify(payload),
      });
      return { status: response.status, body: await response.json().catch(() => ({})) };
    },
    { verb: method, url: path, payload: body },
  );

async function operador(page) {
  const { body } = await api(page, 'GET', '/api/perfis?busca=OPERADOR');
  const item = body.itens.find((row) => row.codigo === 'OPERADOR');
  return (await api(page, 'GET', `/api/perfis/${item.id}`)).body;
}

const granted = (detail) =>
  detail.matriz.flatMap((entry) => entry.acoes.filter((a) => a.concedida).map((a) => ({ modulo: entry.modulo, acao: a.acao })));

async function setMatrix(permissoes) {
  const current = await operador(admin.page);
  const sent = await api(admin.page, 'PUT', `/api/perfis/${current.id}/permissoes`, { permissoes, versao: current.versao });
  expect(sent.status, JSON.stringify(sent.body)).toBe(202);
  await approver.decide(sent.body.aprovacao);
}

test.beforeAll(async ({ browser }, testInfo) => {
  approver = await openSession(browser, 'admin2.ficticio', testInfo.project.use.baseURL);
  admin = await openSession(browser, 'admin.ficticio', testInfo.project.use.baseURL);
  original = granted(await operador(admin.page));
});

test.afterAll(async () => {
  if (admin && original) {
    const current = granted(await operador(admin.page));
    if (current.length !== original.length) await setMatrix(original);
  }

  await admin?.close();
  await approver?.close();
  await deleteE2EApprovals();
});

const errors = new WeakMap();
const expected = new WeakMap();

test.beforeEach(async ({ page }) => {
  errors.set(page, []);
  expected.set(page, ['/api/usuarios/me']);
  page.on('console', (message) => {
    const where = `${message.text()} ${message.location().url}`;
    if (message.type() === 'error' && !expected.get(page).some((fragment) => where.includes(fragment))) errors.get(page).push(where);
  });
  page.on('pageerror', (error) => errors.get(page).push(error.message));
});

test.afterEach(async ({ page }) => {
  expect(errors.get(page), 'erros de console/página').toEqual([]);
});

async function signIn(page, login) {
  await page.goto('/login');
  await page.getByLabel('Usuário').fill(login);
  await page.getByLabel('Senha').fill(process.env.PULSO_E2E_PASSWORD);
  await page.getByRole('button', { name: 'Acessar' }).click();
  await expect(page).toHaveURL(/\/$/);
}

test('NSI36-E2E-01 sem a permissão (nenhum perfil oficial tem): sem menu, telas negadas e API 403', async ({ page }) => {
  expected.get(page).push('status of 403');
  await signIn(page, 'operador.ficticio');
  await expect(page.getByRole('navigation').getByRole('link', { name: 'Projetos', exact: true })).toBeHidden();
  expect((await api(page, 'GET', '/api/projetos')).status).toBe(403);
  expect((await api(page, 'POST', '/api/projetos', { nome: 'Projeto fictício' })).status).toBe(403);
  await page.goto('/projetos');
  await expect(page.getByText('Você não tem permissão para esta ação.')).toBeVisible();
  await page.goto('/projetos/novo');
  await expect(page.getByText('Você não tem permissão para criar projetos.')).toBeVisible();
});

test('NSI36-E2E-02 com a permissão aprovada: criar (erro no campo), alterar, arquivar com justificativa, reativar e histórico', async ({
  page,
}) => {
  expected.get(page).push('status of 400');
  await setMatrix([...original, ...['view', 'create', 'edit'].map((acao) => ({ modulo: 'projetos', acao }))]);
  await signIn(page, 'operador.ficticio');
  const nome = `Projeto fictício ${Date.now().toString(36)}`;

  await page.getByRole('navigation').getByRole('link', { name: 'Projetos', exact: true }).click();
  await expect(page).toHaveURL(/\/projetos$/);
  await expect(page.getByRole('region', { name: 'Indicadores (clique para filtrar)' })).toBeVisible();
  await page.getByRole('link', { name: 'Novo projeto' }).click();
  await page.getByRole('button', { name: 'Criar projeto' }).click();
  await expect(page.locator('#pf-projeto-nome-erro')).toBeVisible();
  await page.getByLabel('Nome').fill(nome);
  await page.getByLabel('Responsável').fill('Responsável fictício E2E');
  await page.getByLabel('Término previsto').fill('2027-06-30');
  await page.getByLabel('Orçamento previsto (R$)').fill('1.234,56');
  await page.getByLabel('Descrição (opcional)').fill('Descrição fictícia\nsegunda linha');
  await page.getByRole('button', { name: 'Criar projeto' }).click();
  await expect(page.locator('.pf-flash')).toHaveText(/^Projeto GEP-\d{3,} criado\.$/);
  await expect(page.locator('.pf-projeto-nome')).toHaveText(nome);

  await page.getByLabel('Nome').fill(`${nome} B`);
  await page.getByRole('button', { name: 'Gravar dados do projeto' }).click();
  await expect(page.locator('.pf-flash')).toHaveText('Dados gravados.');
  await expect(page.locator('.pf-projeto-nome')).toHaveText(`${nome} B`);

  await page.getByRole('button', { name: 'Arquivar' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Justificativa (10 a 500 caracteres)').fill('curta');
  await dialog.getByRole('button', { name: 'Arquivar' }).click();
  await expect(dialog.locator('.pf-field-error')).toBeVisible();
  await dialog.getByLabel('Justificativa (10 a 500 caracteres)').fill('Justificativa fictícia de arquivamento');
  await dialog.getByRole('button', { name: 'Arquivar' }).click();
  await expect(page.locator('.pf-flash')).toHaveText('Projeto arquivado.');
  await expect(page.getByRole('button', { name: 'Gravar dados do projeto' })).toHaveCount(0); // arquivado não se altera

  await page.getByRole('link', { name: 'Voltar aos projetos' }).last().click();
  await expect(page.getByRole('link', { name: `${nome} B` })).toHaveCount(0); // a lista abre nos ativos
  await page.getByLabel('Situação').selectOption('ARQUIVADO');
  await page.getByRole('link', { name: `${nome} B` }).click();
  await page.getByRole('button', { name: 'Reativar' }).click();
  await page.getByRole('dialog').getByLabel('Justificativa (10 a 500 caracteres)').fill('Justificativa fictícia de reativação');
  await page.getByRole('dialog').getByRole('button', { name: 'Reativar' }).click();
  await expect(page.locator('.pf-flash')).toHaveText('Projeto reativado.');
  await expect(page.locator('.pf-history-list > li')).toHaveCount(4);

  // Status manual: sem motivo, erro no campo; com motivo, grava e a ficha mostra.
  await page.getByLabel('Status do projeto').selectOption('BLOQUEADO');
  await page.getByRole('button', { name: 'Gravar status' }).click();
  await expect(page.locator('#pf-projeto-status-motivo-erro')).toBeVisible();
  await page.getByLabel('Motivo (obrigatório no status manual)').fill('Aguardando peça fictícia');
  await page.getByRole('button', { name: 'Gravar status' }).click();
  await expect(page.locator('.pf-flash')).toHaveText('Status gravado.');
  await expect(page.locator('.pf-gep-ficha-topo')).toContainText('Aguardando peça fictícia');

  // Etapa: Abertura a 100% (a fase passa a Diagnóstico).
  await page.getByLabel('Percentual — Abertura').selectOption('100');
  await page.getByRole('button', { name: 'Gravar a etapa Abertura' }).click();
  await expect(page.locator('.pf-flash')).toHaveText('Etapa Abertura gravada.');
  await expect(page.locator('.pf-gep-passos li').first()).toHaveAttribute('data-concluida', 'true');

  // Diário: registra um risco, resolve e anula (fica riscado, nada some).
  await page.getByLabel('Tipo').selectOption('RISCO');
  await page.getByLabel('Registro').fill('Risco fictício de atraso do fornecedor');
  await page.getByRole('button', { name: 'Registrar' }).click();
  await expect(page.locator('.pf-flash')).toHaveText('Registro gravado no diário.');
  await page.getByRole('button', { name: 'Marcar resolvido' }).click();
  await expect(page.locator('.pf-flash')).toHaveText('Registro resolvido.');
  await page.locator('.pf-gep-diario-item').getByRole('button', { name: 'Anular' }).click();
  await page.getByRole('dialog').getByLabel('Justificativa (10 a 500 caracteres)').fill('Registro fictício lançado por engano');
  await page.getByRole('dialog').getByRole('button', { name: 'Anular' }).click();
  await expect(page.locator('.pf-flash')).toHaveText('Registro anulado.');
  await expect(page.locator('.pf-gep-diario-item[data-anulado="true"]')).toContainText('Risco fictício de atraso do fornecedor');

  await page.getByText('Texto do projeto para WhatsApp').click();
  await expect(page.locator('#pf-projeto-texto')).toHaveValue(new RegExp(nome));

  // Carteira: o indicador "Bloqueado" filtra; as três vistas mostram o projeto.
  await page.getByRole('link', { name: 'Voltar aos projetos' }).last().click();
  await page.getByRole('button', { name: /Bloqueado/ }).click();
  await expect(page.locator('.pf-gep-card').filter({ hasText: `${nome} B` })).toContainText('Bloqueado');
  await page.getByRole('button', { name: 'Lista' }).click();
  await expect(page.getByRole('row').filter({ hasText: `${nome} B` })).toContainText('Diagnóstico');
  await page.getByRole('button', { name: 'Cronograma' }).click();
  await expect(
    page
      .locator('.pf-gep-crono-linha')
      .filter({ hasText: `${nome} B` })
      .locator('.pf-gep-barra'),
  ).toBeVisible();
});

test('NSI36-E2E-03 pauta e relatórios; importar a planilha GEP fictícia com prévia', async ({ page }) => {
  expected.get(page).push('status of 409');
  await signIn(page, 'operador.ficticio');
  await page.goto('/projetos/reunioes');
  await expect(page.getByRole('link', { name: 'Baixar a planilha GEP (Excel)' })).toHaveAttribute('href', '/api/projetos/planilha.xlsx');
  await expect(page.getByRole('link', { name: 'Baixar o resumo do mês (PDF)' })).toHaveAttribute('href', /resumo\.pdf\?mes=\d{4}-\d{2}$/);
  // Sem a janela da pauta (parâmetro com vigência, entra pela tela de Parâmetros com aprovação), a tela explica o que falta.
  await expect(page.getByText(/Defina a janela da pauta em Parâmetros|Pauta de \d{2}\/\d{2}\/\d{4}/)).toBeVisible();

  await page.goto('/projetos/importar');
  await page.getByLabel('Planilha GEP (.xlsx)').setInputFiles({
    name: 'gep-ficticia.xlsx',
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    buffer: planilhaGepFicticia(),
  });
  await expect(page.getByRole('heading', { name: 'Prévia (nada foi gravado ainda)' })).toBeVisible();
  await expect(page.getByRole('row').filter({ hasText: 'GEP-901' })).toBeVisible();
  await page.getByRole('button', { name: 'Importar' }).click();
  await expect(page.locator('.pf-flash')).toContainText('Planilha importada');
  await page.getByLabel('Buscar (código, nome, área, responsável)').fill('GEP-901');
  await expect(page.getByRole('link', { name: 'Projeto fictício importado 1' })).toBeVisible();
});
