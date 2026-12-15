// Teste do Pedro de 12/12 (NSI-231, item 2): unir um cliente duplicado no que fica (core/registry/client-merge.js).
// - POST /api/clientes/unir/previa { manter, juntar } → o plano (nada é gravado)
// - POST /api/clientes/unir        { manter, juntar } → UM pedido de aprovação (202); já unido → 200 { semMudanca: true }
import { createRouter, readBody, sendJson } from './route-helpers.js';

const FIELDS = ['manter', 'juntar'];

/** @param {{ clientMerge: object, authorizer: object }} deps */
export function createClientMergeRoutes({ clientMerge, authorizer }) {
  async function preview(request, response, identity) {
    const body = await readBody(request, response, FIELDS);
    sendJson(response, 200, await clientMerge.preview(identity, body));
  }

  async function submit(request, response, identity) {
    const body = await readBody(request, response, FIELDS);
    // Sem `approval`, o portão grava o pedido e responde 202 (tratado no despachante comum).
    const result = await clientMerge.request(identity, body, response.locals.correlationId);
    sendJson(response, 200, result?.unchanged ? { semMudanca: true } : result);
  }

  return createRouter(
    [
      ['POST', /^\/api\/clientes\/unir\/previa$/, ['clients', 'edit'], preview],
      ['POST', /^\/api\/clientes\/unir$/, ['clients', 'edit'], submit],
    ],
    { authorizer, notFoundMessage: 'Registro não encontrado.' },
  );
}
