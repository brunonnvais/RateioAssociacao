// API da E6 — saídas e conferência (docs/planos/e6-saidas-conferencia.md). Nenhuma regra aqui: tudo no núcleo; a rota confere
// a permissão e traduz para o contrato em português.
//   Conferência  GET /api/competencias/:mes/conferencia (o painel do mês: um cartão por rateio, com a luz e os sinais)
import { createRouter, sendJson } from './route-helpers.js';

const MONTH = '(\\d{4}-(?:0[1-9]|1[0-2]))';
const re = (pattern) => new RegExp(`^${pattern}$`);

/** @param {{ conference: object, authorizer: object }} deps */
export function createE6Routes({ conference, authorizer }) {
  async function panel(_request, response, identity, month) {
    sendJson(response, 200, await conference.get(identity, month));
  }

  return createRouter([['GET', re(`/api/competencias/${MONTH}/conferencia`), ['competences', 'view'], panel]], {
    authorizer,
    notFoundMessage: 'Registro não encontrado.',
  });
}
