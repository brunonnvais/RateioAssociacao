// E9.5: parâmetros em tabela e edição em lote, no navegador real (Edge), servidor real (PULSO_ENV=test), banco
// pulso_test_e2e e usuários FICTÍCIOS. O OPERADOR filtra, muda dois valores (uma opção e um texto), vê o "de → para",
// envia UM pedido; um erro aponta a linha; o APROVADOR aprova e a tabela mostra os valores novos. Dados próprios
// do arquivo, para não colidir com os outros arquivos do E2E: parâmetros que nenhum outro teste, semente ou a carga fictícia
// do SIGA gravam (a carga grava a fonte do CM %, item 7 do teste de 12/12), e mês à frente (2033-01).
import { test, expect } from '@playwright/test';
import { openSession } from './e2e-approvals.js';
import { deleteE2EApprovals } from './e2e-cleanup.js';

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

test('lote: filtro → dois valores → "de → para" → erro na linha → um pedido → aprovado → a tabela mostra os novos', async ({
  page,
  browser,
}, testInfo) => {
  // De propósito: o primeiro envio tem um valor inválido (400).
  expected.get(page).push('/api/parametros/lote');
  await page.goto('/login');
  await page.getByLabel('Usuário').fill('operador.ficticio');
  await page.getByLabel('Senha').fill(process.env.PULSO_E2E_PASSWORD);
  await page.getByRole('button', { name: 'Acessar' }).click();
  await expect(page).toHaveURL(/\/$/);

  await page.goto('/parametros?mes=2033-01');
  await expect(page.locator('table.pf-parameters-table').first()).toBeVisible();
  await page.getByLabel('Rateio').selectOption({ label: 'Energia G3' });
  await page.getByLabel('Buscar parâmetro').fill('relógios de outros');
  await expect(page.locator('table.pf-parameters-table tbody tr:not([hidden])')).toHaveCount(1);
  await page.getByLabel('Buscar parâmetro').fill('');

  await page.getByRole('button', { name: 'Editar em lote' }).click();
  await page.getByLabel('A partir de (mês)').fill('2033-01');
  await page.getByLabel('Novo valor: Relógios de outros clientes no demonstrativo').selectOption('NOMINAIS');
  const prefix = page.getByLabel('Novo valor: Ajuste AC: prefixo das câmaras');
  await prefix.fill('X'.repeat(130)); // passa do limite de texto: o servidor aponta a linha
  await page.getByLabel('Justificativa (vale para todas as mudanças)').fill('Teste do lote (fictício)');
  await page.getByRole('button', { name: 'Revisar e enviar (um pedido)' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.locator('li')).toHaveCount(2);
  await expect(dialog).toContainText('Relógios de outros clientes no demonstrativo: de sem valor para Nominais');
  await dialog.getByRole('button', { name: 'Enviar para aprovação' }).click();
  await expect(prefix).toHaveAttribute('aria-invalid', 'true');
  await expect(prefix).toBeFocused();

  await prefix.fill('CAM');
  await page.getByRole('button', { name: 'Revisar e enviar (um pedido)' }).click();
  await dialog.getByRole('button', { name: 'Enviar para aprovação' }).click();
  await expect(page).toHaveURL(/\/aprovacoes\/minhas$/);
  await expect(page.locator('.pf-flash')).toContainText('Lote enviado para aprovação (um pedido)');

  const approver = await openSession(browser, 'aprovador.ficticio', testInfo.project.use.baseURL);
  try {
    const ids = await approver.pendingIds();
    const batches = [];
    for (const id of ids) {
      const view = await approver.page.evaluate(async (path) => (await fetch(path)).json(), `/api/aprovacoes/${id}`);
      if (view.oQue.startsWith('Parâmetros em lote')) batches.push(view);
    }

    expect(batches).toHaveLength(1);
    expect(batches[0].oQue).toBe('Parâmetros em lote: 2 alterações');
    const done = await approver.decide(batches[0].id);
    expect(done.situacao).toBe('aprovada');
  } finally {
    await approver.close();
  }

  await page.goto('/parametros?mes=2033-01');
  const row = page.locator('tr', { hasText: 'Ajuste AC: prefixo das câmaras' });
  await expect(row).toContainText('CAM');
  await expect(row).toContainText('01/2033');
  await expect(page.locator('tr', { hasText: 'Relógios de outros clientes no demonstrativo' })).toContainText('Nominais');
});
