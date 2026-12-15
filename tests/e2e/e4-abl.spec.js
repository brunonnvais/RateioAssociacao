// E4 — rateio por área ABL no navegador real (Edge), servidor real e banco de TESTE pulso_test_e2e. O OPERADOR cadastra uma área
// pela tela e o APROVADOR aprova; no mês, lança pelo formulário (grupos → participantes), confere valores e comunicado e
// exclui com motivo. Prints em 390×844 em docs/qa/e4-celular/. Clientes FICTÍCIOS (CLI-xx).
import { mkdirSync } from 'node:fs';
import { test, expect } from '@playwright/test';
import { openSession, submitViaApi } from './e2e-approvals.js';
import { deleteE2EApprovals } from './e2e-cleanup.js';

const PRINTS = 'docs/qa/e4-celular';
const errors = new WeakMap();
const expected = new WeakMap();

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

test('ABL: área pela tela, lançamento pelo formulário (valores e comunicado), exclusão com motivo; 390×844', async ({
  page,
  browser,
}, testInfo) => {
  const approver = await openSession(browser, 'aprovador.ficticio', testInfo.project.use.baseURL);
  await page.goto('/login');
  await page.getByLabel('Usuário').fill('operador.ficticio');
  await page.getByLabel('Senha').fill(process.env.PULSO_E2E_PASSWORD);
  await page.getByRole('button', { name: 'Acessar' }).click();
  await expect(page).toHaveURL(/\/$/);

  const months = (await getJson(page, '/api/competencias')).itens.sort((a, b) => a.mes.localeCompare(b.mes));
  let month = months.findLast((c) => c.rateios.some((r) => r.rateio === 'ABL' && r.estado !== 'FECHADO'))?.mes;
  if (!month) {
    const last = months.at(-1)?.mes;
    month = last ? new Date(Date.UTC(Number(last.slice(0, 4)), Number(last.slice(5)), 1)).toISOString().slice(0, 7) : '2026-10';
    expect(await post(page, '/api/competencias', { mes: month })).toBe(200);
  }

  // Preparação pela API: grupo, dois clientes (um com NF), a área do segundo, o modelo e a tx adm. padrão.
  if (!(await getJson(page, '/api/grupos')).itens.some((g) => g.codigo === 'ABL1')) {
    await approver.decide(await submitViaApi(page, 'POST', '/api/grupos', { codigo: 'ABL1', nome: 'Grupo ABL de teste' }));
  }

  const group = (await getJson(page, '/api/grupos')).itens.find((g) => g.codigo === 'ABL1').id;
  const known = (await getJson(page, '/api/clientes/opcoes')).itens.map((c) => c.nome);
  for (const [nome, fiscal] of [
    ['CLI-26', []],
    ['CLI-27', [{ emiteNf: true, pctImposto: '14,25', inicio: '2026-01' }]],
  ]) {
    if (!known.includes(nome))
      await approver.decide(
        await submitViaApi(page, 'POST', '/api/clientes', { nome, grupos: [{ grupo: group, inicio: '2026-01' }], fiscal }),
      );
  }

  const clients = (await getJson(page, '/api/clientes/opcoes')).itens;
  const id = (nome) => clients.find((c) => c.nome === nome).id;
  const vig = { inicio: month, justificativa: 'Teste E2E' };
  const setup = await getJson(page, '/api/abl/cadastros');
  if (!setup.areas.some((a) => a.nome === 'CLI-27 · ABL1')) {
    await approver.decide(
      await submitViaApi(page, 'POST', '/api/abl/cadastros/areas', { cliente: id('CLI-27'), grupo: group, area: '3.000,00', ...vig }),
    );
  }

  if (setup.modelos.length === 0) {
    await approver.decide(
      await submitViaApi(page, 'POST', '/api/abl/cadastros/modelos', {
        nome: 'Comunicado',
        texto: 'Cliente: {{cliente}} · Valor: R$ {{valor}} · {{numOps}}',
        ordem: 1,
        ...vig,
      }),
    );
  }

  await approver.decide(await submitViaApi(page, 'POST', '/api/parametros/abl.tx_adm_padrao/vigencias', { valor: '15', ...vig }));

  // Área do CLI-26 pela tela.
  await page.getByRole('link', { name: 'Cadastros do ABL' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Cadastros do ABL');
  const areas = page.getByRole('region', { name: 'Áreas por cliente e grupo' });
  if (!setup.areas.some((a) => a.nome === 'CLI-26 · ABL1')) {
    await areas.getByText('Nova área').click();
    const form = areas.locator('details', { hasText: 'Nova área' }).locator('form');
    await form.getByLabel('Cliente').selectOption({ label: 'CLI-26' });
    // Teste do Pedro (12/12), item 16: o grupo aparece pelo nome cadastrado.
    await form.getByLabel('Grupo').selectOption({ label: 'Grupo ABL de teste' });
    await form.getByLabel('Área (m² ABL)').fill('1.000,00');
    await form.getByLabel('Vale a partir de (mês)').fill(month);
    await form.getByLabel('Justificativa').fill('Cadastro inicial');
    await form.getByRole('button', { name: 'Enviar para aprovação' }).click();
    await expect(page).toHaveURL(/\/aprovacoes\/[A-Za-z0-9-]+$/);
    await approver.decide(page.url().split('/').pop());
  }

  await page.goto('/abl/cadastros');
  // A ordem da área nova vem com o próximo número da lista (QA da E4, defeito 6): depende do que já existe.
  await expect(areas.getByText(/^\d+\. CLI-26 · ABL1$/).first()).toBeVisible();
  await screenshot(page, '01-cadastros-do-abl', 'CLI-26 · ABL1');

  // Lançamento pelo formulário.
  await page.goto(`/competencias/${month}`);
  await page.getByRole('link', { name: 'Abrir ABL do mês' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(`ABL — ${month.slice(5)}/${month.slice(0, 4)}`);
  await page.locator('summary', { hasText: 'Novo lançamento' }).click();
  await page.getByLabel('Descrição do serviço').fill('Esgotamento E2E');
  await page.getByLabel('Valor total (R$)').fill('4.000,00');
  await expect(page.getByLabel('Taxa adm. (%)')).toHaveValue('15');
  await page.getByLabel('Grupo ABL de teste', { exact: true }).check();
  await expect(page.getByRole('group', { name: 'CLI-26' })).toBeVisible();
  await page.getByRole('button', { name: 'Lançar' }).click();
  await expect(page.locator('.pf-flash')).toContainText(/Lançamento OPS-\d{4}-\d{4} gravado\./);

  const listed = await getJson(page, `/api/abl/meses/${month}/lancamentos`);
  const lanc = listed.lancamentos.find((l) => l.descricao === 'Esgotamento E2E' && l.situacao === 'ativo');
  const byName = Object.fromEntries(lanc.participantes.map((p) => [p.clienteNome, p]));
  expect([byName['CLI-26'].valorBase, byName['CLI-26'].valorFinal]).toEqual(['1.000,00', '1.176,47']); // ÷ 0,85
  expect([byName['CLI-27'].valorBase, byName['CLI-27'].valorFinal]).toEqual(['3.000,00', '4.115,93']); // 3.000 ÷ 0,85 ÷ 0,8575 = 4.115,932
  const card = page.getByRole('listitem').filter({ hasText: lanc.numero });
  await card.locator('summary', { hasText: 'Comunicados' }).click();
  await expect(card.getByLabel('Comunicado — CLI-26')).toHaveValue(`Cliente: CLI-26 · Valor: R$ 1.176,47 · ${lanc.numero}`);
  // C4 (E9.1): "Abrir no e-mail" é um link mailto: com assunto e o comunicado no corpo (o PDF vai anexado à mão)
  const mail = card.getByRole('link', { name: 'Abrir no e-mail — CLI-26' });
  await expect(card.getByText('Anexe o PDF do demonstrativo antes de enviar.').first()).toBeVisible();
  const href = new URL(await mail.getAttribute('href'));
  expect(href.protocol).toBe('mailto:');
  expect(href.searchParams.get('subject')).toContain(lanc.numero);
  expect(href.searchParams.get('body')).toBe(`Cliente: CLI-26 · Valor: R$ 1.176,47 · ${lanc.numero}`);
  // comunicado curto: cabe no link, e o "Copiar comunicado" (só para o longo) fica escondido
  await expect(card.getByRole('button', { name: 'Copiar comunicado — CLI-26' })).toBeHidden();
  await screenshot(page, '02-abl-do-mes', lanc.numero);

  // Alterar pela fila, com justificativa (DA-53); o erro leva o foco ao campo — inclusive à justificativa do cliente com erro
  // (QA da E4, item 2).
  expected.get(page).push(`/api/abl/lancamentos/${lanc.id}`); // as duas recusas (400) de propósito
  await card.locator('summary', { hasText: 'Alterar lançamento' }).click();
  const edit = card.locator('form');
  await expect(edit.getByLabel('Descrição do serviço')).toHaveValue('Esgotamento E2E');
  await expect(edit.getByRole('group', { name: 'CLI-26' }).getByLabel('Participa')).toBeChecked();
  await edit.getByLabel('Descrição do serviço').fill('Esgotamento E2E (revisado)');
  await edit.getByRole('button', { name: 'Enviar a alteração para aprovação' }).click();
  await expect(edit.getByLabel('Justificativa da alteração')).toBeFocused();
  await edit.getByLabel('Justificativa da alteração').fill('Descrição corrigida');
  const row26 = edit.getByRole('group', { name: 'CLI-26' });
  await row26.locator('summary', { hasText: 'Exceção de pagamento' }).click();
  await row26.getByLabel('Valor negociado (R$)').fill('1.000,00');
  await row26.locator('summary', { hasText: 'Exceção de pagamento' }).click(); // fecha: o erro reabre a linha
  await edit.getByRole('button', { name: 'Enviar a alteração para aprovação' }).click();
  await expect(row26.getByLabel('Justificativa da exceção')).toBeFocused();
  await row26.getByLabel('Valor negociado (R$)').fill('');
  await edit.getByRole('button', { name: 'Enviar a alteração para aprovação' }).click();
  await expect(page.locator('.pf-flash')).toContainText(`Alteração de ${lanc.numero} enviada para aprovação`);
  // QA da E6 (parte 2): um link "Ver o pedido", sem o código no texto.
  const requestId = (await page.locator('.pf-flash').getByRole('link', { name: 'Ver o pedido' }).getAttribute('href')).split('/').pop();
  await expect(page.locator('.pf-flash')).not.toContainText(requestId);
  const stillOld = await getJson(page, `/api/abl/meses/${month}/lancamentos`);
  expect(stillOld.lancamentos.find((l) => l.id === lanc.id).descricao).toBe('Esgotamento E2E');
  await approver.decide(requestId);
  await page.reload();
  await expect(page.getByRole('listitem').filter({ hasText: `${lanc.numero} — Esgotamento E2E (revisado)` })).toBeVisible();

  // Excluir com motivo.
  await card.getByRole('button', { name: 'Excluir lançamento' }).click();
  await page.getByRole('dialog').getByLabel('Motivo').fill('Teste de exclusão');
  await page.getByRole('dialog').getByRole('button', { name: 'Excluir' }).click();
  await expect(page.locator('.pf-flash')).toContainText(`${lanc.numero} excluído.`);
  await expect(page.getByRole('listitem').filter({ hasText: lanc.numero }).getByText('Excluído', { exact: true })).toBeVisible();
  await approver.close();
});

test('QA da E4 (ALTA): marcar o grupo com área, % fixo e cliente não marcado não trava a página; lança com esses dados', async ({
  page,
  browser,
}, testInfo) => {
  const approver = await openSession(browser, 'aprovador.ficticio', testInfo.project.use.baseURL);
  await page.goto('/login');
  await page.getByLabel('Usuário').fill('operador.ficticio');
  await page.getByLabel('Senha').fill(process.env.PULSO_E2E_PASSWORD);
  await page.getByRole('button', { name: 'Acessar' }).click();
  await expect(page).toHaveURL(/\/$/);
  const months = (await getJson(page, '/api/competencias')).itens.sort((a, b) => a.mes.localeCompare(b.mes));
  const month = months.findLast((c) => c.rateios.some((r) => r.rateio === 'ABL' && r.estado === 'ABERTO')).mes;

  // Grupo próprio com os três casos do QA: CLI-28 por área, CLI-29 com 10% fixo, CLI-30 por área e não marcado.
  if (!(await getJson(page, '/api/grupos')).itens.some((g) => g.codigo === 'ABL2')) {
    await approver.decide(await submitViaApi(page, 'POST', '/api/grupos', { codigo: 'ABL2', nome: 'Grupo ABL do QA' }));
  }

  const group = (await getJson(page, '/api/grupos')).itens.find((g) => g.codigo === 'ABL2').id;
  const known = (await getJson(page, '/api/clientes/opcoes')).itens.map((c) => c.nome);
  for (const nome of ['CLI-28', 'CLI-29', 'CLI-30']) {
    if (!known.includes(nome)) {
      await approver.decide(await submitViaApi(page, 'POST', '/api/clientes', { nome, grupos: [{ grupo: group, inicio: '2026-01' }] }));
    }
  }

  const clients = (await getJson(page, '/api/clientes/opcoes')).itens;
  const id = (nome) => clients.find((c) => c.nome === nome).id;
  const vig = { inicio: month, justificativa: 'QA da E4' };
  const setup = await getJson(page, '/api/abl/cadastros');
  for (const [nome, extra] of [
    ['CLI-28', { area: '2.000,00' }],
    ['CLI-29', { pctFixo: '10' }],
    ['CLI-30', { area: '500,00', marcadoPorPadrao: false }],
  ]) {
    if (!setup.areas.some((a) => a.nome === `${nome} · ABL2`)) {
      await approver.decide(
        await submitViaApi(page, 'POST', '/api/abl/cadastros/areas', { cliente: id(nome), grupo: group, ...extra, ...vig }),
      );
    }
  }

  await page.goto(`/abl/meses/${month}`);
  await page.locator('summary', { hasText: 'Novo lançamento' }).click();
  await page.getByLabel('Descrição do serviço').fill('Rateio QA ABL2');
  await page.getByLabel('Valor total (R$)').fill('10.000,00');
  await page.getByLabel('Grupo ABL do QA', { exact: true }).check();
  await expect(page.getByRole('group', { name: 'CLI-30' })).toBeVisible();
  // A página continua respondendo depois de marcar o grupo (o defeito do QA era o renderer travado).
  const alive = await Promise.race([page.evaluate(() => 'ok'), new Promise((resolve) => setTimeout(() => resolve('travou'), 3000))]);
  expect(alive).toBe('ok');
  await expect(page.getByRole('group', { name: 'CLI-28' }).getByLabel('Participa')).toBeChecked();
  await expect(page.getByRole('group', { name: 'CLI-29' }).getByText('10% fixo')).toBeVisible();
  await expect(page.getByRole('group', { name: 'CLI-30' }).getByLabel('Participa')).not.toBeChecked();
  // Marcar e desmarcar depressa: só a última resposta monta a lista.
  await page.getByLabel('Grupo ABL do QA', { exact: true }).uncheck();
  await page.getByLabel('Grupo ABL do QA', { exact: true }).check();
  await expect(page.getByRole('group', { name: 'CLI-30' })).toHaveCount(1);
  await page.getByRole('button', { name: 'Lançar' }).click();
  await expect(page.locator('.pf-flash')).toContainText(/Lançamento OPS-\d{4}-\d{4} gravado\./);

  const listed = await getJson(page, `/api/abl/meses/${month}/lancamentos`);
  const lanc = listed.lancamentos.findLast((l) => l.descricao === 'Rateio QA ABL2' && l.situacao === 'ativo');
  const byName = Object.fromEntries(lanc.participantes.map((p) => [p.clienteNome, [p.valorBase, p.valorFinal]]));
  // Fixo: 10% de 10.000 = 1.000; o resto (9.000) só para CLI-28 (CLI-30 desmarcado); ÷ 0,85 da tx adm.
  expect(byName).toEqual({ 'CLI-28': ['9.000,00', '10.588,24'], 'CLI-29': ['1.000,00', '1.176,47'] });
  await approver.close();
});
