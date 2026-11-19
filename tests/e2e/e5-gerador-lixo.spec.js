// E5 — gerador e lixo orgânico no navegador real (Edge), servidor real e banco de TESTE pulso_test_e2e. Os parâmetros entram
// pela API (fila; o APROVADOR aprova); na tela, o OPERADOR lança as ocorrências e os valores do mês (com o erro levando o foco
// ao campo), calcula e confere os totais (gerador; lixo de ago/2026 = R$ 25.046,60). Prints em 390×844 em
// docs/qa/e5-celular/. Clientes FICTÍCIOS (CLI-xx).
import { mkdirSync, readFileSync } from 'node:fs';
import { test, expect } from '@playwright/test';
import { openSession, submitViaApi } from './e2e-approvals.js';
import { deleteE2EApprovals } from './e2e-cleanup.js';

const PRINTS = 'docs/qa/e5-celular';
const errors = new WeakMap();
const expected = new WeakMap();
const ptbr = (text) => String(text).replace('.', ',');
const lixoFixture = JSON.parse(readFileSync(new URL('../aceite/fixtures/lixo-2026-08.json', import.meta.url), 'utf8'));

test.describe.configure({ mode: 'serial' });
test.beforeAll(() => mkdirSync(PRINTS, { recursive: true }));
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

const getJson = (page, url) => page.evaluate(async (path) => (await fetch(path)).json(), url);
const post = (page, url, body) =>
  page.evaluate(
    async ({ path, payload }) =>
      (await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload) })).status,
    { path: url, payload: body },
  );

async function screenshot(page, name, ready) {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload();
  await page.getByText(ready).first().waitFor();
  await page.evaluate(() => document.fonts.ready);
  const widths = await page.evaluate(() => ({
    scroll: document.documentElement.scrollWidth,
    client: document.documentElement.clientWidth,
  }));
  expect(widths.scroll, 'rolagem horizontal').toBeLessThanOrEqual(widths.client);
  await page.evaluate(() => {
    document.activeElement?.blur();
    window.scrollTo(0, 0);
  });
  await page.screenshot({ path: `${PRINTS}/${name}.png`, fullPage: true });
  await page.setViewportSize({ width: 1280, height: 800 });
}

async function signIn(page) {
  await page.goto('/login');
  await page.getByLabel('Usuário').fill('operador.ficticio');
  await page.getByLabel('Senha').fill(process.env.PULSO_E2E_PASSWORD);
  await page.getByRole('button', { name: 'Acessar' }).click();
  await expect(page).toHaveURL(/\/$/);
}

/** Um mês com o rateio ABERTO (abre o seguinte, se preciso). */
async function openMonth(page, rateio) {
  const months = (await getJson(page, '/api/competencias')).itens.sort((a, b) => a.mes.localeCompare(b.mes));
  let month = months.findLast((c) => c.rateios.some((r) => r.rateio === rateio && r.estado === 'ABERTO'))?.mes;
  if (!month) {
    const last = months.at(-1)?.mes;
    month = last ? new Date(Date.UTC(Number(last.slice(0, 4)), Number(last.slice(5)), 1)).toISOString().slice(0, 7) : '2026-10';
    expect(await post(page, '/api/competencias', { mes: month })).toBe(200);
  }

  return month;
}

/** Grupo de teste e os clientes (os que já existem são reaproveitados); devolve nome → id. */
async function clientsByName(page, approver, names) {
  if (!(await getJson(page, '/api/grupos')).itens.some((g) => g.codigo === 'E5')) {
    await approver.decide(await submitViaApi(page, 'POST', '/api/grupos', { codigo: 'E5', nome: 'Grupo da E5' }));
  }

  const group = (await getJson(page, '/api/grupos')).itens.find((g) => g.codigo === 'E5').id;
  const known = (await getJson(page, '/api/clientes/opcoes')).itens.map((c) => c.nome);
  for (const nome of names.filter((n) => !known.includes(n))) {
    await approver.decide(await submitViaApi(page, 'POST', '/api/clientes', { nome, grupos: [{ grupo: group, inicio: '2026-01' }] }));
  }

  const clients = (await getJson(page, '/api/clientes/opcoes')).itens;
  return (nome) => clients.find((c) => c.nome === nome).id;
}

