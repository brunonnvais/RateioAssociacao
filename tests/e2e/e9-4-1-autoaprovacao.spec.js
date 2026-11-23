// E9.4.1 (DA-83): autoaprovação da homologação, no navegador real (Edge), num servidor de teste com
// PULSO_HOMOLOG_AUTOAPROVACAO=1 (projeto "autoaprovacao" do playwright.config.js). Uma pessoa só — OPERADOR + DIRETORIA,
// como o Pedro — leva a carga do SIGA (backup FICTÍCIO) do arquivo até a carga aprovada, com o aviso na lista e no pedido e
// cada decisão marcada. Mês inicial à frente (2032-01) para não colidir com as vigências dos outros arquivos do E2E.
import { test, expect } from '@playwright/test';
import { fileURLToPath } from 'node:url';
import { deleteE2EApprovals } from './e2e-cleanup.js';

const BACKUP = fileURLToPath(new URL('../fixtures/siga-backup-ficticio.json', import.meta.url));
const NOTICE = 'Aprovação pelo próprio solicitante (homologação)';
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

test('uma pessoa só (OPERADOR + DIRETORIA): carga do SIGA → um pedido → ela mesma aprova as duas etapas, com o aviso e a marca', async ({
  page,
}) => {
  await page.goto('/login');
  await page.getByLabel('Usuário').fill('operador.diretoria.ficticio');
  await page.getByLabel('Senha').fill(process.env.PULSO_E2E_PASSWORD);
  await page.getByRole('button', { name: 'Acessar' }).click();
  await expect(page).toHaveURL(/\/$/);

  await page.locator('.pf-nav a', { hasText: 'Carga do SIGA' }).click();
  await page.getByLabel('Backup do SIGA (.json)').setInputFiles(BACKUP);
  await page.getByLabel('Mês inicial das vigências').fill('2032-01');
  await page.getByRole('button', { name: 'Ver a prévia' }).click();
  await expect(page.getByRole('heading', { name: /^Clientes \(/ })).toBeVisible();
  await page.getByRole('button', { name: 'Enviar para aprovação (um pedido)' }).click();
  await expect(page).toHaveURL(/\/aprovacoes\/minhas$/);
  await expect(page.locator('.pf-flash')).toContainText('Carga enviada para aprovação (um pedido)');
  await expect(page.locator('.pf-self-approval')).toContainText(NOTICE);

  // "Para eu decidir" existe (mesmo sem permissão de aprovar) e traz o próprio pedido.
  await page.getByRole('link', { name: 'Para eu decidir' }).click();
  await expect(page).toHaveURL(/\/aprovacoes$/);
  const row = page.locator('tr', { hasText: 'a partir de 01/2032' });
  await row.getByRole('link', { name: /^Abrir/ }).click();
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Carga inicial do SIGA');
  await expect(page.locator('.pf-self-approval')).toContainText(NOTICE);

  for (const expectedNotice of ['Sua aprovação foi registrada', 'Pedido aprovado']) {
    await page.locator('.pf-approval-actions').getByRole('button', { name: 'Aprovar' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Aprovar' }).click();
    await expect(page.locator('.pf-flash')).toContainText(expectedNotice);
  }

  await expect(page.locator('.pf-approval-steps li')).toHaveCount(2);
  for (const step of await page.locator('.pf-approval-steps li').all()) {
    await expect(step).toContainText('(aprovação pelo próprio solicitante)');
  }
  await expect(page.locator('.pf-approval-actions')).toHaveCount(0);

  await page.goto('/grupos');
  await expect(page.getByText('G3FRIA').first()).toBeVisible();
});
