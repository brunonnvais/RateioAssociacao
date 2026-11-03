// API da E6 — saídas e conferência (docs/planos/e6-saidas-conferencia.md). Nenhuma regra aqui: tudo no núcleo; a rota confere
// a permissão e traduz para o contrato em português.
//   Conferência     GET  /api/competencias/:mes/conferencia (o painel do mês: um cartão por rateio, com a luz e os sinais)
//   Demonstrativos  GET  /api/demonstrativos/:mes (os documentos emitidos do mês)
//                   GET  /api/demonstrativos/:mes/:rateio/previa/:id (PDF de prévia, sem número; id = cliente ou lançamento)
//                   POST /api/demonstrativos/:mes/:rateio/emissao (pedido na fila)
//                   GET  /api/demonstrativos/:mes/:rateio/excel (o Excel interno do rateio, gerado na hora)
//                   GET  /api/demonstrativos/arquivos/:id (o arquivo emitido, exatamente como guardado)
//                   POST /api/demonstrativos/arquivos/:id/reemissao (pedido na fila, com motivo)
import { createRouter, readBody, sendJson } from './route-helpers.js';

const ID = '([A-Za-z0-9-]{1,64})';
const KEY = '([A-Za-z0-9_-]{1,130})'; // o cliente; no ABL, lançamento_cliente
const MONTH = '(\\d{4}-(?:0[1-9]|1[0-2]))';
const RATEIO = '(G3|G1G2|ABL|GERADOR|LIXO)';
const re = (pattern) => new RegExp(`^${pattern}$`);
const CONTENT_TYPES = Object.freeze({
  pdf: 'application/pdf',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
});

/** Arquivo para baixar (o nome vem do núcleo, só com letras, números, hífen e sublinhado). */
function sendFile(response, { nomeArquivo, formato = 'pdf', conteudo, sha256 = null }) {
  response.status(200);
  response.set({
    'Content-Type': CONTENT_TYPES[formato] ?? 'application/octet-stream',
    'Content-Disposition': `attachment; filename="${nomeArquivo.replace(/[^A-Za-z0-9._-]/g, '_')}"`,
    'Cache-Control': 'no-store',
    ...(sha256 ? { 'X-Content-SHA256': sha256 } : {}),
  });
  response.end(conteudo);
}

/** @param {{ conference: object, emissions: object, authorizer: object }} deps */
export function createE6Routes({ conference, emissions, authorizer }) {
  async function panel(_request, response, identity, month) {
    sendJson(response, 200, await conference.get(identity, month));
  }

  async function list(_request, response, identity, month) {
    const data = await emissions.list(identity, month);
    sendJson(response, 200, {
      podeEmitir: data.podeEmitir,
      rateios: data.rateios,
      documentos: data.documentos.map((d) => ({
        id: d.id,
        numero: d.numero,
        versao: d.versao,
        rateio: d.rateio,
        tipo: d.tipo,
        cliente: d.cliente,
        arquivo: d.nomeArquivo,
        formato: d.formato,
        sha256: d.sha256,
        situacao: d.situacao,
        motivo: d.motivo,
        emitidoEm: d.emitidoEm,
        aprovadoPor: d.aprovadoPor,
        desatualizado: d.desatualizado,
      })),
    });
  }

  async function preview(_request, response, identity, month, rateio, id) {
    sendFile(response, await emissions.preview(identity, month, rateio, id));
  }

  async function spreadsheet(_request, response, identity, month, rateio) {
    sendFile(response, await emissions.spreadsheet(identity, month, rateio));
  }

  async function emit(_request, response, identity, month, rateio) {
    await emissions.requestEmission(identity, month, rateio, response.locals.correlationId);
    sendJson(response, 200, {});
  }

  async function download(_request, response, identity, id) {
    sendFile(response, await emissions.download(identity, id));
  }

  async function reissue(request, response, identity, id) {
    const body = await readBody(request, response, ['motivo']);
    await emissions.requestReissue(identity, id, body.motivo, response.locals.correlationId);
    sendJson(response, 200, {});
  }

  return createRouter(
    [
      ['GET', re(`/api/competencias/${MONTH}/conferencia`), ['competences', 'view'], panel],
      ['GET', re(`/api/demonstrativos/${MONTH}`), ['demonstrativos', 'view'], list],
      ['GET', re(`/api/demonstrativos/${MONTH}/${RATEIO}/previa/${KEY}`), ['demonstrativos', 'view'], preview],
      ['GET', re(`/api/demonstrativos/${MONTH}/${RATEIO}/excel`), ['demonstrativos', 'view'], spreadsheet],
      ['POST', re(`/api/demonstrativos/${MONTH}/${RATEIO}/emissao`), ['demonstrativos', 'edit'], emit],
      ['GET', re(`/api/demonstrativos/arquivos/${ID}`), ['demonstrativos', 'view'], download],
      ['POST', re(`/api/demonstrativos/arquivos/${ID}/reemissao`), ['demonstrativos', 'edit'], reissue],
    ],
    { authorizer, notFoundMessage: 'Registro não encontrado.' },
  );
}
