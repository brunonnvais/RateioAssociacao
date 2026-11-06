// E3 — Energia G1+G2 no navegador real (Edge), servidor real e banco de TESTE pulso_test_e2e. O OPERADOR cadastra uma categoria
// pela tela (com a descrição para o cliente) e o APROVADOR aprova; no mês, lança custos e consumos (o campo com erro recebe o
// foco), grava de novo sem mexer ("nenhuma alteração") e calcula. Prints em 390×844 em docs/qa/e3-celular/. Clientes CLI-xx.
import { mkdirSync } from 'node:fs';
import { test, expect } from '@playwright/test';
import { openSession, submitViaApi } from './e2e-approvals.js';
import { deleteE2EApprovals } from './e2e-cleanup.js';

const PRINTS = 'docs/qa/e3-celular';
const errors = new WeakMap();
const expected = new WeakMap();

test.describe.configure({ mode: 'serial' });
test.beforeAll(() => mkdirSync(PRINTS, { recursive: true }));
test.afterAll(async () => {
  await deleteE2EApprovals();
});

test.beforeEach(async ({ page }) => {
  errors.set(page, []);
  expected.set(page, ['/api/usuarios/me']);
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

const getJson = (page, url) => page.evaluate(async (path) => (await fetch(path)).json(), url);
const post = (page, url, body) =>
  page.evaluate(
    async ({ path, payload }) =>
      (await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload) })).status,
    { path: url, payload: body },
  );

/** Print em 390×844 depois que o conteúdo (`ready`, um texto da tela) carregou. */
async function screenshot(page, name, ready) {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload();
  await page.getByText(ready).first().waitFor();
  await page.evaluate(() => document.fonts.ready);
  const widths = await page.evaluate(() => ({
    scroll: document.documentElement.scrollWidth,
    client: document.documentElement.clientWidth,
  }));
  expect(widths.scroll, 'rolagem horizontal').toBeLessThanOrEqual(widths.client);
  await page.evaluate(() => {
    document.activeElement?.blur();
    window.scrollTo(0, 0);
  });
  await page.screenshot({ path: `${PRINTS}/${name}.png`, fullPage: true });
  await page.setViewportSize({ width: 1280, height: 800 });
}

