// NSI-36 (PROJETOS/GEP): API do módulo de projetos (docs/planos/nsi36-projetos-gep.md). Nenhuma regra aqui: tudo no núcleo
// (core/projetos); a rota confere a permissão antes de ler o corpo e traduz para o contrato em português.
//   GET  /api/projetos?situacao=&busca=&status=&responsavel=&area=&prioridade=   carteira (painel, quadro, lista, cronograma)
//   POST /api/projetos { nome, ...campos }                                       novo (código GEP-NNN)
//   GET  /api/projetos/pauta · /api/projetos/pauta.eml                           pauta semanal (tela/texto e .eml)
//   GET  /api/projetos/resumo.pdf?mes=AAAA-MM · /api/projetos/planilha.xlsx      resumo mensal e planilha no layout GEP
//   POST /api/projetos/importacao/previa · /api/projetos/importacao { arquivo (base64), nome }
//   GET  /api/projetos/:id · PUT /api/projetos/:id { ...campos, versao }         ficha
//   PUT  /api/projetos/:id/status { statusManual, motivo, versao }
//   PUT  /api/projetos/:id/etapas/:ordem { responsavel, inicio, fim, pct, observacao, versao }
//   POST /api/projetos/:id/diario { tipo, data, texto, versao }
//   POST /api/projetos/:id/diario/:registro/resolver { versao } · .../anular { justificativa, versao }
//   GET  /api/projetos/:id/texto (para WhatsApp) · GET /api/projetos/:id/historico?pagina=
//   POST /api/projetos/:id/arquivar · /api/projetos/:id/reativar { justificativa, versao }
import express from 'express';
import { ValidationError } from '../core/shared/errors.js';
import { GEP_DIARIO_TIPOS, GEP_ETAPAS, GEP_PCT_OPCOES, GEP_PRIORIDADES, GEP_STATUS, GEP_STATUS_MANUAIS } from '../core/projetos/gep.js';
import { PROJETO_SITUACOES } from '../core/projetos/projetos-service.js';
import { createRouter, gridParams, readBody, sendJson } from './route-helpers.js';

const ID = '([A-Za-z0-9-]{1,64})';
const re = (pattern) => new RegExp(`^${pattern}$`);
const CAMPOS = Object.freeze([
  'nome',
  'descricao',
  'area',
  'responsavel',
  'patrocinador',
  'prioridade',
  'inicioPrevisto',
  'terminoPrevisto',
  'terminoReal',
  'orcamentoPrevisto',
  'orcamentoReal',
  'proximaEntrega',
]);
const CONTENT_TYPES = Object.freeze({
  pdf: 'application/pdf',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  eml: 'message/rfc822',
});
const parseLargeJson = express.json({ inflate: false, limit: '4mb', strict: true, type: 'application/json' });

/** Catálogo para a tela (rótulos e opções; nada de regra). */
export const CATALOGO_GEP = Object.freeze({
  etapas: GEP_ETAPAS.map((e) => ({ nome: e.nome, curto: e.curto })),
  status: Object.entries(GEP_STATUS).map(([valor, rotulo]) => ({ valor, rotulo })),
  statusManuais: GEP_STATUS_MANUAIS.map((valor) => ({ valor, rotulo: GEP_STATUS[valor] })),
  prioridades: Object.entries(GEP_PRIORIDADES).map(([valor, rotulo]) => ({ valor, rotulo })),
  diarioTipos: Object.entries(GEP_DIARIO_TIPOS).map(([valor, rotulo]) => ({ valor, rotulo })),
  pctOpcoes: [...GEP_PCT_OPCOES],
});

const presentProjeto = (p) => ({
  id: p.id,
  codigo: p.codigo ?? '',
  nome: p.nome,
  descricao: p.descricao ?? '',
  area: p.area ?? '',
  responsavel: p.responsavel ?? '',
  patrocinador: p.patrocinador ?? '',
  prioridade: p.prioridade,
  prioridadeRotulo: GEP_PRIORIDADES[p.prioridade],
  inicioPrevisto: p.inicioPrevisto ?? '',
  terminoPrevisto: p.terminoPrevisto ?? '',
  terminoReal: p.terminoReal ?? '',
  orcamentoPrevistoCentavos: p.orcamentoPrevistoCentavos,
  orcamentoRealCentavos: p.orcamentoRealCentavos,
  proximaEntrega: p.proximaEntrega ?? '',
  statusManual: p.statusManual ?? '',
  statusMotivo: p.statusMotivo ?? '',
  situacao: p.situacao,
  situacaoRotulo: PROJETO_SITUACOES[p.situacao],
  justificativa: p.motivoSituacao ?? '',
  versao: p.versao,
  criadoEm: p.criadoEm,
  atualizadoEm: p.atualizadoEm,
});

