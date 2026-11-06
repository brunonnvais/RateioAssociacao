// E6 — painel de conferência e demonstrativos no navegador real (Edge), banco de TESTE pulso_test_e2e: o painel mostra um cartão
// por rateio com a luz e os sinais; a tela de demonstrativos diz por que um rateio aberto ainda não emite. Prints em 390×844
// em docs/qa/e6-celular/.
import { mkdirSync } from 'node:fs';
import { test, expect } from '@playwright/test';

const PRINTS = 'docs/qa/e6-celular';
const errors = new WeakMap();
const expected = new WeakMap();

test.describe.configure({ mode: 'serial' });
test.beforeAll(() => mkdirSync(PRINTS, { recursive: true }));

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

test('painel de conferência e demonstrativos: cartões por rateio com a luz; rateio aberto não emite (motivo); 390×844', async ({
  page,
}) => {
  await page.goto('/login');
  await page.getByLabel('Usuário').fill('operador.ficticio');
  await page.getByLabel('Senha').fill(process.env.PULSO_E2E_PASSWORD);
  await page.getByRole('button', { name: 'Acessar' }).click();
  await expect(page).toHaveURL(/\/$/);
  const months = await page.evaluate(async () => (await (await fetch('/api/competencias')).json()).itens.map((c) => c.mes).sort());
  let month = months.at(-1);
  if (!month) {
    month = '2026-10';
    expect(
      await page.evaluate(
        async (mes) =>
          (
            await fetch('/api/competencias', {
              method: 'POST',
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify({ mes }),
            })
          ).status,
        month,
      ),
    ).toBe(200);
  }

  await page.goto(`/competencias/${month}`);
  await page.getByRole('link', { name: 'Painel de conferência' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(`Conferência — ${month.slice(5)}/${month.slice(0, 4)}`);
  for (const name of ['Energia G3', 'Rateio por área (ABL)'])
    await expect(page.getByRole('heading', { level: 2, name: new RegExp(name.replace(/[()]/g, '.')) })).toBeVisible();
  await expect(page.locator('.pf-status').first()).toBeVisible();
  await screenshot(page, '01-painel-de-conferencia', 'Erro bloqueia');

  await page.goto(`/competencias/${month}`);
  await page.getByRole('link', { name: 'Demonstrativos' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(`Demonstrativos — ${month.slice(5)}/${month.slice(0, 4)}`);
  const section = page.getByRole('region', { name: /G1\+G2/ });
  await expect(section.getByText(/não está fechado|não confere/)).toBeVisible();
  await screenshot(page, '02-demonstrativos', 'Demonstrativos —');
});