test('Energia G1+G2: categoria pela tela, custos e consumos, gravar de novo sem mexer, calcular; 390×844', async ({
  page,
  browser,
}, testInfo) => {
  const approver = await openSession(browser, 'aprovador.ficticio', testInfo.project.use.baseURL);
  await page.goto('/login');
  await page.getByLabel('Usuário').fill('operador.ficticio');
  await page.getByLabel('Senha').fill(process.env.PULSO_E2E_PASSWORD);
  await page.getByRole('button', { name: 'Acessar' }).click();
  await expect(page).toHaveURL(/\/$/);

  // Um mês com o G1+G2 lançável; senão, abre o seguinte ao último.
  const months = (await getJson(page, '/api/competencias')).itens.sort((a, b) => a.mes.localeCompare(b.mes));
  let month = months.findLast((c) => c.rateios.some((r) => r.rateio === 'G1G2' && r.estado !== 'FECHADO'))?.mes;
  if (!month) {
    const last = months.at(-1)?.mes;
    month = last ? new Date(Date.UTC(Number(last.slice(0, 4)), Number(last.slice(5)), 1)).toISOString().slice(0, 7) : '2026-10';
    expect(await post(page, '/api/competencias', { mes: month })).toBe(200);
  }

  const clientName = 'CLI-22';
  if (!(await getJson(page, '/api/clientes/opcoes')).itens.some((c) => c.nome === clientName)) {
    await approver.decide(await submitViaApi(page, 'POST', '/api/clientes', { nome: clientName }));
  }

  // Cadastro pela tela.
  await page.getByRole('link', { name: 'Cadastros do G1+G2' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Cadastros do G1+G2');
  const categories = page.getByRole('region', { name: 'Categorias de custo do G1+G2' });
  const listed = (await getJson(page, '/api/g1g2/cadastros')).categorias;
  const existing = listed.map((c) => c.nome);

  // QA da E4 na tela, defeito 6: a ordem vem com o próximo número; erro abre o formulário e leva o foco ao campo.
  expected.get(page).push('(Bad Request) http://127.0.0.1:5191/api/g1g2/cadastros/categorias');
  await categories.getByText('Nova categoria de custo').click();
  const nextOrder = listed.reduce((max, c) => Math.max(max, c.ordem), 0) + 1;
  await expect(categories.getByLabel('Ordem na lista')).toHaveValue(String(nextOrder));
  await categories.getByLabel('Justificativa').fill('Sem nome');
  await categories.getByRole('button', { name: 'Enviar para aprovação' }).click();
  await expect(page.getByRole('alert')).toBeVisible();
  await expect(categories.getByLabel('Nome')).toBeFocused();
  await expect(categories.getByLabel('Nome')).toHaveAttribute('aria-invalid', 'true');
  await categories.getByText('Nova categoria de custo').click(); // recolhe de novo para o fluxo abaixo

  if (!existing.includes('ENEL E2E')) {
    await categories.getByText('Nova categoria de custo').click();
    await categories.getByLabel('Nome').fill('ENEL E2E');
    await categories.getByLabel('Ordem na lista').fill('1');
    await categories.getByLabel('Descrição para o cliente (demonstrativo)').fill('ENEL TUSD');
    await categories.getByLabel('Vale a partir de (mês)').fill(month);
    await categories.getByLabel('Justificativa').fill('Cadastro inicial');
    await categories.getByRole('button', { name: 'Enviar para aprovação' }).click();
    await expect(page).toHaveURL(/\/aprovacoes\/[A-Za-z0-9-]+$/);
    await approver.decide(page.url().split('/').pop());
  }

  if (!existing.includes('Mercado Livre E2E')) {
    await approver.decide(
      await submitViaApi(page, 'POST', '/api/g1g2/cadastros/categorias', {
        nome: 'Mercado Livre E2E',
        ordem: 2,
        inicio: month,
        justificativa: 'Teste E2E',
      }),
    );
  }

  await page.goto('/g1g2/cadastros');
  await expect(categories.getByText('Descrição para o cliente: ENEL TUSD').first()).toBeVisible();
  await screenshot(page, '01-cadastros-do-g1g2', 'Descrição para o cliente: ENEL TUSD');

  // Mês.
  await page.goto(`/competencias/${month}`);
  await page.getByRole('link', { name: 'Abrir Energia G1+G2 do mês' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(`Energia G1+G2 — ${month.slice(5)}/${month.slice(0, 4)}`);
  expected.get(page).push(`(Bad Request) http://127.0.0.1:5191/api/g1g2/meses/${month}/entradas/custos`);
  const enel = page.getByLabel('ENEL E2E (R$)');
  await enel.fill('1.234');
  await page.getByLabel('Mercado Livre E2E (R$)').fill('150.441,33');
  await page.getByRole('button', { name: 'Gravar custos' }).click();
  await expect(enel).toBeFocused();
  await expect(enel).toHaveAttribute('aria-invalid', 'true');
  await enel.fill('131.250,52');
  await page.getByRole('button', { name: 'Gravar custos' }).click();
  await expect(page.locator('.pf-flash')).toContainText('Seção gravada');

  await page.locator('summary', { hasText: 'Consumos (kWh)' }).click();
  const rows = page.getByRole('group', { name: /^Cliente \d+$/ });
  if ((await rows.count()) === 0) await page.getByRole('button', { name: 'Adicionar cliente' }).click();
  const first = page.getByRole('group', { name: 'Cliente 1', exact: true });
  await first.getByLabel('Cliente').selectOption({ label: clientName });
  await first.getByLabel('kWh do mês').fill('263.831,03');
  await page.getByRole('button', { name: 'Gravar consumos' }).click();
  await expect(page.locator('.pf-flash')).toContainText('Seção gravada');

  // Ida e volta: gravar de novo sem mexer.
  await page.reload();
  await expect(page.getByLabel('ENEL E2E (R$)')).toHaveValue('131.250,52');
  await page.getByRole('button', { name: 'Gravar custos' }).click();
  await expect(page.locator('.pf-flash')).toHaveText('Nenhuma alteração para gravar.');

  // Cálculo: o cliente leva o total de custos das categorias do mês (pool único; Σ = total).
  const calculation = page.getByRole('region', { name: 'Cálculo' });
  await calculation.getByRole('button', { name: /^Calcular/ }).click();
  await expect(page.locator('.pf-flash')).toContainText('Cálculo gravado (versão');
  const view = await getJson(page, `/api/g1g2/meses/${month}/calculo`);
  const line = view.calculo.linhas.find((l) => l.cliente === clientName);
  expect(line.total).toBe(view.calculo.resumo.totalCustos);
  expect(line.pct).toBe('100,00%');
  await expect(calculation.getByText(`${clientName} — ${line.total}`)).toBeVisible();

  await screenshot(page, '02-energia-g1g2-do-mes', 'Hash das entradas');
  await approver.close();
});