test('Gerador do mês: ocorrência pela tela (queda de outro mês recusada com foco no campo), cálculo R$ 312,33; 390×844', async ({
  page,
  browser,
}, testInfo) => {
  const approver = await openSession(browser, 'aprovador.ficticio', testInfo.project.use.baseURL);
  await signIn(page);
  const month = await openMonth(page, 'GERADOR');
  const id = await clientsByName(page, approver, ['CLI-40', 'CLI-41']);
  const vig = { inicio: month, justificativa: 'Teste E2E' };
  for (const [chave, valor] of [
    ['gerador.litros_hora', '93,2'],
    ['gerador.kw_hora', '400'],
    ['gerador.preco_diesel', '6,9534'],
    ['gerador.manutencao_kw', '0,5'],
    ['gerador.depreciacao_kw', '0,222325293922249'],
  ]) {
    await approver.decide(await submitViaApi(page, 'POST', `/api/parametros/${chave}/vigencias`, { valor, ...vig }));
  }

  const itens = [
    { cliente: id('CLI-40'), percentual: '60' },
    { cliente: id('CLI-41'), percentual: '40' },
  ];
  await approver.decide(await submitViaApi(page, 'POST', '/api/parametros/gerador.clientes/vigencias', { itens, ...vig }));

  await page.goto(`/competencias/${month}`);
  await page.getByRole('link', { name: 'Abrir Gerador do mês' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(`Gerador G3 — ${month.slice(5)}/${month.slice(0, 4)}`);
  const next = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)), 1)).toISOString().slice(0, 7);
  expected.get(page).push(`(Bad Request) http://127.0.0.1:5191/api/gerador/meses/${month}/entradas/ocorrencias`);
  await page.getByRole('button', { name: 'Adicionar ocorrência' }).click();
  const queda = page.getByLabel('Queda (data e hora)');
  await queda.fill(`${next}-03T09:00`);
  await page.getByLabel('Retorno (data e hora)').fill(`${next}-03T09:20`);
  await page.getByRole('button', { name: 'Gravar ocorrências' }).click();
  await expect(page.getByRole('alert')).toContainText('a queda é de outro mês');
  await expect(queda).toBeFocused();
  await queda.fill(`${month}-03T09:00`);
  await page.getByLabel('Retorno (data e hora)').fill(`${month}-03T09:20`);
  await page.getByLabel('Observação', { exact: true }).first().fill('teste semanal');
  // C2 (E9.1): "+ Repetir semanal" acrescenta +7 dias (mesma hora e duração) só dentro do mês, para revisão antes de gravar.
  await page.getByRole('button', { name: '+ Repetir semanal' }).click();
  await expect(page.getByText('acrescentada(s) para revisão')).toBeVisible();
  await expect(page.getByLabel('Queda (data e hora)').nth(1)).toHaveValue(`${month}-10T09:00`);
  await expect(page.getByLabel('Retorno (data e hora)').nth(1)).toHaveValue(`${month}-10T09:20`);
  for (const value of await page.getByLabel('Queda (data e hora)').evaluateAll((nodes) => nodes.map((node) => node.value))) {
    expect(value.startsWith(`${month}-`)).toBe(true);
  }

  // o cálculo abaixo é de uma ocorrência só: tira as repetidas antes de gravar
  while ((await page.getByLabel('Queda (data e hora)').count()) > 1) {
    await page.getByRole('button', { name: 'Remover ocorrência 2' }).click();
  }

  await page.getByRole('button', { name: 'Gravar ocorrências' }).click();
  await expect(page.locator('.pf-flash')).toContainText('Seção gravada');

  await page.getByRole('button', { name: 'Calcular' }).click();
  await expect(page.locator('.pf-flash')).toContainText('Cálculo gravado (versão 1).');
  // 20 min × 400 kW × R$ 2,3424674939/kW = R$ 312,33; 60% e 40% fecham exatos no total.
  const calc = page.getByRole('region', { name: 'Cálculo' });
  await expect(calc.getByText('R$ 312,33').first()).toBeVisible();
  await expect(calc.getByText('CLI-40 — R$ 187,40')).toBeVisible();
  await expect(calc.getByText('CLI-41 — R$ 124,93')).toBeVisible();
  await screenshot(page, '01-gerador-do-mes', 'CLI-40 — R$ 187,40');

  // E9.3 (DA-81, C8): o preço do diesel do mês é lançado na tela, sem aprovação, e vale no lugar do parâmetro; vazio volta
  // ao parâmetro (o mesmo total de antes).
  const diesel = page.getByLabel('Preço médio do diesel (R$/L)');
  await diesel.fill('13,9068');
  await page.getByRole('button', { name: 'Gravar preço do diesel' }).click();
  await expect(page.locator('.pf-flash')).toContainText('Seção gravada');
  await expect(page.locator('.pf-flash')).not.toContainText('aprovação');
  await page.getByRole('button', { name: 'Calcular' }).click();
  await expect(page.locator('.pf-flash')).toContainText('Cálculo gravado (versão 2).');
  await expect(calc.getByText('CLI-40 — R$ 187,40')).toHaveCount(0);
  await page.getByLabel('Preço médio do diesel (R$/L)').fill('');
  await page.getByRole('button', { name: 'Gravar preço do diesel' }).click();
  await expect(page.locator('.pf-flash')).toContainText('Seção gravada');
  await page.getByRole('button', { name: 'Calcular' }).click();
  await expect(page.locator('.pf-flash')).toContainText('Cálculo gravado (versão 3).');
  await expect(page.getByRole('region', { name: 'Cálculo' }).getByText('CLI-40 — R$ 187,40')).toBeVisible();
  await approver.close();
});

