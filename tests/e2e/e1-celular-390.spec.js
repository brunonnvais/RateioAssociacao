// QA celular da E1 por E2E automatizado (como na E0): as telas novas em 390×844. Para cada tela: sem rolagem horizontal da
// página e um print em docs/qa/e1-celular/ (conferência visual humana pendente). Prepara os próprios dados pela API (OPERADOR
// pede, APROVADOR aprova), então roda sozinho ou depois dos roteiros. Dados FICTÍCIOS do banco de TESTE pulso_test_e2e.
import { mkdirSync } from 'node:fs';
import { test, expect } from '@playwright/test';
import { openSession, submitViaApi } from './e2e-approvals.js';
import { deleteE2EApprovals } from './e2e-cleanup.js';

const PRINTS = 'docs/qa/e1-celular';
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
  await page.evaluate(() => {
    document.activeElement?.blur();
    window.scrollTo(0, 0); // o print começa no topo (o cabeçalho fixo não cai no meio da página inteira)
  });
  await page.screenshot({ path: `${PRINTS}/${file}.png`, fullPage: true });
}

async function signIn(page, login) {
  await page.goto('/login');
  await page.getByLabel('Usuário (e-mail corporativo)').fill(login);
  await page.getByLabel('Senha', { exact: true }).fill(process.env.PULSO_E2E_PASSWORD);
  await page.getByRole('button', { name: 'Acessar' }).click();
  await expect(page).toHaveURL(/\/$/);
}

/** JSON de uma rota GET pela página (mesma origem, com o cookie da sessão). */
const getJson = (page, path) => page.evaluate(async (url) => (await fetch(url)).json(), path);

test('as telas da E1 em 390×844, sem rolagem horizontal', async ({ page, browser }, testInfo) => {
  const approver = await openSession(browser, 'aprovador.ficticio', testInfo.project.use.baseURL);
  await signIn(page, 'operador.ficticio');

  // Dados: grupo G1, cliente CLI-10 (com vigências, alias e contato), CLI-11 e a tabela do vestiário.
  await approver.decide(await submitViaApi(page, 'POST', '/api/grupos', { codigo: 'G1', nome: 'Galpão G1 (fictício)' }));
  const g1 = (await getJson(page, '/api/grupos')).itens.find((group) => group.codigo === 'G1').id;
  await approver.decide(
    await submitViaApi(page, 'POST', '/api/clientes', {
      nome: 'CLI-10',
      razaoSocial: 'Cliente Dez Armazéns Gerais Ltda. (fictício)',
      grupos: [{ grupo: g1, inicio: '2026-01' }],
      fiscal: [{ emiteNf: true, pctImposto: '14,25', inicio: '2026-01' }],
      codigos: [{ rateio: 'G1G2', tipo: 'UC', codigo: 'UC-000010', inicio: '2026-01' }],
      aliases: [{ origem: 'G1G2', texto: 'CLIENTE DEZ ARMAZENS GERAIS LTDA' }],
    }),
  );
  await approver.decide(await submitViaApi(page, 'POST', '/api/clientes', { nome: 'CLI-11', grupos: [{ grupo: g1, inicio: '2026-01' }] }));
  const clients = (await getJson(page, '/api/clientes/opcoes')).itens;
  const id = (name) => clients.find((client) => client.nome === name).id;
  await approver.decide(
    await submitViaApi(page, 'PUT', `/api/clientes/${id('CLI-10')}/contatos`, {
      contatos: [{ nome: 'Contato Fictício', email: 'contato.ficticio@example.com' }],
    }),
  );
  await approver.decide(
    await submitViaApi(page, 'POST', '/api/parametros/g3.vestiario/vigencias', {
      itens: [
        { cliente: id('CLI-10'), percentual: '66,666667' },
        { cliente: id('CLI-11'), percentual: '33,333333' },
      ],
      inicio: '2026-01',
      justificativa: 'Divisão fictícia do teste',
    }),
  );

  await page.goto('/clientes');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Clientes');
  await expect(page.getByRole('link', { name: 'Visualizar CLI-10' })).toBeVisible();
  await checkScreen(page, '01-clientes');

  await page.goto('/clientes/novo');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Novo cliente');
  for (const add of ['Adicionar grupo', 'Adicionar regra fiscal', 'Adicionar código', 'Adicionar nome da planilha']) {
    await page.getByRole('button', { name: add }).click();
  }
  await checkScreen(page, '02-novo-cliente');

  await page.goto(`/clientes/${id('CLI-10')}`);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('CLI-10');
  await expect(page.getByText('Contato Fictício · contato.ficticio@example.com')).toBeVisible();
  await checkScreen(page, '03-detalhe-do-cliente');

  await page.getByRole('link', { name: 'Editar cliente' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Editar CLI-10');
  await expect(page.getByLabel('Grupo', { exact: true })).toHaveValue(g1);
  await checkScreen(page, '04-editar-cliente');

  await page.goto('/grupos');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Grupos');
  await expect(page.getByText('Galpão G1 (fictício)')).toBeVisible();
  await checkScreen(page, '05-grupos');

  await page.goto('/parametros?mes=2026-02');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Parâmetros');
  await expect(page.getByText(/CLI-10: 66,666667%/)).toBeVisible();
  await checkScreen(page, '06-parametros');

  await page.goto('/parametros/g3.vestiario');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Divisão do Relógio 6 (vestiário)');
  await expect(page.getByText('Soma: 100%')).toBeVisible();
  await checkScreen(page, '07-parametro-tabela');

  // O mês seguinte ao último aberto (ou o primeiro, se a base está vazia).
  const months = (await getJson(page, '/api/competencias')).itens.map((c) => c.mes).sort();
  const last = months.at(-1);
  const next = last ? new Date(Date.UTC(Number(last.slice(0, 4)), Number(last.slice(5)), 1)).toISOString().slice(0, 7) : '2026-10';
  await page.goto('/competencias');
  await page.getByLabel('Mês de competência').fill(next);
  await page.getByRole('button', { name: 'Abrir mês' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(`Competência ${next.slice(5)}/${next.slice(0, 4)}`);
  const g1g2 = page.getByRole('region', { name: 'Energia G1+G2' });
  await g1g2.getByText('Lançar ajuste (exceção do mês) em Energia G1+G2').click();
  await g1g2.getByLabel('Cliente').selectOption({ label: 'CLI-10' });
  await g1g2.getByLabel('Valor', { exact: true }).fill('1.234,56');
  await g1g2.getByLabel('Justificativa').fill('Ajuste fictício do teste');
  await g1g2.getByRole('button', { name: 'Lançar ajuste' }).click();
  await expect(g1g2.getByText('CLI-10 · R$ 1.234,56')).toBeVisible();
  await page.getByRole('region', { name: 'Energia G3' }).getByRole('button', { name: 'Enviar para conferência' }).click();
  await expect(page.getByRole('region', { name: 'Energia G3' }).getByText('Em conferência')).toBeVisible();
  await checkScreen(page, '09-detalhe-da-competencia');

  await page.goto('/competencias');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Competências');
  await checkScreen(page, '08-competencias');
  await approver.close();
});
