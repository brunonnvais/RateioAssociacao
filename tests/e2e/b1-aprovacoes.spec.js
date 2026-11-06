// Fila de aprovação no navegador real (Edge), servidor real (PULSO_ENV=test) e banco de TESTE pulso_test_e2e. Roteiro: o pedido
// fica pendente sem mudar o dado; quem pediu não aprova (nem pela API); outro ADMIN reprova (motivo obrigatório) e depois
// aprova; a trilha do perfil mostra quem pediu e quem aprovou. Usuários FICTÍCIOS do setup global. Sem retry.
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

async function signIn(page, login) {
  await page.goto('/login');
  await page.getByLabel('Usuário').fill(login);
  await page.getByLabel('Senha').fill(process.env.PULSO_E2E_PASSWORD);
  await page.getByRole('button', { name: 'Acessar' }).click();
  await expect(page).toHaveURL(/\/$/);
}

/** Abre o perfil pelo código, a partir da lista. */
async function openProfile(page, code) {
  await page.goto(`/perfis?busca=${code}`);
  await page.getByRole('link', { name: new RegExp(`Visualizar.*${code}`) }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(`Perfil ${code}`);
}

test('roteiro: admin pede (incluir pessoa no perfil) → pendente; quem pediu não aprova (nem pela API); admin2 reprova com motivo, depois aprova; trilha com os dois', async ({
  page,
  browser,
}, testInfo) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  const approver = await openSession(browser, 'admin2.ficticio', testInfo.project.use.baseURL);
  try {
    await signIn(page, 'admin.ficticio');

    // 1. O admin pede para incluir o operador no perfil APROVADOR: fica pendente e o perfil não muda.
    await openProfile(page, 'APROVADOR');
    await page.getByLabel('Incluir pessoa').selectOption({ label: 'operador.ficticio' });
    await page.getByRole('button', { name: 'Incluir (enviar para aprovação)' }).click();
    await expect(page.locator('.pf-flash')).toContainText('Enviado para aprovação');
    await expect(page.locator('.pf-members')).not.toContainText('operador.ficticio');

    // 2. Quem pediu não aprova: sem botões e com aviso; pela API, 403.
    await page.goto('/aprovacoes/minhas');
    const mine = page.locator('.pf-grid-table tbody tr', { hasText: 'Incluir operador.ficticio no perfil APROVADOR' });
    await expect(mine).toHaveCount(1);
    await mine.getByRole('link', { name: /Abrir/ }).click();
    await expect(page.getByText('Você pediu esta alteração: outra pessoa precisa decidir.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Aprovar' })).toHaveCount(0);
    const requestId = page.url().split('/').at(-1);
    expected.get(page).push('status of 403');
    const forged = await page.evaluate(async (id) => {
      const response = await fetch(`/api/aprovacoes/${id}/decisao`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ decisao: 'aprovar', versao: 1 }),
      });
      return { status: response.status, error: (await response.json()).error };
    }, requestId);
    expect(forged).toEqual({ status: 403, error: 'Quem gerou o pedido não pode aprová-lo.' });
    await page.goto('/aprovacoes');
    await expect(page.locator('.pf-grid-table tbody tr', { hasText: 'Incluir operador.ficticio' })).toHaveCount(0); // nunca na lista de quem pediu

    // 3. O admin2 reprova pela tela: sem motivo, erro no campo; com motivo, reprovada e nada muda.
    await approver.page.getByRole('navigation').getByRole('link', { name: 'Aprovações' }).click();
    const row = approver.page.locator('.pf-grid-table tbody tr', { hasText: 'Incluir operador.ficticio no perfil APROVADOR' });
    await expect(row).toHaveCount(1);
    await row.getByRole('link', { name: /Abrir/ }).click();
    await expect(approver.page.locator('.pf-history-changes')).toContainText('Pessoa');
    await expect(approver.page.locator('.pf-history-changes')).toContainText('operador.ficticio');
    await expect(approver.page.locator('.pf-approval-steps')).toContainText('Aprovação de acesso: Pendente');
    await approver.page.getByRole('button', { name: 'Reprovar' }).click();
    await approver.page.locator('dialog[open]').getByRole('button', { name: 'Reprovar' }).click();
    await expect(approver.page.locator('#pf-reprovar-motivo-erro')).toHaveText('Informe o motivo da reprovação.');
    await approver.page.getByLabel('Motivo da reprovação').fill('Operador não decide pedidos');
    await approver.page.locator('dialog[open]').getByRole('button', { name: 'Reprovar' }).click();
    await expect(approver.page.locator('.pf-flash')).toHaveText('Pedido reprovado. Nada foi alterado.');
    await expect(approver.page.locator('.pf-details')).toContainText('Operador não decide pedidos');

    // 4. O admin pede de novo; o admin2 aprova pela tela; o perfil muda e o histórico mostra quem pediu e quem aprovou.
    await openProfile(page, 'APROVADOR');
    await page.getByLabel('Incluir pessoa').selectOption({ label: 'operador.ficticio' });
    await page.getByRole('button', { name: 'Incluir (enviar para aprovação)' }).click();
    await expect(page.locator('.pf-flash')).toContainText('Enviado para aprovação');
    const second = (await approver.pendingIds())[0];
    await approver.page.goto(`/aprovacoes/${second}`);
    await approver.page.getByRole('button', { name: 'Aprovar' }).click();
    await expect(approver.page.locator('dialog[open]').getByRole('button', { name: 'Cancelar' })).toBeFocused();
    await approver.page.locator('dialog[open]').getByRole('button', { name: 'Aprovar' }).click();
    await expect(approver.page.locator('.pf-flash')).toHaveText('Pedido aprovado. A alteração foi aplicada e registrada na trilha.');
    await openProfile(page, 'APROVADOR');
    await expect(page.locator('.pf-members')).toContainText('operador.ficticio');
    await expect(page.locator('.pf-history-item').first()).toContainText('admin.ficticio');
    await expect(page.locator('.pf-history-item').first()).toContainText('admin2.ficticio');

    // Volta ao estado do seed (o operador sai do APROVADOR), para os outros arquivos.
    await page.getByRole('button', { name: 'Tirar operador.ficticio do perfil' }).click();
    await expect(page.locator('.pf-flash')).toContainText('Enviado para aprovação');
    await approver.approveAll();
  } finally {
    await approver.close();
  }
});

test.describe('celular 390×844', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test('Aprovações em cartões, sem rolagem horizontal, alvos de 44 px', async ({ page }) => {
    await signIn(page, 'admin.ficticio');
    await page.goto('/aprovacoes/minhas');
    await expect(page.locator('h1')).toHaveText('Aprovações');
    const layout = await page.evaluate(() => ({
      overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
      small: [...document.querySelectorAll('main a.pf-tab, main button')].filter((node) => {
        const box = node.getBoundingClientRect();
        return box.width > 0 && box.height < 44;
      }).length,
    }));
    expect(layout).toEqual({ overflow: false, small: 0 });
  });
});