const presentEtapa = (e) => ({
  responsavel: e.responsavel ?? '',
  inicio: e.inicio ?? '',
  fim: e.fim ?? '',
  pct: e.pct,
  observacao: e.observacao ?? '',
  concluidaEm: e.concluidaEm ?? '',
});

const presentItem = (x) => ({
  ...presentProjeto(x.projeto),
  ...x.info,
  ultimaAtualizacao: x.ultimaAtualizacao,
  etapas: x.etapas.map(presentEtapa),
  riscosAbertos: x.diario.filter((d) => ['RISCO', 'PENDENCIA'].includes(d.tipo) && !d.resolvidoEm && !d.anuladoEm).length,
});

/** Arquivo para baixar (o nome vem do núcleo; só letras, números, ponto, hífen e sublinhado no cabeçalho). */
function sendFile(response, { nomeArquivo, conteudo }, formato) {
  response.status(200);
  response.set({
    'Content-Type': CONTENT_TYPES[formato],
    'Content-Disposition': `attachment; filename="${nomeArquivo.replace(/[^A-Za-z0-9._-]/g, '_')}"`,
    'Cache-Control': 'no-store',
  });
  response.end(conteudo);
}

async function readLargeBody(request, response, allowed) {
  if (!request.is('application/json')) throw new ValidationError('unsupported-media', 'Envie os dados em JSON.');
  try {
    await new Promise((resolve, reject) => parseLargeJson(request, response, (error) => (error ? reject(error) : resolve())));
  } catch (error) {
    if (error?.type === 'entity.too.large') throw new ValidationError('too-large', 'A planilha passa de 3 MB.', { field: 'arquivo' });
    throw new ValidationError('invalid-body', 'Requisição inválida.');
  }

  const body = request.body;
  if (body === null || typeof body !== 'object' || Array.isArray(body)) throw new ValidationError('invalid-body', 'Requisição inválida.');
  for (const key of Object.keys(body)) {
    if (!allowed.includes(key)) throw new ValidationError('unknown-field', 'Campo inválido.', { field: key });
  }

  return body;
}

/**
 * @param {{ projetos: object, arquivos: object, history: object, authorizer: object, loginOf: (userId: string) => Promise<string|null> }} deps
 */