test('Lixo do mês: valores pela tela (número ambíguo recusado com foco), cálculo de ago/2026 = R$ 25.046,60 e contrato R$ 3.500,00; 390×844', async ({
  page,
  browser,
}, testInfo) => {
  const approver = await openSession(browser, 'aprovador.ficticio', testInfo.project.use.baseURL);
  await signIn(page);
  const month = await openMonth(page, 'LIXO');
  const fx = lixoFixture;
  const id = await clientsByName(page, approver, fx.clientes);
  const vig = { inicio: month, justificativa: 'Teste E2E' };
  const values = { ...fx.parametros, 'lixo.cliente_g2g3': fx.clienteDividido, 'lixo.cliente_contrato': fx.clienteContrato };
  for (const [chave, value] of Object.entries(values)) {
    const valor = /^CLI-\d+$/.test(value) ? id(value) : ptbr(value);
    await approver.decide(await submitViaApi(page, 'POST', `/api/parametros/${chave}/vigencias`, { valor, ...vig }));
  }

  const itens = fx.distribuicao.map((d) => ({
    cliente: id(d.cliente),
    percentual: ptbr(d.percentual),
    extras: { ajusteAdm: ptbr(d.ajusteAdm) },
  }));
  await approver.decide(await submitViaApi(page, 'POST', '/api/parametros/lixo.clientes/vigencias', { itens, ...vig }));

  await page.goto(`/competencias/${month}`);
  await page.getByRole('link', { name: 'Abrir Lixo orgânico do mês' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(`Lixo orgânico — ${month.slice(5)}/${month.slice(0, 4)}`);
  expected.get(page).push(`(Bad Request) http://127.0.0.1:5191/api/lixo/meses/${month}/entradas/valores`);
  await page.getByLabel('Lixo orgânico G1/G2 (R$)').fill('3.405,12');
  const g3 = page.getByLabel('Lixo orgânico G3 (R$)');
  await g3.fill('12.504'); // ambíguo: recusado, com o foco no campo
  await page.getByRole('button', { name: 'Gravar valores' }).click();
  await expect(page.getByRole('alert')).toContainText('Valor ambíguo. Digite 1234 ou 1.234,00.');
  await expect(g3).toBeFocused();
  await g3.fill('12.504,52');
  await page.getByRole('button', { name: 'Gravar valores' }).click();
  await expect(page.locator('.pf-flash')).toContainText('Seção gravada');
  await expect(page.getByLabel('Lixo orgânico G3 (R$)')).toHaveValue('12.504,52');

  await page.getByRole('button', { name: 'Calcular' }).click();
  await expect(page.locator('.pf-flash')).toContainText('Cálculo gravado (versão 1).');
  const calc = page.getByRole('region', { name: 'Cálculo' });
  await expect(calc.getByText('R$ 25.046,60').first()).toBeVisible();
  await expect(calc.getByText('CLI-32 — R$ 3.500,00')).toBeVisible();
  await expect(calc.getByText('CLI-28 — R$ 337,37')).toBeVisible();
  await screenshot(page, '02-lixo-do-mes', 'CLI-32 — R$ 3.500,00');

  // E9.3 (DA-81 e item 5): as pesagens do mês ficam na tela, sem aprovação, com o cliente do cadastro ao lado do papel.
  await expect(page.locator('label[for="pf-lixo-pesagemClienteContrato"]')).toContainText(`— ${fx.clienteContrato}`);
  await expect(page.locator('label[for="pf-lixo-pesagemClienteG2g3"]')).toContainText(`— ${fx.clienteDividido}`);
  await page.getByLabel(/Pesagem da Via \(kg\)/).fill('1');
  await page.getByRole('button', { name: 'Gravar pesagens' }).click();
  await expect(page.locator('.pf-flash')).toContainText('Seção gravada');
  await page.getByRole('button', { name: 'Calcular' }).click();
  await expect(page.locator('.pf-flash')).toContainText('Cálculo gravado (versão 2).');
  await expect(calc.getByText('CLI-28 — R$ 337,37')).toHaveCount(0);

  // Revisão da E9.3 (A1): uma pesagem de 4 dígitos volta da tela e é regravada sem "valor ambíguo"; a dica mostra o
  // parâmetro que vale com o campo vazio (M2).
  await expect(page.getByText(/Vazio = o parâmetro: [\d.,]+ kg\./).first()).toBeVisible();
  await page.getByLabel(/Pesagem do bloco G1\/G2 \(kg\)/).fill('1500');
  await page.getByRole('button', { name: 'Gravar pesagens' }).click();
  await expect(page.locator('.pf-flash')).toContainText('Seção gravada');
  await expect(page.getByLabel(/Pesagem do bloco G1\/G2 \(kg\)/)).toHaveValue('1500');
  await page.getByLabel(/Pesagem da Via \(kg\)/).fill('2');
  await page.getByRole('button', { name: 'Gravar pesagens' }).click();
  await expect(page.locator('.pf-flash')).toContainText('Seção gravada');
  await approver.close();
});
