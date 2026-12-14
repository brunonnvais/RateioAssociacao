// E2 — cadastros do G3 no navegador real (Edge), servidor real e banco de TESTE pulso_test_e2e. O OPERADOR cadastra pela tela
// uma linha do espelho, uma categoria e um relógio, com vigência e justificativa (DA-49); o APROVADOR aprova. Depois, a tela em 390×844 sem rolagem horizontal,
// com o print em docs/qa/e2-celular/. Clientes FICTÍCIOS (CLI-xx). Sem retry.
import { mkdirSync } from 'node:fs';
import { test, expect } from '@playwright/test';
import { openSession, submitViaApi } from './e2e-approvals.js';
import { deleteE2EApprovals } from './e2e-cleanup.js';

const PRINTS = 'docs/qa/e2-celular';
const errors = new WeakMap();
const expected = new WeakMap(); // trechos de erro de console esperados (a recusa pedida de propósito)

test.describe.configure({ mode: 'serial' });
test.beforeAll(() => mkdirSync(PRINTS, { recursive: true }));
test.afterAll(async () => {
  await deleteE2EApprovals();
});

test.beforeEach(async ({ page }) => {
  errors.set(page, []);
  expected.set(page, ['/api/usuarios/me']); // 401 antes do login
  page.on('console', (message) => {
    if (message.type() !== 'error') return;
    const where = `${message.text()} ${message.location().url}`;
    if (!expected.get(page).some((fragment) => where.includes(fragment))) errors.get(page).push(where);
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

async function sentForApproval(page) {
  await expect(page).toHaveURL(/\/aprovacoes\/[A-Za-z0-9-]+$/);
  return page.url().split('/').pop();
}

test('cadastros do G3 pela tela: linha do espelho, categoria e relógio vão para a fila; 390×844 sem rolagem horizontal', async ({
  page,
  browser,
}, testInfo) => {
  expected.get(page).push('(Bad Request) http://127.0.0.1:5191/api/g3/cadastros/categorias'); // "entra em A" de propósito
  const approver = await openSession(browser, 'aprovador.ficticio', testInfo.project.use.baseURL);
  await signIn(page, 'operador.ficticio');
  // Um cliente para o destino do relógio (pela API; o cadastro de clientes já tem o próprio E2E).
  const clientName = 'CLI-20';
  const exists = await page.evaluate(
    async (name) => (await (await fetch('/api/clientes/opcoes')).json()).itens.some((c) => c.nome === name),
    clientName,
  );
  if (!exists) await approver.decide(await submitViaApi(page, 'POST', '/api/clientes', { nome: clientName }));

  await page.getByRole('link', { name: 'Cadastros do G3' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Cadastros do G3');

  const lines = page.getByRole('region', { name: 'Linhas do espelho da fatura ENEL' });
  await lines.getByText('Nova linha do espelho').click();
  await lines.getByLabel('Nome').fill('Consumo ponta TUSD');
  await lines.getByLabel('Ordem na lista').fill('5');
  await lines.getByLabel('Unidade da quantidade').selectOption('kWh');
  await lines.getByLabel('Papel na tarifa').selectOption('KWH_PONTA');
  await lines.getByLabel('Justificativa').fill('Cadastro inicial');
  await lines.getByRole('button', { name: 'Enviar para aprovação' }).click();
  await approver.decide(await sentForApproval(page));

  await page.goto('/g3/cadastros');
  const costs = page.getByRole('region', { name: 'Categorias de custo do G3' });
  await costs.getByText('Nova categoria de custo').click();
  await costs.getByLabel('Nome').fill('Mercado Livre');
  await costs.getByLabel('Ordem na lista').fill('2');
  await costs.getByLabel('Papel no cálculo').selectOption('MERCADO_LIVRE');
  await costs.getByLabel('Justificativa').fill('Cadastro inicial');
  await costs.getByRole('button', { name: 'Enviar para aprovação' }).click(); // sem "entra em A": recusado (SIGA)
  await expect(page.getByRole('alert')).toContainText('entra em A');
  await costs.getByLabel('Entra em A (custo da conta)').check();
  await costs.getByRole('button', { name: 'Enviar para aprovação' }).click();
  await approver.decide(await sentForApproval(page));

  await page.goto('/g3/cadastros');
  const meters = page.getByRole('region', { name: 'Relógios internos' });
  await meters.getByText('Novo relógio').click();
  await meters.getByLabel('Nome').fill('Relógio 3');
  await meters.getByLabel('Ordem na lista').fill('3');
  await meters.getByLabel('Unidade', { exact: true }).selectOption('KWH');
  await meters.getByLabel('Destino do valor').selectOption('CLIENTE');
  await meters.getByLabel('Cliente (destino "um cliente")').selectOption({ label: clientName });
  await meters.getByLabel('Justificativa').fill('Cadastro inicial');
  await meters.getByRole('button', { name: 'Enviar para aprovação' }).click();
  await approver.decide(await sentForApproval(page));

  await page.goto('/g3/cadastros');
  await expect(lines.getByText(/^\d+\. Consumo ponta TUSD$/)).toBeVisible(); // o número é a posição na lista (QA da E6, parte 2)
  await expect(costs.getByText('Entra em A', { exact: true }).first()).toBeVisible();
  await expect(meters.getByText(`Destino: ${clientName}`).first()).toBeVisible();
  // DA-49: cada item mostra a vigência e o histórico; a vigência ainda não usada em mês fechado pode ser cancelada.
  await expect(lines.getByText(/^Vigência: desde \d{2}\/\d{4}$/)).toBeVisible();
  // Teste do Pedro (12/12), item 11: o "Cancelar vigência" fica à vista no cartão, sem abrir o histórico.
  await expect(lines.getByRole('button', { name: /^Cancelar vigência \(desde \d{2}\/\d{4}\)$/ })).toBeVisible();
  await lines.getByText('Vigências (1)').click();
  await expect(lines.getByText('Justificativa: Cadastro inicial')).toBeVisible();

  // QA da E2, item 5: a lista de vigências mostra todos os campos e o que mudou, inclusive a ordem.
  const { linhas } = await page.evaluate(async () => (await fetch('/api/g3/cadastros')).json());
  const start = linhas.find((l) => l.nome === 'Consumo ponta TUSD').inicio;
  const next = new Date(Date.UTC(Number(start.slice(0, 4)), Number(start.slice(5)), 1)).toISOString().slice(0, 7);
  const card = lines.locator('li.pf-list-card', { hasText: /^\d+\. Consumo ponta TUSD/ });
  await card.getByRole('button', { name: 'Editar Consumo ponta TUSD' }).click();
  await card.getByLabel('Ordem na lista').fill('1');
  await card.getByLabel('Vale a partir de (mês)').fill(next);
  await card.locator('form.pf-form').getByLabel('Justificativa').fill('Reordenar o espelho');
  await card.getByRole('button', { name: 'Enviar para aprovação' }).click();
  await approver.decide(await sentForApproval(page));
  await page.goto('/g3/cadastros');
  await lines.getByText('Vigências (2)').click();
  await expect(lines.getByText('Mudou: ordem', { exact: true })).toBeVisible();
  await expect(lines.getByText('Ordem: 1', { exact: true })).toBeVisible();
  await expect(lines.getByText('Ordem: 5', { exact: true }).first()).toBeVisible();

  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload();
  await expect(meters.getByText(`Destino: ${clientName}`).first()).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  const widths = await page.evaluate(() => ({
    scroll: document.documentElement.scrollWidth,
    client: document.documentElement.clientWidth,
  }));
  expect(widths.scroll, 'rolagem horizontal').toBeLessThanOrEqual(widths.client);
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: `${PRINTS}/01-cadastros-do-g3.png`, fullPage: true });
  await approver.close();
});
