// F35 — perfis de acesso no navegador real (Edge), servidor real (PULSO_ENV=test) e banco de TESTE pulso_test_e2e.
// Usuários FICTÍCIOS do setup global (admin, admin2, operador, aprovador, financeiro, diretoria; senha aleatória da execução).
// Toda mudança vira pedido; o admin2 (outra sessão) aprova. Todo teste que mexe num perfil OFICIAL devolve o estado ao
// terminar (os outros specs dependem dele). UM clique = UM clique; sem retry.
import { readFile } from 'node:fs/promises';
import { test, expect } from '@playwright/test';
import { openSession } from './e2e-approvals.js';
import { deleteE2EApprovals } from './e2e-cleanup.js';

const SENT = 'Enviado para aprovação. A mudança só vale depois de aprovada (acompanhe em "Aprovações").';
const LAST_ADMIN = 'Pelo menos um perfil ativo precisa administrar os perfis.';
let approver;
test.beforeAll(async ({ browser }, testInfo) => {
  approver = await openSession(browser, 'admin2.ficticio', testInfo.project.use.baseURL);
});
test.afterAll(async () => {
  await approver?.close();
  await deleteE2EApprovals();
});

const errors = new WeakMap();
const expected = new WeakMap();

test.beforeEach(async ({ page }) => {
  errors.set(page, []);
  expected.set(page, ['/api/usuarios/me']);
  page.on('console', (message) => {
    const where = `${message.text()} ${message.location().url}`;
    if (message.type() === 'error' && !expected.get(page).some((fragment) => where.includes(fragment))) errors.get(page).push(where);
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

/** Chamada à API de dentro da página (o cookie __Host- Secure só vai pelo navegador em http://127.0.0.1). */
const api = (page, method, path, body) =>
  page.evaluate(
    async ({ method: verb, path: url, body: payload }) => {
      const response = await fetch(url, {
        method: verb,
        headers: payload === undefined ? {} : { 'content-type': 'application/json' },
        body: payload === undefined ? undefined : JSON.stringify(payload),
      });
      return { status: response.status, body: await response.json().catch(() => ({})) };
    },
    { method, path, body },
  );

async function profileByCode(page, code) {
  const { body } = await api(page, 'GET', `/api/perfis?busca=${code}`);
  const item = body.itens.find((row) => row.codigo === code);
  return (await api(page, 'GET', `/api/perfis/${item.id}`)).body;
}

const granted = (detail) =>
  detail.matriz.flatMap((entry) => entry.acoes.filter((a) => a.concedida).map((a) => ({ modulo: entry.modulo, acao: a.acao })));

/** Devolve a matriz original do perfil: decide o que estiver pendente e, se ainda diferente, pede e aprova a volta. */
async function restore(page, code, original) {
  await approver.approveAll();
  const current = await profileByCode(page, code);
  const sent = await api(page, 'PUT', `/api/perfis/${current.id}/permissoes`, { permissoes: granted(original), versao: current.versao });
  if (sent.status === 202) await approver.decide(sent.body.aprovacao);
}

/** Cria um perfil pela API e aprova; devolve o id. */
async function createProfile(page, prefix, nome) {
  const sent = await api(page, 'POST', '/api/perfis', { codigo: `${prefix}${Date.now().toString(36).toUpperCase()}`, nome });
  expect(sent.status).toBe(202);
  return (await approver.decide(sent.body.aprovacao)).registro;
}

test.describe('ADMIN administra perfis', () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await signIn(page, 'admin.ficticio');
  });

  test('menu, lista e novo perfil: todos os erros de uma vez; depois o perfil criado com a matriz vazia e o histórico', async ({
    page,
  }) => {
    expected.get(page).push('status of 400');
    await page.getByRole('navigation').getByRole('link', { name: 'Perfis de acesso' }).click();
    await expect(page).toHaveURL(/\/perfis$/);
    await expect(page).toHaveTitle('Perfis de acesso · Pulso');
    await expect(page.locator('.pf-grid-table tbody tr')).toHaveCount(5); // os 5 oficiais do seed
    await page.getByRole('link', { name: 'Novo perfil' }).click();
    await page.getByRole('button', { name: 'Criar perfil' }).click();
    const summary = page.locator('.pf-form-errors');
    await expect(summary.getByRole('link')).toHaveText(['Informe o código do perfil.', 'Informe o nome do perfil.']);
    await expect(page.getByLabel('Código')).toBeFocused();
    await page.getByLabel('Código').fill(`E2E_${Date.now().toString(36).toUpperCase()}`);
    await page.getByLabel('Nome').fill('  operador   (FACILITIES) ');
    await page.getByRole('button', { name: 'Criar perfil' }).click();
    await expect(summary.getByRole('link')).toHaveText(['Já existe um perfil com este nome.']); // sem diferenciar maiúsculas
    await page.getByLabel('Nome').fill(`Perfil de teste ${Date.now()}`);
    await page.getByRole('button', { name: 'Criar perfil' }).click();
    await expect(page.locator('.pf-flash')).toHaveText(SENT);
    await expect(page).toHaveURL(/\/aprovacoes\/[A-Za-z0-9-]+$/); // o perfil só existe depois de aprovado
    await approver.decide(page.url().split('/').at(-1));
    await page.reload();
    await page.getByRole('link', { name: 'Abrir o perfil' }).click();
    await expect(page.locator('.pf-details')).toContainText('Criado na aplicação');
    await expect(page.locator('.pf-matrix input[type="checkbox"]')).toHaveCount(46); // o catálogo: 9 ações da E0 + 15 da E1 + 4 da E2 + 4 da E3 + 4 da E4 + 4 da E5 + 3 da E6 + 3 da NSI-36
    await expect(page.locator('.pf-matrix input:checked')).toHaveCount(0);
    await expect(page.locator('.pf-history-item').first()).toContainText('Cadastro');
    await expect(page.locator('.pf-history-item').first()).toContainText('admin2.ficticio');
  });

  test('sucesso → recusa: some o verde antigo e fica UMA só região de erro', async ({ page }) => {
    const original = await profileByCode(page, 'DIRETORIA');
    const admin = await profileByCode(page, 'ADMIN');
    try {
      await page.goto(`/perfis/${original.id}`);
      await page.getByLabel('Usuários — ver').check();
      await page.getByRole('button', { name: 'Salvar alterações' }).click();
      await expect(page.locator('.pf-flash')).toHaveText(SENT);

      expected.get(page).push('status of 400');
      await page.goto(`/perfis/${admin.id}`);
      await page.getByLabel('Perfis de acesso — editar').uncheck();
      await page.getByRole('button', { name: 'Salvar alterações' }).click();
      await expect(page.getByText(LAST_ADMIN)).toBeVisible();
      await expect(page.locator('.pf-flash')).toHaveCount(0);
      await expect(page.locator('main').getByRole('alert')).toHaveCount(1);
      await expect(page.locator('main').getByText(LAST_ADMIN)).toHaveCount(1);
    } finally {
      await restore(page, 'DIRETORIA', original);
    }
  });

  test('efeito imediato: dar "Usuários — ver" à DIRETORIA vale assim que aprovado (mesma sessão, menu inclusive); tirar volta a 403', async ({
    page,
    browser,
  }, testInfo) => {
    const other = await browser.newContext({ baseURL: testInfo.project.use.baseURL });
    const diretoria = await other.newPage();
    await signIn(diretoria, 'diretoria.ficticio');
    const usersStatus = () => diretoria.evaluate(async () => (await fetch('/api/usuarios')).status);
    const original = await profileByCode(page, 'DIRETORIA');
    try {
      expect(await usersStatus()).toBe(403);
      await page.goto(`/perfis/${original.id}`);
      await page.getByLabel('Usuários — ver').check();
      await page.getByRole('button', { name: 'Salvar alterações' }).click();
      await expect(page.locator('.pf-flash')).toHaveText(SENT);
      expect(await usersStatus()).toBe(403); // pedido: ainda não vale
      await approver.approveAll();
      expect(await usersStatus()).toBe(200); // a mesma sessão da diretoria, sem novo login
      await diretoria.reload();
      await expect(diretoria.getByRole('navigation').getByRole('link', { name: 'Usuários', exact: true })).toBeVisible();

      await page.reload();
      await expect(page.locator('.pf-history-item').first()).toContainText('Permissão concedida');
      await expect(page.locator('.pf-history-item').first()).toContainText('Usuários · ver');
      await page.getByLabel('Usuários — ver').uncheck();
      await page.getByRole('button', { name: 'Salvar alterações' }).click();
      await expect(page.locator('.pf-flash')).toHaveText(SENT);
      await approver.approveAll();
      expect(await usersStatus()).toBe(403);
    } finally {
      await restore(page, 'DIRETORIA', original);
      await other.close();
    }
  });

  test('CSV da lista de perfis (F-07): baixa com BOM e ";"; sem "exportar" o botão some e a API dá 403', async ({
    page,
    browser,
  }, testInfo) => {
    const original = await profileByCode(page, 'ADMIN');
    // E9 (revisão independente, achado 1; DA-76): quem está no ADMIN não decide pedidos sobre o ADMIN, e sem um aprovador de
    // acesso fora dele o pedido é recusado na hora. O teste monta o que a DA-76 pede: o FINANCEIRO ganha "Aprovações de acesso"
    // (o ADMIN2, fora do FINANCEIRO, aprova) e a pessoa do FINANCEIRO decide as mudanças no ADMIN. Tudo volta no fim.
    const financeiro = await profileByCode(page, 'FINANCEIRO');
    const toFinanceiro = await api(page, 'PUT', `/api/perfis/${financeiro.id}/permissoes`, {
      permissoes: [...granted(financeiro), { modulo: 'approvals-access', acao: 'approve' }],
      versao: financeiro.versao,
    });
    expect(toFinanceiro.status).toBe(202);
    await approver.decide(toFinanceiro.body.aprovacao);
    const outside = await openSession(browser, 'financeiro.ficticio', testInfo.project.use.baseURL);
    try {
      await page.goto('/perfis?busca=facilities');
      await expect(page.locator('.pf-grid-table tbody tr')).toHaveCount(1);
      const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'CSV' }).click()]);
      expect(download.suggestedFilename()).toMatch(/^pulso-perfis-\d{4}-\d{2}-\d{2}\.csv$/);
      const bytes = await readFile(await download.path());
      expect([...bytes.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
      expect(bytes.subarray(3).toString('utf8')).toBe(
        'Código;Nome;Situação;Tipo\r\nOPERADOR;Operador (Facilities);Ativo;Oficial (da especificação)\r\n',
      );

      const withoutExport = granted(original).filter((item) => !(item.modulo === 'access-profiles' && item.acao === 'export'));
      const sent = await api(page, 'PUT', `/api/perfis/${original.id}/permissoes`, { permissoes: withoutExport, versao: original.versao });
      expect(sent.status).toBe(202);
      await outside.decide(sent.body.aprovacao);
      await page.goto('/perfis');
      await expect(page.locator('.pf-grid-table tbody tr').first()).toBeVisible();
      await expect(page.getByRole('button', { name: 'CSV' })).toHaveCount(0);
      expected.get(page).push('status of 403');
      expect((await api(page, 'GET', '/api/perfis/exportar.csv')).status).toBe(403);
    } finally {
      // A volta do ADMIN também é decidida por quem está fora dele; depois, o FINANCEIRO volta ao original (o ADMIN2 decide).
      const current = await profileByCode(page, 'ADMIN');
      const back = await api(page, 'PUT', `/api/perfis/${current.id}/permissoes`, {
        permissoes: granted(original),
        versao: current.versao,
      });
      if (back.status === 202) await outside.decide(back.body.aprovacao);
      await outside.close();
      await restore(page, 'FINANCEIRO', financeiro);
    }
  });

  test('salvar sem mudança: "Nenhuma alteração para salvar."; nunca sem administrador: o ADMIN não tira de si "editar"', async ({
    page,
  }) => {
    const adminProfile = await profileByCode(page, 'ADMIN');
    await page.goto(`/perfis/${adminProfile.id}`);
    await expect(page.getByText('O perfil Administrador oficial não pode ser inativado.')).toBeVisible();
    await page.getByRole('button', { name: 'Salvar alterações' }).click();
    await expect(page.locator('.pf-flash')).toHaveText('Nenhuma alteração para salvar.');

    expected.get(page).push('status of 400');
    await page.getByLabel('Perfis de acesso — editar').uncheck();
    await page.getByRole('button', { name: 'Salvar alterações' }).click();
    await expect(page.getByText(LAST_ADMIN)).toBeVisible();
    await page.reload();
    await expect(page.getByLabel('Perfis de acesso — editar')).toBeChecked(); // nada foi gravado
  });

  test('duas abas: a segunda é bloqueada até decidir a primeira (uma pendência por registro)', async ({ page, context }) => {
    expected.get(page).push('status of 409');
    const id = await createProfile(page, 'E2E_C', `Conflito ${Date.now()}`);
    const other = await context.newPage();
    await page.goto(`/perfis/${id}`);
    await other.goto(`/perfis/${id}`);
    await page.getByLabel('Trilha de auditoria — ver').check();
    await page.getByRole('button', { name: 'Salvar alterações' }).click();
    await expect(page.locator('.pf-flash')).toHaveText(SENT);
    await other.getByLabel('Usuários — ver').check();
    await other.getByRole('button', { name: 'Salvar alterações' }).click();
    await expect(
      other.getByText('Já existe uma alteração deste registro esperando aprovação. Aguarde a decisão antes de enviar outra.'),
    ).toBeVisible();
    await other.close();
    await approver.approveAll();
  });

  test('inativar um perfil criado: confirmação (Esc cancela e devolve o foco) e situação "Inativo"', async ({ page }) => {
    const id = await createProfile(page, 'E2E_I', `Inativar ${Date.now()}`);
    await page.goto(`/perfis/${id}`);
    const open = page.getByRole('button', { name: 'Inativar perfil' });
    await open.click();
    await expect(page.locator('dialog[open]')).toContainText(
      'Quem está neste perfil perde, na próxima ação, as permissões que vêm só dele.',
    );
    await expect(page.locator('dialog[open]')).toContainText(LAST_ADMIN);
    await page.keyboard.press('Escape');
    await expect(open).toBeFocused();
    await open.click();
    await page.locator('dialog[open]').getByRole('button', { name: 'Inativar', exact: true }).click();
    await expect(page.locator('.pf-flash')).toHaveText(SENT);
    await expect(page.locator('.pf-details')).toContainText('Ativo');
    await approver.approveAll();
    await page.reload();
    await expect(page.locator('.pf-details')).toContainText('Inativo');
    await expect(page.getByRole('button', { name: 'Ativar perfil' })).toBeVisible();
    await expect(page.locator('.pf-history-item').first()).toContainText('Inativação');
  });
});

