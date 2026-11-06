// Aprovação nos testes E2E: a gravação vira pedido e OUTRA pessoa aprova (K06). Abre uma segunda sessão do
// navegador (contexto próprio, com o cookie dela) e decide pela API de dentro da página — o cookie __Host- é Secure e só
// o navegador o envia em http://127.0.0.1. Usuários FICTÍCIOS do setup global (senha aleatória da execução).
import { expect } from '@playwright/test';

/**
 * Sessão de outra pessoa (ex.: 'admin2.ficticio'), num contexto separado do navegador. O contexto criado à mão não herda o
 * baseURL do projeto: quem chama passa testInfo.project.use.baseURL.
 */
export async function openSession(browser, login, baseURL) {
  const context = await browser.newContext({ baseURL });
  const page = await context.newPage();
  await page.goto('/login');
  await page.getByLabel('Usuário').fill(login);
  await page.getByLabel('Senha').fill(process.env.PULSO_E2E_PASSWORD);
  await page.getByRole('button', { name: 'Acessar' }).click();
  await expect(page).toHaveURL(/\/$/);

  /** Decide (aprovar|reprovar) um pedido pela API; devolve o detalhe do pedido. */
  async function decide(requestId, decisao = 'aprovar', motivo) {
    const { status, body } = await page.evaluate(
      async ({ id, decision, reason }) => {
        const view = await (await fetch(`/api/aprovacoes/${id}`)).json();
        const response = await fetch(`/api/aprovacoes/${id}/decisao`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ decisao: decision, ...(reason === undefined ? {} : { motivo: reason }), versao: view.versao }),
        });
        return { status: response.status, body: await response.json() };
      },
      { id: requestId, decision: decisao, reason: motivo },
    );
    expect(status, JSON.stringify(body)).toBe(200);
    return body;
  }

  /** Pedidos pendentes que esta pessoa pode decidir (para achar o pedido gerado pela tela). */
  async function pendingIds() {
    return page.evaluate(async () => (await (await fetch('/api/aprovacoes/decidir?tamanho=25')).json()).itens.map((item) => item.id));
  }

  /** Aprova todos os pedidos que estão esperando esta pessoa. */
  async function approveAll() {
    for (const id of await pendingIds()) await decide(id);
  }

  return { page, decide, pendingIds, approveAll, close: () => context.close() };
}

/**
 * Grava pela API de DENTRO da página (como a tela) e devolve o número do pedido (a resposta tem de ser 202).
 * @param {import('@playwright/test').Page} page
 */
export async function submitViaApi(page, method, path, body) {
  const { status, json } = await page.evaluate(
    async ({ verb, url, payload }) => {
      const response = await fetch(url, { method: verb, headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload) });
      return { status: response.status, json: await response.json() };
    },
    { verb: method, url: path, payload: body },
  );
  expect(status, JSON.stringify(json)).toBe(202);
  return json.aprovacao;
}
