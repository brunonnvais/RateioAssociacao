// E9 (16/11/2026, decisão do Bruno): a sessão encerrada é tratada uma vez só, com uma ação: ir para o login, sem recarregar.
// Simula dois 401 seguidos (a chamada da tela e a releitura do menu, em paralelo) e confere UMA navegação para /login e
// nenhuma recarga. Origem: b5-usuarios, teste 4, em 16/11 (um 401 recarregava, o outro redesenhava, e as duas corriam).
// Usuário FICTÍCIO do global-setup; servidor real (PULSO_ENV=test), banco de TESTE.
import { test, expect } from '@playwright/test';

async function signIn(page, { open = true } = {}) {
  if (open) await page.goto('/login');
  await page.getByLabel('Usuário (e-mail corporativo)').fill('admin.ficticio');
  await page.getByLabel('Senha', { exact: true }).fill(process.env.PULSO_E2E_PASSWORD);
  await page.getByRole('button', { name: 'Acessar' }).click();
}

test('E9-SESSAO-001: dois 401 seguidos → uma navegação só para o login, sem recarregar a página', async ({ page }) => {
  // Conta, na própria página, as entradas no histórico que levam ao login (o app navega por pushState/replaceState).
  await page.addInitScript(() => {
    window.__pulsoLoginNavs = 0;
    for (const method of ['pushState', 'replaceState']) {
      const original = window.history[method].bind(window.history);
      window.history[method] = (state, title, url) => {
        if (url && new URL(url, window.location.href).pathname === '/login') window.__pulsoLoginNavs += 1;
        return original(state, title, url);
      };
    }
  });
  // Chamadas à API em curso, até a resposta (o "networkidle" do Playwright não chegava: uma chamada de antes do login
  // ficava sem o evento de fim).
  const inFlight = new Set();
  const isApi = (request) => new URL(request.url()).pathname.startsWith('/api/');
  page.on('request', (request) => isApi(request) && inFlight.add(request));
  page.on('response', (response) => inFlight.delete(response.request()));
  page.on('requestfinished', (request) => inFlight.delete(request));
  page.on('requestfailed', (request) => inFlight.delete(request));
  await signIn(page);
  await expect(page).toHaveURL(/\/$/);
  // A tela inicial termina as chamadas dela antes de a sessão "acabar". Sem isso, a releitura de /api/usuarios/me da
  // navegação anterior podia estar em curso no clique; o app faz uma releitura por vez (QA da E6, item 5), então reusava
  // essa (que voltava 200) e só a chamada da tela caía no 401 (intermitente; trace de 15/12/2026).
  await expect.poll(() => [...inFlight].map((r) => r.url()).join(' '), { message: 'a tela inicial terminou as chamadas à API' }).toBe('');

  // Marca no documento atual: some se a página recarregar.
  await page.evaluate(() => {
    window.__pulsoDocumento = 'o mesmo';
    window.__pulsoLoginNavs = 0;
  });
  let loads = 0;
  page.on('load', () => {
    loads += 1;
  });

  // A sessão "acaba": toda chamada à API, fora a porta de entrada, responde 401 — e as duas que a navegação dispara (a
  // da tela e a releitura do menu) só respondem juntas, para os dois 401 chegarem seguidos.
  const unauthorized = [];
  let release;
  const bothArrived = new Promise((resolve) => {
    release = resolve;
  });
  await page.route(/\/api\/(?!login|senha|ambiente)/, async (route) => {
    unauthorized.push(new URL(route.request().url()).pathname);
    if (unauthorized.length >= 2) release();
    await Promise.race([bothArrived, new Promise((resolve) => setTimeout(resolve, 2000))]);
    await route.fulfill({ status: 401, contentType: 'application/json', body: '{"erro":"Sessão encerrada."}' });
  });

  await page.getByRole('navigation').getByRole('link', { name: 'Aprovações' }).click();
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByRole('button', { name: 'Acessar' })).toBeVisible();
  await expect.poll(() => unauthorized.length, { message: 'as duas chamadas receberam 401' }).toBeGreaterThanOrEqual(2);

  // Dá tempo a um eventual segundo tratamento (era aqui que o reload chegava).
  await page.waitForTimeout(500);
  expect(await page.evaluate(() => window.__pulsoLoginNavs), 'uma navegação só para o login').toBe(1);
  expect(await page.evaluate(() => window.__pulsoDocumento), 'sem recarregar a página').toBe('o mesmo');
  expect(loads, 'nenhum carregamento novo do documento').toBe(0);

  // A tela de login continua usável (sem navegação pendente) e, entrando de novo, volta para onde a pessoa estava.
  await page.unroute(/\/api\/(?!login|senha|ambiente)/);
  await signIn(page, { open: false });
  await expect(page).toHaveURL(/\/aprovacoes$/);
  expect(loads, 'entrar de novo também não recarrega').toBe(0);
});