test.describe('quem não administra perfis', () => {
  for (const login of ['operador.ficticio', 'aprovador.ficticio', 'financeiro.ficticio', 'diretoria.ficticio']) {
    test(`${login}: sem o item de menu; /perfis mostra "sem permissão"; API 403`, async ({ page }) => {
      expected.get(page).push('status of 403');
      await signIn(page, login);
      await expect(page.getByRole('link', { name: 'Perfis de acesso' })).toHaveCount(0);
      await page.goto('/perfis');
      await expect(page.getByText('Você não tem permissão para ver esta lista.')).toBeVisible();
      expect((await api(page, 'GET', '/api/perfis')).status).toBe(403);
    });
  }
});

test.describe('celular 390×844', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test('matriz em lista por módulo (uma coluna), caixas com 44 px, sem rolagem horizontal', async ({ page }) => {
    await signIn(page, 'admin.ficticio');
    const admin = await profileByCode(page, 'ADMIN');
    await page.goto(`/perfis/${admin.id}`);
    await expect(page.locator('.pf-matrix')).toBeVisible();
    const layout = await page.evaluate(() => ({
      overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
      columns: new Set([...document.querySelectorAll('.pf-matrix-module')].map((node) => Math.round(node.getBoundingClientRect().left)))
        .size,
      small: [...document.querySelectorAll('.pf-matrix-option, main button, main a.pf-button')].filter((node) => {
        const box = node.getBoundingClientRect();
        return box.width > 0 && box.height < 44;
      }).length,
    }));
    expect(layout).toEqual({ overflow: false, columns: 1, small: 0 });
  });
});
