// QA celular da E0 por E2E automatizado (pedido do Bruno, 28/10/2026): as 8 telas principais em 390×844, como no PeopleFlow.
// Para cada tela: sem rolagem horizontal da página e um print em docs/qa/e0-celular/ (conferência visual humana pendente).
// Dados FICTÍCIOS do banco de TESTE ra_test_e2e. O pedido criado para o "Detalhe do pedido" é apagado no fim.
import { mkdirSync } from 'node:fs';
import { test, expect } from '@playwright/test';
import { deleteE2EApprovals } from './e2e-cleanup.js';

const PRINTS = 'docs/qa/e0-celular';
const errors = new WeakMap();

test.describe.configure({ mode: 'serial' });
test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

test.beforeAll(() => mkdirSync(PRINTS, { recursive: true }));
test.afterAll(async () => {
  await deleteE2EApprovals();
});

test.beforeEach(async ({ page }) => {
  errors.set(page, []);
  page.on('console', (message) => {
    // 401 do /api/usuarios/me antes do login é esperado
    if (message.type() === 'error' && !`${message.text()} ${message.location().url}`.includes('/api/usuarios/me')) {
      errors.get(page).push(message.text());
    }
  });
  page.on('pageerror', (error) => errors.get(page).push(error.message));
});

test.afterEach(async ({ page }) => {
  expect(errors.get(page), 'erros de console/página').toEqual([]);
});

/** Página sem rolagem horizontal (o conteúdo cabe nos 390 px) e o print da tela inteira. */
async function checkScreen(page, file) {
  await page.evaluate(() => document.fonts.ready);
  const widths = await page.evaluate(() => ({
    scroll: document.documentElement.scrollWidth,
    client: document.documentElement.clientWidth,
  }));
  expect(widths.scroll, `${file}: rolagem horizontal (${widths.scroll} > ${widths.client})`).toBeLessThanOrEqual(widths.client);
  await page.screenshot({ path: `${PRINTS}/${file}.png`, fullPage: true });
}

async function signIn(page, login) {
  await page.goto('/login');
  await page.getByLabel('Usuário (e-mail corporativo)').fill(login);
  await page.getByLabel('Senha', { exact: true }).fill(process.env.RA_E2E_PASSWORD);
  await page.getByRole('button', { name: 'Acessar' }).click();
  await expect(page).toHaveURL(/\/$/);
}

test('as 8 telas da E0 em 390×844, sem rolagem horizontal', async ({ page }) => {
  await page.goto('/login');
  await expect(page.getByRole('heading', { name: 'Entrar' })).toBeVisible();
  await checkScreen(page, '01-login');

  await signIn(page, 'admin.ficticio');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Rateio da Associação');
  await checkScreen(page, '02-inicio');

  await page.goto('/usuarios');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Usuários');
  await expect(page.getByRole('link', { name: 'Visualizar admin2.ficticio' })).toBeVisible();
  await checkScreen(page, '03-usuarios');

  await page.goto('/usuarios/novo');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Novo usuário');
  await expect(page.getByLabel('Administrador (ADMIN)')).toBeVisible();
  await checkScreen(page, '04-novo-usuario');

  await page.goto('/usuarios?busca=admin2.ficticio');
  await page.getByRole('link', { name: 'Visualizar admin2.ficticio' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('admin2.ficticio');
  await checkScreen(page, '05-detalhe-do-usuario');

  // Um pedido pendente para as telas da fila: criar um usuário fictício (o admin pede; ninguém aprova aqui).
  // Pela própria página (fetch da mesma origem): leva o cookie __Host- e o Origin, como a tela faria.
  const created = await page.evaluate(
    async (email) => {
      const profiles = await (await fetch('/api/usuarios/perfis')).json();
      const operador = profiles.itens.find((profile) => profile.codigo === 'OPERADOR');
      const response = await fetch('/api/usuarios', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ email, perfis: [operador.id] }),
      });
      return { status: response.status, body: await response.json() };
    },
    `e2e.celular.${Date.now().toString(36)}@empresa.example`,
  );
  expect(created.status).toBe(202);
  const { aprovacao } = created.body;

  await page.goto('/aprovacoes/minhas');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Aprovações');
  await expect(page.getByRole('link', { name: /^Abrir Novo usuário e2e\.celular/ })).toBeVisible();
  await checkScreen(page, '06-aprovacoes');

  await page.goto(`/aprovacoes/${aprovacao}`);
  await expect(page.getByRole('heading', { level: 2, name: 'O que muda' })).toBeVisible();
  await checkScreen(page, '07-detalhe-do-pedido');

  await page.goto('/perfis');
  await page
    .getByRole('link', { name: /^Visualizar.*ADMIN/ })
    .first()
    .click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Perfil ADMIN');
  await expect(page.getByRole('heading', { name: 'O que este perfil pode fazer' })).toBeVisible();
  await checkScreen(page, '08-perfil');
});
