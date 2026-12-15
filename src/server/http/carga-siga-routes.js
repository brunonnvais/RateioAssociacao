// E9.4 (DA-82): API da carga inicial do SIGA. Sem regra aqui (núcleo em core/carga-siga).
// - POST /api/carga-siga/previa  { backup, inicio, mapa?, depara? }                    → o plano (nada é gravado)
// - POST /api/carga-siga         { backup, inicio, mapa?, depara?, justificativa, arquivo? } → UM pedido de aprovação (202)
//   depara (Teste do Pedro, 12/12/2026, item 2): { <id da sugestão>: true (juntar) | false (manter separado) }
// O navegador manda só as chaves dos rateios do backup (as fotos e o resto ficam no computador): até 4 MB.
import express from 'express';
import { ValidationError } from '../core/shared/errors.js';
import { createRouter, sendJson } from './route-helpers.js';

const parseLargeJson = express.json({ inflate: false, limit: '4mb', strict: true, type: 'application/json' });
const FIELDS = Object.freeze(['backup', 'inicio', 'mapa', 'depara', 'justificativa', 'arquivo']);

async function readLargeBody(request, response) {
  if (!request.is('application/json')) throw new ValidationError('unsupported-media', 'Envie os dados em JSON.');
  try {
    await new Promise((resolve, reject) => parseLargeJson(request, response, (error) => (error ? reject(error) : resolve())));
  } catch (error) {
    if (error?.type === 'entity.too.large') {
      throw new ValidationError('too-large', 'O backup passa de 4 MB mesmo sem as fotos: fale com o TI.', { field: 'backup' });
    }

    throw new ValidationError('invalid-body', 'Requisição inválida.');
  }

  const body = request.body;
  if (body === null || typeof body !== 'object' || Array.isArray(body)) throw new ValidationError('invalid-body', 'Requisição inválida.');
  for (const key of Object.keys(body)) {
    if (!FIELDS.includes(key)) throw new ValidationError('unknown-field', 'Campo inválido.', { field: key });
  }

  return body;
}

/** O plano como a tela mostra (os contatos só em número: o e-mail não volta para a tela). */
const planBody = (plan) => ({
  inicio: plan.inicio,
  clientes: plan.clientes.map((c) => ({
    nome: c.nome,
    existe: c.existe,
    variantes: c.variantes,
    grupos: c.grupos,
    fiscal: c.fiscal,
    codigos: c.codigos,
    aliases: c.aliases.length,
    contatos: c.contatos.length,
  })),
  grupos: plan.grupos,
  areas: plan.areas,
  valores: plan.valores,
  distribuicoes: plan.distribuicoes,
  cadastros: plan.cadastros,
  // O modelo vai só como "existe" (o texto fica no pedido; a prévia não precisa repetir).
  modelo: plan.modelo ? { nome: plan.modelo.nome } : null,
  sugestoes: plan.sugestoes,
  naoImportado: plan.naoImportado,
  erros: plan.erros,
});

/** @param {{ cargaSiga: object, authorizer: object }} deps */
export function createCargaSigaRoutes({ cargaSiga, authorizer }) {
  async function preview(request, response, identity) {
    const body = await readLargeBody(request, response);
    sendJson(response, 200, planBody(await cargaSiga.preview(identity, body)));
  }

  async function submit(request, response, identity) {
    const body = await readLargeBody(request, response);
    // Sem `approval`, o portão grava o pedido e responde 202 (tratado no despachante comum).
    await cargaSiga.submit(identity, body, response.locals.correlationId);
  }

  return createRouter(
    [
      ['POST', /^\/api\/carga-siga\/previa$/, ['clients', 'create'], preview],
      ['POST', /^\/api\/carga-siga$/, ['clients', 'create'], submit],
    ],
    { authorizer, notFoundMessage: 'Registro não encontrado.' },
  );
}
