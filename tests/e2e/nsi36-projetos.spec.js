// NSI-36 (PROJETOS/GEP) no navegador real (Edge), servidor real (PULSO_ENV=test) e banco de TESTE pulso_test_e2e.
// Nenhum perfil oficial tem o módulo (aguardando Pedro, GEP-4): primeiro o OPERADOR não vê nada; depois o ADMIN pede
// "Projetos × ver/criar/editar" para o OPERADOR, o admin2 aprova, e o OPERADOR cria, altera, arquiva e reativa um projeto
// pela tela. No fim a matriz do OPERADOR volta ao que era (os outros specs dependem dela). Dados FICTÍCIOS.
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
  await expect(page.getByRole('note')).toContainText('Módulo em construção');
  await page.getByRole('link', { name: 'Novo projeto' }).click();
  await page.getByRole('button', { name: 'Criar projeto' }).click();
  await expect(page.locator('#pf-projeto-nome-erro')).toBeVisible();
  await page.getByLabel('Nome').fill(nome);
  await page.getByLabel('Descrição (opcional)').fill('Descrição fictícia\nsegunda linha');
  await page.getByRole('button', { name: 'Criar projeto' }).click();
  await expect(page.locator('.pf-flash')).toHaveText('Projeto criado.');
  await expect(page.locator('.pf-projeto-nome')).toHaveText(nome);

  await page.getByLabel('Nome').fill(`${nome} B`);
  await page.getByRole('button', { name: 'Gravar alterações' }).click();
  await expect(page.locator('.pf-flash')).toHaveText('Alteração gravada.');
  await expect(page.locator('.pf-projeto-nome')).toHaveText(`${nome} B`);

  await page.getByRole('button', { name: 'Arquivar' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Justificativa (10 a 500 caracteres)').fill('curta');
  await dialog.getByRole('button', { name: 'Arquivar' }).click();
  await expect(dialog.locator('.pf-field-error')).toBeVisible();
  await dialog.getByLabel('Justificativa (10 a 500 caracteres)').fill('Justificativa fictícia de arquivamento');
  await dialog.getByRole('button', { name: 'Arquivar' }).click();
  await expect(page.locator('.pf-flash')).toHaveText('Projeto arquivado.');
  await expect(page.getByRole('button', { name: 'Gravar alterações' })).toHaveCount(0); // arquivado não se altera

  await page.getByRole('link', { name: 'Voltar aos projetos' }).last().click();
  await expect(page.getByRole('link', { name: `${nome} B` })).toHaveCount(0); // a lista abre nos ativos
  await page.getByLabel('Situação').selectOption('ARQUIVADO');
  await page.getByRole('link', { name: `${nome} B` }).click();
  await page.getByRole('button', { name: 'Reativar' }).click();
  await page.getByRole('dialog').getByLabel('Justificativa (10 a 500 caracteres)').fill('Justificativa fictícia de reativação');
  await page.getByRole('dialog').getByRole('button', { name: 'Reativar' }).click();
  await expect(page.locator('.pf-flash')).toHaveText('Projeto reativado.');
  await expect(page.locator('.pf-history-list > li')).toHaveCount(4);
});
