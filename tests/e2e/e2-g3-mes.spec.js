// E2 — Energia G3 do mês no navegador real (Edge), servidor real e banco de TESTE pulso_test_e2e. A partir do detalhe da
// competência, o OPERADOR lança os campos do mês, o espelho e um consumo; um número ambíguo é recusado com a mensagem do
// leitor pt-BR. Depois, a tela em 390×844 sem rolagem horizontal, com o print em docs/qa/e2-celular/. Clientes FICTÍCIOS.
import { mkdirSync } from 'node:fs';
import { test, expect } from '@playwright/test';
import { openSession, submitViaApi } from './e2e-approvals.js';
import { deleteE2EApprovals } from './e2e-cleanup.js';

const PRINTS = 'docs/qa/e2-celular';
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
const send = (page, method, url, body) =>
  page.evaluate(
    async ({ verb, path, payload }) => {
      const response = await fetch(path, { method: verb, headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload) });
      return response.status;
    },
    { verb: method, path: url, payload: body },
  );

test('Energia G3 do mês: campos do mês, espelho e consumo pela tela; número ambíguo recusado; 390×844', async ({
  page,
  browser,
}, testInfo) => {
  const approver = await openSession(browser, 'aprovador.ficticio', testInfo.project.use.baseURL);
  await page.goto('/login');
  await page.getByLabel('Usuário').fill('operador.ficticio');
  await page.getByLabel('Senha').fill(process.env.PULSO_E2E_PASSWORD);
  await page.getByRole('button', { name: 'Acessar' }).click();
  await expect(page).toHaveURL(/\/$/);

  // Um mês com o G3 lançável (aberto ou em conferência); senão, abre o seguinte ao último.
  const months = (await getJson(page, '/api/competencias')).itens.sort((a, b) => a.mes.localeCompare(b.mes));
  let month = months.findLast((c) => c.rateios.some((r) => r.rateio === 'G3' && r.estado !== 'FECHADO'))?.mes;
  if (!month) {
    const last = months.at(-1)?.mes;
    month = last ? new Date(Date.UTC(Number(last.slice(0, 4)), Number(last.slice(5)), 1)).toISOString().slice(0, 7) : '2026-10';
    expect(await send(page, 'POST', '/api/competencias', { mes: month })).toBe(200);
  }

  // Cadastro mínimo que vale no mês (pela fila) e um cliente para o consumo.
  const entries = await getJson(page, `/api/g3/meses/${month}/entradas`);
  if (!entries.espelho.some((l) => l.nome === 'Demanda ponta E2E')) {
    const line = { nome: 'Demanda ponta E2E', unidade: 'kW', ordem: 20, inicio: month, justificativa: 'Teste E2E' };
    await approver.decide(await submitViaApi(page, 'POST', '/api/g3/cadastros/linhas', line));
  }

  if (!entries.custos.some((c) => c.nome === 'Encargo E2E')) {
    const category = { nome: 'Encargo E2E', entraEmA: true, ordem: 20, inicio: month, justificativa: 'Teste E2E' };
    await approver.decide(await submitViaApi(page, 'POST', '/api/g3/cadastros/categorias', category));
  }

  if (!entries.relogios.some((r) => r.nome === 'Relógio E2E')) {
    const meter = { nome: 'Relógio E2E', unidade: 'KWH', destino: 'NAO_COBRADO', ordem: 20, inicio: month, justificativa: 'Teste E2E' };
    await approver.decide(await submitViaApi(page, 'POST', '/api/g3/cadastros/relogios', meter));
  }

  const clientName = 'CLI-21';
  const clients = (await getJson(page, '/api/clientes/opcoes')).itens;
  if (!clients.some((c) => c.nome === clientName))
    await approver.decide(await submitViaApi(page, 'POST', '/api/clientes', { nome: clientName }));

  await page.goto(`/competencias/${month}`);
  await page.getByRole('link', { name: 'Abrir Energia G3 do mês' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(`Energia G3 — ${month.slice(5)}/${month.slice(0, 4)}`);

  await page.getByLabel('Fonte do CM % deste mês').selectOption('PLANILHA');
  await page.getByLabel('Manutenção designada (R$)').fill('5.544,33');
  await page.getByRole('button', { name: 'Gravar campos do mês' }).click();
  await expect(page.locator('.pf-flash')).toContainText('Seção gravada');
  await expect(page.getByLabel('Manutenção designada (R$)')).toHaveValue('5.544,33');

  expected.get(page).push(`(Bad Request) http://127.0.0.1:5191/api/g3/meses/${month}/entradas/espelho`);
  await page.locator('summary', { hasText: 'Espelho da fatura ENEL' }).click();
  const mirror = page.getByRole('group', { name: 'Demanda ponta E2E' });
  await mirror.getByLabel('Quantidade (kW)').fill('1.234'); // ambíguo: recusado
  await mirror.getByLabel('Valor (R$)').fill('48.000,00');
  await page.getByRole('button', { name: 'Gravar espelho' }).click();
  await expect(page.getByRole('alert')).toContainText('Valor ambíguo. Digite 1234 ou 1.234,00.');
  // QA da E2, item 4: a seção fica aberta, o campo com erro marcado, com a mensagem embaixo e o foco nele.
  const quantity = mirror.getByLabel('Quantidade (kW)');
  await expect(quantity).toBeFocused();
  await expect(quantity).toHaveAttribute('aria-invalid', 'true');
  await expect(mirror.locator('.pf-field-error:visible')).toHaveText('Demanda ponta E2E (kW): Valor ambíguo. Digite 1234 ou 1.234,00.');
  // QA da E4 na tela, defeito 3: um ponto com outra quantidade de dígitos pede vírgula (mensagem do servidor).
  await quantity.fill('1.5');
  await page.getByRole('button', { name: 'Gravar espelho' }).click();
  await expect(page.getByRole('alert')).toContainText('Use vírgula para os decimais (ex.: 1,5).');
  await quantity.fill('6.200,00');
  await page.getByRole('button', { name: 'Gravar espelho' }).click();
  await expect(page.locator('.pf-flash')).toContainText('Seção gravada');

  await page.locator('summary', { hasText: 'Custos do mês' }).click();
  // Dois ou mais pontos sem vírgula só podem ser milhar: aceito pelo servidor (QA da E4, defeito 3).
  await page.getByLabel('Encargo E2E (R$) — entra em A').fill('1.172.959');
  await page.getByRole('button', { name: 'Gravar custos' }).click();
  await expect(page.locator('.pf-flash')).toContainText('Seção gravada');
  await page.locator('summary', { hasText: 'Leituras dos relógios' }).click();
  await page.getByLabel('Relógio E2E — kWh direto').fill('5.742.718');
  await page.getByRole('button', { name: 'Gravar leituras' }).click();
  await expect(page.locator('.pf-flash')).toContainText('Seção gravada');

  // QA da E2, defeito 1: o que a tela mostra volta igual. Recarregar e gravar de novo sem mexer = "nenhuma alteração".
  await page.reload();
  for (const [summary, button, label, shown] of [
    ['Espelho da fatura ENEL', 'Gravar espelho', null, null],
    ['Custos do mês', 'Gravar custos', 'Encargo E2E (R$) — entra em A', '1.172.959,00'],
    ['Leituras dos relógios', 'Gravar leituras', 'Relógio E2E — kWh direto', '5742718'],
  ]) {
    await page.locator('summary', { hasText: summary }).click();
    if (label) await expect(page.getByLabel(label)).toHaveValue(shown);
    await page.getByRole('button', { name: button }).click();
    await expect(page.locator('.pf-flash')).toHaveText('Nenhuma alteração para gravar.');
  }

  await page.locator('summary', { hasText: 'Espelho da fatura ENEL' }).click();
  const reloaded = page.getByRole('group', { name: 'Demanda ponta E2E' });
  await expect(reloaded.getByLabel('Quantidade (kW)')).toHaveValue('6200');
  await expect(reloaded.getByLabel('Valor (R$)')).toHaveValue('48.000,00');

  await page.locator('summary', { hasText: 'Consumos e CM % da planilha' }).click();
  await page.getByRole('button', { name: 'Adicionar cliente' }).click();
  const consumption = page.getByRole('group', { name: 'Cliente 1', exact: true });
  await consumption.getByLabel('Cliente').selectOption({ label: clientName });
  await consumption.getByLabel('Apoio (kWh)').fill('177.866,12');
  await consumption.getByLabel('CM (kWh)').fill('750.821,38');
  await consumption.getByLabel('CM % da planilha').fill('16,171569309944184');
  await consumption.getByLabel('SEM 1 (kWh)').fill('148.368,55');
  await page.getByRole('button', { name: 'Gravar consumos' }).click();
  await expect(page.locator('.pf-flash')).toContainText('Seção gravada');

  // Cálculo: neste mês não há kWh ponta/fora ponta nem os parâmetros do G3 → não fecha (DA-08), lista o que falta e nada
  // é gravado. O resultado com números é conferido no aceite (CT06/CT07) pela API (E2-IT-005).
  expected.get(page).push(`(Bad Request) http://127.0.0.1:5191/api/g3/meses/${month}/calculo`);
  const calculation = page.getByRole('region', { name: 'Cálculo' });
  await expect(calculation.getByText('Nenhum cálculo neste mês.')).toBeVisible();
  await calculation.getByRole('button', { name: 'Calcular' }).click();
  await expect(page.getByRole('alert')).toContainText('O cálculo não fecha');
  await expect(page.getByRole('alert')).toContainText('Sem tarifa');
  await expect(calculation.getByText('Nenhum cálculo neste mês.')).toBeVisible();

  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload();
  await page.locator('summary', { hasText: 'Consumos e CM % da planilha' }).click();
  await expect(page.getByRole('group', { name: 'Cliente 1', exact: true }).getByLabel('CM % da planilha')).toHaveValue(
    '16,171569309944184',
  );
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
  await page.screenshot({ path: `${PRINTS}/02-energia-g3-do-mes.png`, fullPage: true });
  await approver.close();
});
