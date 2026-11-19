// E9.2 (defeito do Pedro na homologação, 19/11/2026): a tela "Aprovações" ficava em "Carregando…" para quem tem OPERADOR +
// DIRETORIA. Agora: quem não aprova vê "Minhas solicitações" com a situação e um aviso claro; e a lista nunca fica em
// carregamento sem fim (resposta que a tela não monta, ou servidor que não responde, viram erro com "Tentar novamente").
// Navegador real (Edge), servidor real (PULSO_ENV=test), banco pulso_test_e2e, usuários FICTÍCIOS do setup global.
import { test, expect } from '@playwright/test';
import { deleteE2EApprovals } from './e2e-cleanup.js';
const GRID_TIMEOUT_MS = 20_000; // o mesmo de src/web/js/components/grid.js (módulo do navegador)

const errors = new WeakMap();
const expected = new WeakMap();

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

async function signIn(page, login) {
  await page.goto('/login');
  await page.getByLabel('Usuário').fill(login);
  await page.getByLabel('Senha').fill(process.env.PULSO_E2E_PASSWORD);
  await page.getByRole('button', { name: 'Acessar' }).click();
  await expect(page).toHaveURL(/\/$/);
}

for (const login of ['operador.ficticio', 'operador.diretoria.ficticio']) {
  test(`quem não aprova (${login}): "Aprovações" pelo menu mostra as próprias solicitações e o aviso, nunca "Carregando…"`, async ({
    page,
  }) => {
    await signIn(page, login);
    await page.locator('.pf-nav a', { hasText: 'Aprovações' }).first().click();
    // O endereço passa a ser o da lista mostrada.
    await expect(page).toHaveURL(/\/aprovacoes\/minhas$/);
    const main = page.locator('main');
    await expect(main.getByRole('note')).toContainText('Você não aprova pedidos');
    await expect(main.getByRole('navigation', { name: 'Listas de aprovação' }).getByRole('link')).toHaveText(['Minhas solicitações']);
    // A lista montou: a busca só aparece depois de uma resposta montada. Os pedidos que o operador fez nos outros arquivos do
    // E2E ficam na lista (aprovados ou reprovados), então não se exige a lista vazia (revisão da E9.2, A1).
    await expect(main.getByRole('searchbox')).toBeVisible();
    await expect(main.locator('.pf-grid-results')).not.toContainText('Carregando');
    await expect(main.getByRole('link', { name: 'Para eu decidir' })).toHaveCount(0);
  });
}

test('quem aprova (aprovador.ficticio) continua com as duas listas', async ({ page }) => {
  await signIn(page, 'aprovador.ficticio');
  await page.goto('/aprovacoes');
  const tabs = page.locator('main').getByRole('navigation', { name: 'Listas de aprovação' }).getByRole('link');
  await expect(tabs).toHaveText(['Para eu decidir', 'Minhas solicitações']);
  await expect(page.locator('main').getByRole('note')).toHaveCount(0);
  await expect(page.locator('main')).not.toContainText('Carregando');
});

test('resposta que a tela não consegue montar: erro com "Tentar novamente", e a nova tentativa mostra a lista', async ({ page }) => {
  await signIn(page, 'operador.diretoria.ficticio');
  expected.get(page).push('Lista não montada'); // o console.error do grid é esperado neste teste
  let broken = true;
  await page.route('**/api/aprovacoes/minhas*', async (route) => {
    if (!broken) return route.continue();
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ colunas: null, itens: null }) });
  });
  await page.goto('/aprovacoes');
  const main = page.locator('main');
  await expect(main).toContainText('Não foi possível mostrar minhas solicitações.');
  await expect(main).not.toContainText('Carregando');
  await expect(page).toHaveURL(/\/aprovacoes\/minhas$/);
  broken = false;
  await main.getByRole('button', { name: 'Tentar novamente' }).click();
  await expect(main).toContainText('Você ainda não enviou nenhuma alteração para aprovação.');
});

test('servidor que não responde: depois do tempo-limite, erro com "Tentar novamente" (sem carregamento infinito)', async ({ page }) => {
  await page.clock.install();
  await signIn(page, 'operador.ficticio');
  await page.route('**/api/aprovacoes/minhas*', () => {
    // nunca responde
  });
  await page.goto('/aprovacoes');
  const main = page.locator('main');
  await expect(main).toContainText('Carregando minhas solicitações');
  await page.clock.runFor(GRID_TIMEOUT_MS + 1000);
  await expect(main).toContainText('O servidor demorou para responder');
  await expect(main.getByRole('button', { name: 'Tentar novamente' })).toBeVisible();
});
