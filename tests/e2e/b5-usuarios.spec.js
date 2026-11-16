// Usuários e senha no navegador real (Edge), servidor real (PULSO_ENV=test) e banco de TESTE pulso_test_e2e. Roteiro (DA-39):
// o admin cria o usuário pela tela → o admin2 aprova → o admin2 gera a senha provisória (mostrada uma vez) → a pessoa entra
// e é obrigada a trocar a senha antes de navegar. Depois, inativar derruba a sessão. Sem e-mail (DA-29). E-mails e senhas
// FICTÍCIOS; a senha provisória é lida da própria tela (como o admin faria). Sem retry.
import { test, expect } from '@playwright/test';
import { openSession } from './e2e-approvals.js';
import { deleteE2EApprovals } from './e2e-cleanup.js';

const errors = new WeakMap();
const expected = new WeakMap();
const email = `e2e.usuario.${Date.now().toString(36)}@empresa.example`;
const FINAL = 'Senha-Definitiva-26!';
let temporary = null;

test.describe.configure({ mode: 'serial' });

test.afterAll(async () => {
  await deleteE2EApprovals();
});

test.beforeEach(async ({ page }) => {
  errors.set(page, []);
  // 401/403/400 esperados: sessão encerrada, troca obrigatória e as recusas que o roteiro provoca.
  expected.set(page, ['/api/usuarios/me', 'status of 401', 'status of 403', 'status of 400']);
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

async function signIn(page, login, password = process.env.PULSO_E2E_PASSWORD) {
  await page.goto('/login');
  await page.getByLabel('Usuário (e-mail corporativo)').fill(login);
  await page.getByLabel('Senha', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Acessar' }).click();
}

async function newContextPage(browser, baseURL) {
  const context = await browser.newContext({ baseURL });
  return { page: await context.newPage(), close: () => context.close() };
}

async function openUser(page, login) {
  await page.goto(`/usuarios?busca=${encodeURIComponent(login)}`);
  await page.getByRole('link', { name: `Visualizar ${login}` }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(login);
}

test('1. o admin cria o usuário pela tela → pedido; quem criou não aprova; o admin2 aprova pela tela; o usuário nasce sem senha', async ({
  page,
  browser,
}, testInfo) => {
  const approver = await newContextPage(browser, testInfo.project.use.baseURL);
  try {
    await signIn(page, 'admin.ficticio');
    await expect(page).toHaveURL(/\/$/);
    await page.getByRole('navigation').getByRole('link', { name: 'Usuários', exact: true }).click();
    await page.getByRole('link', { name: 'Novo usuário' }).click();
    await expect(page).toHaveURL(/\/usuarios\/novo$/);

    // Sem perfil: recusado, com o erro no campo; nada vai para a fila.
    await page.getByLabel('E-mail corporativo').fill(email);
    await page.getByRole('button', { name: 'Enviar para aprovação' }).click();
    await expect(page.locator('.pf-form-summary')).toContainText('Escolha pelo menos um perfil ativo.');
    await expect(page).toHaveURL(/\/usuarios\/novo$/);

    await page.getByLabel('Operador (Facilities) (OPERADOR)').check();
    await page.getByRole('button', { name: 'Enviar para aprovação' }).click();
    await expect(page).toHaveURL(/\/aprovacoes\/[A-Za-z0-9-]+$/);
    await expect(page.locator('.pf-flash')).toContainText('Enviado para aprovação');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(`Novo usuário ${email}`);
    // Quem criou não aprova: sem botões e com o aviso.
    await expect(page.getByText('Você pediu esta alteração: outra pessoa precisa decidir.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Aprovar' })).toHaveCount(0);
    const requestPath = new URL(page.url()).pathname;

    // O admin2 abre o pedido pela lista "Para eu decidir" e aprova pela tela.
    await signIn(approver.page, 'admin2.ficticio');
    await expect(approver.page).toHaveURL(/\/$/);
    await approver.page.getByRole('navigation').getByRole('link', { name: 'Aprovações' }).click();
    await approver.page.getByRole('link', { name: `Abrir Novo usuário ${email}` }).click();
    await expect(approver.page).toHaveURL(new RegExp(`${requestPath}$`));
    await expect(approver.page.locator('.pf-history-changes')).toContainText(email);
    await approver.page.getByRole('button', { name: 'Aprovar' }).click();
    await approver.page.locator('dialog[open]').getByRole('button', { name: 'Aprovar' }).click();
    await expect(approver.page.locator('.pf-flash')).toContainText('Pedido aprovado');
    await approver.page.getByRole('link', { name: 'Abrir o usuário' }).click();
    await expect(approver.page.getByRole('heading', { level: 1 })).toHaveText(email);
    await expect(approver.page.locator('.pf-details')).toContainText('Sem senha: gere a senha provisória');

    // Sem senha, a pessoa ainda não entra.
    const person = await newContextPage(browser, testInfo.project.use.baseURL);
    try {
      await signIn(person.page, email, 'Qualquer-Senha-2026!');
      await expect(person.page.getByRole('alert')).toHaveText('Usuário ou senha inválidos.');
      await expect(person.page).toHaveURL(/\/login$/);
    } finally {
      await person.close();
    }
  } finally {
    await approver.close();
  }
});

test('2. DA-39: o admin2 gera a senha provisória pela tela; ela aparece uma vez; ninguém gera para si mesmo', async ({ page }) => {
  await signIn(page, 'admin2.ficticio');
  await expect(page).toHaveURL(/\/$/);
  // Para si mesmo, o botão não aparece (o servidor também recusa).
  await openUser(page, 'admin2.ficticio');
  await expect(page.getByRole('button', { name: 'Inativar usuário' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Gerar senha provisória' })).toHaveCount(0);

  await openUser(page, email);
  await page.getByRole('button', { name: 'Gerar senha provisória' }).click();
  const ask = page.locator('dialog[open]');
  await expect(ask.getByRole('heading')).toHaveText(`Gerar senha provisória para ${email}?`);
  // E9 (revisão de 07/11/2026, 1.1): quem gera confirma a própria senha; errada, o erro aparece no diálogo, que fica aberto.
  const own = ask.getByLabel('A sua senha (para confirmar)');
  await expect(own).toBeFocused();
  await ask.getByRole('button', { name: 'Gerar', exact: true }).click();
  await expect(ask.getByText('Digite a sua senha para confirmar.')).toBeVisible();
  await own.fill('Nao-E-A-Senha-2026!');
  await ask.getByRole('button', { name: 'Gerar', exact: true }).click();
  await expect(ask.getByText('A sua senha não confere.')).toBeVisible();
  await expect(page.locator('#pf-senha-provisoria')).toHaveText('');
  await own.fill(process.env.PULSO_E2E_PASSWORD);
  await ask.getByRole('button', { name: 'Gerar', exact: true }).click();

  const shown = page.locator('#pf-senha-provisoria');
  await expect(shown).toHaveText(/^\S{16}$/);
  temporary = await shown.textContent();
  await expect(page.locator('#pf-senha-validade')).toContainText('Vale até');
  // QA da E0: a situação da senha no detalhe muda na hora, com o diálogo ainda aberto (sem recarregar).
  await expect(page.locator('#pf-usuario-senha-situacao')).toHaveText('Provisória (1º acesso pendente)');
  await page.getByRole('button', { name: 'Já anotei, fechar' }).click();
  // Fechou: a senha some da página e não volta; a situação passa a "Provisória".
  await expect(page.locator('.pf-flash')).toContainText('Senha provisória gerada');
  await expect(page.locator('.pf-details')).toContainText('Provisória (1º acesso pendente)');
  expect(await page.content()).not.toContain(temporary);
  await page.reload();
  await expect(page.locator('.pf-details')).toContainText('Provisória (1º acesso pendente)');
  expect(await page.content()).not.toContain(temporary);
  // E9 (1.1): a tela inicial dos administradores avisa a geração (a do próprio administrador, como "você").
  await page.goto('/');
  await expect(page.getByRole('region', { name: 'Senhas provisórias geradas nos últimos 30 dias' })).toContainText(
    `${email} · gerada por você em`,
  );
});

test('3. 1º acesso com a provisória: só a troca de senha; política recusa senha fraca; depois navega e a provisória não vale mais', async ({
  page,
}) => {
  expect(temporary, 'senha provisória gerada no teste anterior').toBeTruthy();
  await signIn(page, email, temporary);
  await expect(page).toHaveURL(/\/trocar-senha$/);
  await expect(page.getByRole('heading', { name: 'Troque a sua senha' })).toBeVisible();
  await expect(page.getByText('Este é o seu primeiro acesso')).toBeVisible();
  // E9 (1.1): a pessoa vê quem gerou a senha provisória e quando.
  await expect(page.locator('#pf-senha-gerada-por')).toContainText('A sua senha provisória foi gerada por admin2.ficticio em');
  await expect(page.getByRole('navigation').getByRole('link')).toHaveCount(0); // menu escondido
  await page.goto('/aprovacoes');
  await expect(page).toHaveURL(/\/trocar-senha$/); // não navega antes de trocar

  await page.getByLabel('Senha provisória').fill(temporary);
  await page.getByLabel('Nova senha', { exact: true }).fill('curta');
  await page.getByLabel('Repita a nova senha').fill('curta');
  await page.getByRole('button', { name: 'Trocar a senha' }).click();
  await expect(page.locator('.pf-form-summary')).toContainText(/A nova senha não atende a \d+ regras:/);
  await expect(page.locator('.pf-form-summary')).toContainText('12');
  await expect(page).toHaveURL(/\/trocar-senha$/);

  await page.getByLabel('Nova senha', { exact: true }).fill(FINAL);
  await page.getByLabel('Repita a nova senha').fill('Outra-Coisa-2026!');
  await page.getByRole('button', { name: 'Trocar a senha' }).click();
  await expect(page.locator('.pf-form-summary')).toContainText('A confirmação é diferente da nova senha.');

  await page.getByLabel('Senha provisória').fill(temporary);
  await page.getByLabel('Nova senha', { exact: true }).fill(FINAL);
  await page.getByLabel('Repita a nova senha').fill(FINAL);
  await page.getByRole('button', { name: 'Trocar a senha' }).click();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.locator('.pf-flash')).toContainText('Senha trocada');
  await expect(page.getByRole('navigation').getByRole('link', { name: 'Aprovações' })).toBeVisible();
  await page.getByRole('navigation').getByRole('link', { name: 'Aprovações' }).click();
  await expect(page).toHaveURL(/\/aprovacoes$/);
  await expect(page.locator('h1')).toHaveText('Aprovações');

  // Sair e entrar de novo: a provisória não vale mais; a senha nova, sim.
  await page.getByRole('button', { name: 'Sair' }).click();
  await expect(page).toHaveURL(/\/login$/);
  await signIn(page, email, temporary);
  await expect(page.getByRole('alert')).toHaveText('Usuário ou senha inválidos.');
  await signIn(page, email, FINAL);
  await expect(page).toHaveURL(/\/$/);
});

test('4. inativar o usuário: vira pedido; o admin2 aprova; a sessão da pessoa cai na próxima ação', async ({ page, browser }, testInfo) => {
  const approver = await openSession(browser, 'admin2.ficticio', testInfo.project.use.baseURL);
  const person = await newContextPage(browser, testInfo.project.use.baseURL);
  try {
    await signIn(person.page, email, FINAL);
    await expect(person.page).toHaveURL(/\/$/);

    await signIn(page, 'admin.ficticio');
    await expect(page).toHaveURL(/\/$/);
    await openUser(page, email);
    // Confirmação no diálogo: foco em Cancelar; Esc cancela sem enviar.
    await page.getByRole('button', { name: 'Inativar usuário' }).click();
    await expect(page.locator('dialog[open]').getByRole('button', { name: 'Cancelar' })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(page.locator('dialog[open]')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Inativar usuário' })).toBeFocused();
    await page.getByRole('button', { name: 'Inativar usuário' }).click();
    await page.locator('dialog[open]').getByRole('button', { name: 'Inativar', exact: true }).click();
    await expect(page.locator('.pf-flash')).toContainText('Enviado para aprovação');
    await approver.approveAll();

    await person.page.getByRole('navigation').getByRole('link', { name: 'Aprovações' }).click();
    await expect(person.page).toHaveURL(/\/login$/);
    await signIn(person.page, email, FINAL);
    await expect(person.page.getByRole('alert')).toHaveText('Usuário ou senha inválidos.');
    await expect(person.page).toHaveURL(/\/login$/);
  } finally {
    await approver.close();
    await person.close();
  }
});

test('QA da E6 (parte 1): FINANCEIRO e DIRETORIA não veem "Usuários" nem "Perfis de acesso" no menu (a API responde 403)', async ({
  page,
}) => {
  for (const login of ['financeiro.ficticio', 'diretoria.ficticio']) {
    await page.context().clearCookies();
    await signIn(page, login);
    await expect(page).toHaveURL(/\/$/);
    const nav = page.getByRole('navigation');
    await expect(nav.getByRole('link', { name: 'Competências', exact: true })).toBeVisible();
    await expect(nav.getByRole('link', { name: 'Usuários', exact: true })).toBeHidden();
    await expect(nav.getByRole('link', { name: 'Perfis de acesso', exact: true })).toBeHidden();
    const statuses = await page.evaluate(async () => [(await fetch('/api/usuarios')).status, (await fetch('/api/perfis')).status]);
    expect(statuses, login).toEqual([403, 403]);
  }
});

test('QA da E6 (parte 1): outra aba que entrou com outra pessoa — ao voltar, o menu é o da pessoa logada agora', async ({ page }) => {
  await signIn(page, 'admin.ficticio');
  const nav = page.getByRole('navigation');
  await expect(nav.getByRole('link', { name: 'Usuários', exact: true })).toBeVisible();
  const other = await page.context().newPage(); // mesma sessão do navegador: o cookie é um só
  await other.request.post('/api/logout', { headers: { origin: new URL(page.url()).origin } });
  await signIn(other, 'financeiro.ficticio');
  await expect(other).toHaveURL(/\/$/);
  await other.close();
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await expect(nav.getByRole('link', { name: 'Usuários', exact: true })).toBeHidden();
  await expect(nav.getByRole('link', { name: 'Perfis de acesso', exact: true })).toBeHidden();
});

test('QA da E6 (item 5, passos do Bruno): na mesma aba, logins e logouts pela API e o financeiro por último; recarregada, o menu é o do financeiro', async ({
  page,
}) => {
  const password = process.env.PULSO_E2E_PASSWORD;
  const api = (path, body) =>
    page.evaluate(
      async ({ url, payload }) =>
        (
          await fetch(url, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: payload ? JSON.stringify(payload) : undefined,
          })
        ).status,
      { url: path, payload: body },
    );
  // A aba começa com o ADMIN logado pela tela (o menu dele carregado), como no QA.
  await signIn(page, 'admin.ficticio');
  await expect(page.getByRole('navigation').getByRole('link', { name: 'Usuários', exact: true })).toBeVisible();
  for (const login of ['admin.ficticio', 'aprovador.ficticio', 'diretoria.ficticio']) {
    expect(await api('/api/logout')).toBe(204);
    expect(await api('/api/login', { login, password })).toBe(204);
  }

  expect(await api('/api/logout')).toBe(204);
  expect(await api('/api/login', { login: 'financeiro.ficticio', password })).toBe(204);
  await page.evaluate(() => {
    window.location.href = '/demonstrativos/2026-12'; // navegação completa: a página recarrega
  });
  await page.waitForURL(/\/demonstrativos\/2026-12$/);
  const nav = page.getByRole('navigation');
  await expect(nav.getByRole('link', { name: 'Competências', exact: true })).toBeVisible();
  await expect(nav.getByRole('link', { name: 'Usuários', exact: true })).toBeHidden();
  await expect(nav.getByRole('link', { name: 'Perfis de acesso', exact: true })).toBeHidden();
  const me = await page.evaluate(async () => (await fetch('/api/usuarios/me')).json());
  expect(me.login).toBe('financeiro.ficticio');
});

test('QA da E6 (item 5, sem recarga): carregada como ADMIN, a sessão trocada pela API e a navegação pelo menu — os itens do ADMIN somem', async ({
  page,
}) => {
  const password = process.env.PULSO_E2E_PASSWORD;
  await signIn(page, 'admin.ficticio');
  const nav = page.getByRole('navigation');
  await expect(nav.getByRole('link', { name: 'Usuários', exact: true })).toBeVisible();
  await expect(nav.getByRole('link', { name: 'Perfis de acesso', exact: true })).toBeVisible();
  const statuses = await page.evaluate(async (pw) => {
    const post = async (url, body) =>
      (
        await fetch(url, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: body ? JSON.stringify(body) : undefined,
        })
      ).status;
    return [await post('/api/logout'), await post('/api/login', { login: 'operador.ficticio', password: pw })];
  }, password);
  expect(statuses).toEqual([204, 204]);
  await nav.getByRole('link', { name: 'Parâmetros', exact: true }).click(); // navegação interna (SPA), sem recarga
  await expect(page).toHaveURL(/\/parametros$/);
  await expect(nav.getByRole('link', { name: 'Usuários', exact: true })).toBeHidden();
  await expect(nav.getByRole('link', { name: 'Perfis de acesso', exact: true })).toBeHidden();
});

test('5. quem não administra usuários: sem menu, tela negada e API 403', async ({ page }) => {
  await signIn(page, 'operador.ficticio');
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole('navigation').getByRole('link', { name: 'Usuários', exact: true })).toBeHidden();
  const status = await page.evaluate(async () => (await fetch('/api/usuarios')).status);
  expect(status).toBe(403);
  await page.goto('/usuarios/novo');
  await expect(page.getByText('Você não tem permissão para criar usuários.')).toBeVisible();
});
