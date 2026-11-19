// E9.4 (DA-82): carga do SIGA no navegador real (Edge), servidor real (PULSO_ENV=test) e banco pulso_test_e2e. O OPERADOR
// escolhe o backup FICTÍCIO, vê a prévia, junta duas grafias e envia UM pedido; o APROVADOR aprova as duas etapas e o
// cadastro aparece. Mês inicial bem à frente (2031-01), para não colidir com as vigências dos outros arquivos do E2E.
import { test, expect } from '@playwright/test';
import { fileURLToPath } from 'node:url';
import { openSession } from './e2e-approvals.js';
import { deleteE2EApprovals } from './e2e-cleanup.js';

const BACKUP = fileURLToPath(new URL('../fixtures/siga-backup-ficticio.json', import.meta.url));
const errors = new WeakMap();

test.afterAll(async () => {
  await deleteE2EApprovals();
});

test.beforeEach(async ({ page }) => {
  errors.set(page, []);
  page.on('console', (message) => {
    if (message.type() !== 'error') return;
    const where = `${message.text()} ${message.location().url}`;
    if (!where.includes('/api/usuarios/me')) errors.get(page).push(where);
  });
  page.on('pageerror', (error) => errors.get(page).push(error.message));
});

test.afterEach(async ({ page }) => {
  expect(errors.get(page), 'erros de console/página').toEqual([]);
});

test('carga do SIGA: arquivo → prévia (juntar grafias) → um pedido → o aprovador aprova as duas etapas → clientes e grupos no cadastro', async ({
  page,
  browser,
}, testInfo) => {
  await page.goto('/login');
  await page.getByLabel('Usuário').fill('operador.ficticio');
  await page.getByLabel('Senha').fill(process.env.PULSO_E2E_PASSWORD);
  await page.getByRole('button', { name: 'Acessar' }).click();
  await expect(page).toHaveURL(/\/$/);

  await page.locator('.pf-nav a', { hasText: 'Carga do SIGA' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Carga do SIGA');
  await page.getByLabel('Backup do SIGA (.json)').setInputFiles(BACKUP);
  await page.getByLabel('Mês inicial das vigências').fill('2031-01');
  await page.getByRole('button', { name: 'Ver a prévia' }).click();
  await expect(page.getByRole('heading', { name: /^Clientes \(/ })).toBeVisible();
  // hasText não diferencia caixa: o texto exato separa "cli-02" (a grafia do ABL) de "CLI-02".
  await expect(page.getByText('"cli-02"', { exact: true })).toBeVisible();
  await expect(page.getByText('Não entra na carga (fazer na tela)')).toBeVisible();

  // Junta a grafia "CLI-09" ao CLI-08 e refaz a prévia.
  const card = page.locator('li.pf-card', { hasText: '"CLI-09"' });
  await card.getByLabel('Cliente no Pulso').fill('CLI-08');
  await card.getByLabel('Cliente no Pulso').blur();
  // Mudou depois da prévia: o envio some até a prévia ser refeita (revisão, M4).
  await expect(page.getByRole('button', { name: 'Enviar para aprovação (um pedido)' })).toHaveCount(0);
  await expect(page.getByText('clique em "Ver a prévia" de novo para enviar')).toBeVisible();
  await page.getByRole('button', { name: 'Ver a prévia' }).click();
  await expect(page.locator('li.pf-card', { hasText: '"CLI-09"' }).getByLabel('Cliente no Pulso')).toHaveValue('CLI-08');

  await page.getByRole('button', { name: 'Enviar para aprovação (um pedido)' }).click();
  await expect(page).toHaveURL(/\/aprovacoes\/minhas$/);
  await expect(page.locator('.pf-flash')).toContainText('Carga enviada para aprovação (um pedido)');

  // O aprovador vê UM pedido e decide as duas etapas (cadastro e parâmetros).
  const approver = await openSession(browser, 'aprovador.ficticio', testInfo.project.use.baseURL);
  try {
    const ids = await approver.pendingIds();
    const loads = [];
    for (const id of ids) {
      const view = await approver.page.evaluate(async (path) => (await fetch(path)).json(), `/api/aprovacoes/${id}`);
      if (view.modulo === 'carga-siga') loads.push(view);
    }

    expect(loads).toHaveLength(1);
    expect(loads[0].etapas.map((e) => e.aprovador)).toEqual(['Aprovação de cadastro', 'Aprovação de parâmetros']);
    await approver.decide(loads[0].id);
    const done = await approver.decide(loads[0].id);
    expect(done.situacao).toBe('aprovada');
  } finally {
    await approver.close();
  }

  await page.goto('/grupos');
  await expect(page.getByText('G3FRIA').first()).toBeVisible();
  await page.goto('/clientes?busca=CLI-0');
  await expect(page.getByText('CLI-08').first()).toBeVisible();
});
