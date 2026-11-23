// E1 no navegador real (Edge), servidor real (PULSO_ENV=test) e banco de TESTE pulso_test_e2e. Os três roteiros do plano da E1:
// cadastro de cliente → aprovação; nova vigência de parâmetro → aprovação; abrir mês → conferência → fechamento aprovado →
// ajuste recusado → sem reabertura (DA-69) → ajuste no mês seguinte com a referência ao mês fechado. OPERADOR pede; APROVADOR aprova (DA-41). Clientes
// FICTÍCIOS (CLI-xx). Sem retry.
import { test, expect } from '@playwright/test';
import { openSession } from './e2e-approvals.js';
import { deleteE2EApprovals, restoreE2EOpenRateio } from './e2e-cleanup.js';

const errors = new WeakMap();
const expected = new WeakMap(); // trechos de erro de console esperados no teste (ex.: a recusa pedida de propósito)

test.describe.configure({ mode: 'serial' });

test.afterAll(async () => {
  await deleteE2EApprovals();
  await restoreE2EOpenRateio('2026-09', 'ABL'); // DA-69: ver a função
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

/** A tela levou ao pedido de aprovação: devolve o id dele (da URL). */
async function sentForApproval(page) {
  await expect(page).toHaveURL(/\/aprovacoes\/[A-Za-z0-9-]+$/);
  await expect(page.getByText('Enviado para aprovação.')).toBeVisible();
  return page.url().split('/').pop();
}

test('cadastro: OPERADOR cria o grupo G3 e o cliente CLI-01 pela tela; o próprio não decide; o APROVADOR aprova', async ({
  page,
  browser,
}, testInfo) => {
  expected.get(page).push('(Bad Request) http://127.0.0.1:5191/api/clientes'); // o CNPJ errado de propósito
  const approver = await openSession(browser, 'aprovador.ficticio', testInfo.project.use.baseURL);
  await signIn(page, 'operador.ficticio');

  await page.getByRole('link', { name: 'Grupos' }).click();
  await page.getByLabel('Código').fill('G3');
  await page.getByLabel('Nome', { exact: true }).fill('Galpão G3');
  await page.getByRole('button', { name: 'Enviar para aprovação' }).click();
  await approver.decide(await sentForApproval(page));

  await page.getByRole('link', { name: 'Clientes' }).click();
  await page.getByRole('link', { name: 'Novo cliente' }).click();
  await page.getByLabel('Nome curto').fill('CLI-01');
  await page.getByLabel('CNPJ (opcional)').fill('11222333000182'); // dígito errado
  await page.getByRole('button', { name: 'Adicionar grupo' }).click();
  await page.getByLabel('Grupo', { exact: true }).selectOption({ label: 'G3 · Galpão G3' });
  await page.getByLabel('Início (mês)').fill('2026-01');
  await page.getByRole('button', { name: 'Enviar para aprovação' }).click();
  await expect(page.getByRole('alert')).toContainText('CNPJ inválido');
  await expect(page.getByLabel('CNPJ (opcional)')).toBeFocused();

  await page.getByLabel('CNPJ (opcional)').fill('11.222.333/0001-81');
  await page.getByRole('button', { name: 'Enviar para aprovação' }).click();
  const requestId = await sentForApproval(page);
  await expect(page.getByRole('button', { name: /Aprovar/ })).toHaveCount(0); // quem pede não aprova
  await approver.decide(requestId);

  await page.goto('/clientes?busca=CLI-01');
  await page.getByRole('link', { name: 'Visualizar CLI-01' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('CLI-01');
  await expect(page.getByText('11.222.333/0001-81')).toBeVisible();
  await expect(page.getByText('G3 · desde 01/2026')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Histórico de alterações' })).toHaveCount(0); // a trilha é do ADMIN e da DIRETORIA
  await approver.close();
});

test('parâmetro: o leitor pt-BR recusa "1.234" na tela; nova vigência de 12,5% vai para a fila e vale depois de aprovada', async ({
  page,
  browser,
}, testInfo) => {
  const approver = await openSession(browser, 'aprovador.ficticio', testInfo.project.use.baseURL);
  await signIn(page, 'operador.ficticio');
  await page.goto('/parametros?mes=2026-01');
  await page.getByRole('link', { name: 'Taxa de administração do lixo' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Taxa de administração do lixo');
  await expect(page.getByText('Nenhuma vigência cadastrada.')).toBeVisible();

  const value = page.getByLabel('Valor', { exact: true });
  await value.fill('1.234');
  await value.blur();
  await expect(value).toHaveAttribute('aria-invalid', 'true');
  await value.fill('12,5');
  await page.getByLabel('Vale a partir de (mês)').fill('2026-01');
  await page.getByLabel('Justificativa').fill('Valor fictício do teste');
  await page.getByRole('button', { name: 'Enviar para aprovação' }).click();
  await approver.decide(await sentForApproval(page));

  await page.goto('/parametros?mes=2026-02');
  // E9.5: a lista é uma tabela (valor vigente e início em colunas).
  const row = page.locator('tr', { hasText: 'Taxa de administração do lixo' });
  await expect(row).toContainText('12,5%');
  await expect(row).toContainText('01/2026');
  await approver.close();
});

test('competência: abrir set/2026 → conferência → fechamento aprovado → ajuste recusado → sem reabertura → ajuste em out/2026 corrigindo set/2026', async ({
  page,
  browser,
}, testInfo) => {
  // De propósito: o ajuste em mês fechado (409).
  expected.get(page).push('(Conflict) http://127.0.0.1:5191/api/competencias/2026-09/ABL/ajustes');
  const approver = await openSession(browser, 'aprovador.ficticio', testInfo.project.use.baseURL);
  await signIn(page, 'operador.ficticio');
  await page.getByRole('link', { name: 'Competências' }).click();
  await page.getByLabel('Mês de competência').fill('2026-09');
  await page.getByRole('button', { name: 'Abrir mês' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Competência 09/2026');

  const abl = page.getByRole('region', { name: 'Rateio por área (ABL)' });
  await abl.getByRole('button', { name: 'Enviar para conferência' }).click();
  await expect(abl.getByText('Em conferência')).toBeVisible();
  // ABL sem lançamento (DA-54): o servidor recusa (409) e a tela pede a confirmação "nenhum lançamento neste mês".
  expected.get(page).push('(Conflict) http://127.0.0.1:5191/api/competencias/2026-09/ABL/fechamento');
  await abl.getByRole('button', { name: 'Pedir fechamento' }).click();
  const confirm = page.getByRole('dialog', { name: 'Rateio por área (ABL): nenhum lançamento neste mês' });
  await expect(confirm).toBeVisible();
  await confirm.getByRole('button', { name: 'Fechar sem lançamentos' }).click();
  await approver.decide(await sentForApproval(page));

  await page.goto('/competencias/2026-09');
  await expect(abl.getByText('Fechado', { exact: true })).toBeVisible();
  await expect(abl.getByRole('button', { name: 'Lançar ajuste' })).toHaveCount(0);
  // O servidor recusa mesmo sem a tela (409): mês fechado não muda.
  const refused = await page.evaluate(async () => {
    const clients = await (await fetch('/api/clientes/opcoes')).json();
    const response = await fetch('/api/competencias/2026-09/ABL/ajustes', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ cliente: clients.itens[0].id, tipo: 'VALOR', valor: '10', justificativa: 'x', mostrar: true }),
    });
    return response.status;
  });
  expect(refused).toBe(409);

  // DA-69: mês fechado é definitivo — sem botão de reabertura; a tela diz como corrigir.
  await expect(abl.getByRole('button', { name: /reabertura/i })).toHaveCount(0);
  await expect(abl.getByText(/Fechado e definitivo/)).toBeVisible();

  // Revisão de 07/11/2026 (1.2): o ABL não aceita ajuste (DA-74) — nem no mês aberto seguinte: sem formulário na tela, e o
  // servidor recusa (400). O ajuste que corrige um mês fechado (DA-69) segue coberto no unitário DA69-TC-001 (com o lixo).
  expected.get(page).push('(Bad Request) http://127.0.0.1:5191/api/competencias/2026-10/ABL/ajustes');
  await page.goto('/competencias');
  await page.getByLabel('Mês de competência').fill('2026-10');
  await page.getByRole('button', { name: 'Abrir mês' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Competência 10/2026');
  const ablOctober = page.getByRole('region', { name: 'Rateio por área (ABL)' });
  await expect(ablOctober.getByText('Lançar ajuste (exceção do mês) em Rateio por área (ABL)')).toHaveCount(0);
  await expect(page.getByText('Lançar ajuste (exceção do mês) em Energia G3')).toHaveCount(1); // os outros rateios seguem com o formulário
  const refusedOpen = await page.evaluate(async () => {
    const clients = await (await fetch('/api/clientes/opcoes')).json();
    const response = await fetch('/api/competencias/2026-10/ABL/ajustes', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ cliente: clients.itens[0].id, tipo: 'VALOR', valor: '-150,25', justificativa: 'x', mostrar: true }),
    });
    return { status: response.status, body: await response.json() };
  });
  expect(refusedOpen.status).toBe(400);
  expect(refusedOpen.body.error).toMatch(/não aceita ajuste/);
  await approver.close();
});