export function createProjetosRoutes({ projetos, arquivos, history, authorizer, loginOf }) {
  async function list(request, response, identity) {
    const q = gridParams(request);
    const filtro = (nome, padrao = '') => q.get(nome) ?? padrao;
    const result = await projetos.list(identity, {
      situacao: filtro('situacao', 'ATIVO'),
      busca: filtro('busca'),
      status: filtro('status'),
      responsavel: filtro('responsavel'),
      area: filtro('area'),
      prioridade: filtro('prioridade'),
    });
    sendJson(response, 200, {
      hoje: result.hoje,
      itens: result.itens.map(presentItem),
      resumo: result.resumo,
      opcoes: result.opcoes,
      problemaPesos: result.problemaPesos,
      podeCriar: result.podeCriar,
      catalogo: CATALOGO_GEP,
    });
  }

  async function create(request, response, identity) {
    const body = await readBody(request, response, CAMPOS);
    const projeto = await projetos.create(identity, body, response.locals.correlationId);
    sendJson(response, 201, { id: projeto.id, codigo: projeto.codigo, versao: projeto.versao });
  }

  async function get(_request, response, identity, id) {
    const ficha = await projetos.get(identity, id);
    sendJson(response, 200, {
      ...presentItem(ficha),
      criadoPor: (await loginOf(ficha.projeto.criadoPor)) ?? '—',
      atualizadoPor: (await loginOf(ficha.projeto.atualizadoPor)) ?? '—',
      hoje: ficha.hoje,
      statusEtapas: ficha.statusEtapas.map((st) => ({ valor: st, rotulo: GEP_STATUS[st] })),
      pesos: ficha.pesos,
      problemaPesos: ficha.problemaPesos,
      diario: ficha.diario.map((d) => ({
        id: d.id,
        data: d.data,
        tipo: d.tipo,
        tipoRotulo: GEP_DIARIO_TIPOS[d.tipo],
        texto: d.texto,
        resolvidoEm: d.resolvidoEm ?? '',
        anulado: Boolean(d.anuladoEm),
        motivoAnulacao: d.motivoAnulacao ?? '',
      })),
      podeEditar: ficha.podeEditar,
      catalogo: CATALOGO_GEP,
    });
  }

  const versionOnly = (result) => (result.unchanged ? { semMudanca: true } : { versao: result.projeto.versao });

  async function update(request, response, identity, id) {
    const body = await readBody(request, response, [...CAMPOS, 'versao']);
    sendJson(response, 200, versionOnly(await projetos.update(identity, id, body, response.locals.correlationId)));
  }

  async function setStatus(request, response, identity, id) {
    const body = await readBody(request, response, ['statusManual', 'motivo', 'versao']);
    sendJson(response, 200, versionOnly(await projetos.setStatus(identity, id, body, response.locals.correlationId)));
  }

  async function setEtapa(request, response, identity, id, ordem) {
    const body = await readBody(request, response, ['responsavel', 'inicio', 'fim', 'pct', 'observacao', 'versao']);
    sendJson(response, 200, versionOnly(await projetos.setEtapa(identity, id, Number(ordem), body, response.locals.correlationId)));
  }

  async function addDiario(request, response, identity, id) {
    const body = await readBody(request, response, ['tipo', 'data', 'texto', 'versao']);
    const result = await projetos.addDiario(identity, id, body, response.locals.correlationId);
    sendJson(response, 201, { versao: result.projeto.versao, id: result.registro.id });
  }

  const diario = (action, fields) => async (request, response, identity, id, registro) => {
    const body = await readBody(request, response, fields);
    const result = await projetos[action](identity, id, registro, body, response.locals.correlationId);
    sendJson(response, 200, { versao: result.projeto.versao });
  };

  const situation = (action) => async (request, response, identity, id) => {
    const body = await readBody(request, response, ['justificativa', 'versao']);
    const projeto = await projetos[action](identity, id, body, response.locals.correlationId);
    sendJson(response, 200, { versao: projeto.versao, situacao: projeto.situacao });
  };

  async function historyRoute(request, response, identity, id) {
    const raw = gridParams(request).get('pagina') ?? '1';
    sendJson(response, 200, await history.history(identity, id, /^[1-9]\d{0,4}$/.test(raw) ? Number(raw) : Number.NaN));
  }

  const importacao = (action) => async (request, response, identity) => {
    const body = await readLargeBody(request, response, ['arquivo', 'nome']);
    sendJson(response, 200, await arquivos[action](identity, body, response.locals.correlationId));
  };

  return createRouter(
    [
      ['GET', re('/api/projetos'), ['projetos', 'view'], list],
      ['POST', re('/api/projetos'), ['projetos', 'create'], create],
      ['GET', re('/api/projetos/pauta'), ['projetos', 'view'], async (_q, r, i) => sendJson(r, 200, await arquivos.pauta(i))],
      ['GET', re('/api/projetos/pauta\\.eml'), ['projetos', 'view'], async (_q, r, i) => sendFile(r, await arquivos.pautaEml(i), 'eml')],
      [
        'GET',
        re('/api/projetos/resumo\\.pdf'),
        ['projetos', 'view'],
        async (q, r, i) => sendFile(r, await arquivos.resumoPdf(i, gridParams(q).get('mes') ?? ''), 'pdf'),
      ],
      [
        'GET',
        re('/api/projetos/planilha\\.xlsx'),
        ['projetos', 'view'],
        async (_q, r, i) => sendFile(r, await arquivos.planilha(i), 'xlsx'),
      ],
      ['POST', re('/api/projetos/importacao/previa'), ['projetos', 'create'], importacao('previaImportacao')],
      ['POST', re('/api/projetos/importacao'), ['projetos', 'create'], importacao('importar')],
      ['GET', re(`/api/projetos/${ID}`), ['projetos', 'view'], get],
      ['PUT', re(`/api/projetos/${ID}`), ['projetos', 'edit'], update],
      ['PUT', re(`/api/projetos/${ID}/status`), ['projetos', 'edit'], setStatus],
      ['PUT', re(`/api/projetos/${ID}/etapas/([0-9])`), ['projetos', 'edit'], setEtapa],
      ['POST', re(`/api/projetos/${ID}/diario`), ['projetos', 'edit'], addDiario],
      ['POST', re(`/api/projetos/${ID}/diario/${ID}/resolver`), ['projetos', 'edit'], diario('resolverDiario', ['versao'])],
      ['POST', re(`/api/projetos/${ID}/diario/${ID}/anular`), ['projetos', 'edit'], diario('anularDiario', ['justificativa', 'versao'])],
      [
        'GET',
        re(`/api/projetos/${ID}/texto`),
        ['projetos', 'view'],
        async (_q, r, i, id) => sendJson(r, 200, await arquivos.textoProjeto(i, id)),
      ],
      ['POST', re(`/api/projetos/${ID}/arquivar`), ['projetos', 'edit'], situation('archive')],
      ['POST', re(`/api/projetos/${ID}/reativar`), ['projetos', 'edit'], situation('reactivate')],
      ['GET', re(`/api/projetos/${ID}/historico`), ['projetos', 'view'], historyRoute],
    ],
    { authorizer, notFoundMessage: 'Projeto não encontrado.' },
  );
}
