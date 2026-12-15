// NSI-36 (SIGA v39.48, PROJETOS/GEP): API da base do módulo de projetos (docs/planos/nsi36-projetos-gep.md). Nenhuma regra
// aqui: tudo no núcleo (core/projetos); a rota confere a permissão antes de ler o corpo.
//   GET  /api/projetos?situacao=ATIVO|ARQUIVADO|TODOS&busca=   · POST /api/projetos { nome, descricao }
//   GET  /api/projetos/:id   · PUT /api/projetos/:id { nome, descricao, versao }
//   POST /api/projetos/:id/arquivar { justificativa, versao } · POST /api/projetos/:id/reativar { justificativa, versao }
//   GET  /api/projetos/:id/historico?pagina=
import { PROJETO_SITUACOES } from '../core/projetos/projetos-service.js';
import { createRouter, gridParams, readBody, sendJson } from './route-helpers.js';

const ID = '([A-Za-z0-9-]{1,64})';
const re = (pattern) => new RegExp(`^${pattern}$`);

const present = (p) => ({
  id: p.id,
  nome: p.nome,
  descricao: p.descricao ?? '',
  situacao: p.situacao,
  situacaoRotulo: PROJETO_SITUACOES[p.situacao],
  justificativa: p.motivoSituacao ?? '',
  versao: p.versao,
  criadoEm: p.criadoEm,
  atualizadoEm: p.atualizadoEm,
});

/** @param {{ projetos: object, history: object, authorizer: object, loginOf: (userId: string) => Promise<string|null> }} deps */
export function createProjetosRoutes({ projetos, history, authorizer, loginOf }) {
  const withAuthors = async (p) => ({
    ...present(p),
    criadoPor: (await loginOf(p.criadoPor)) ?? '—',
    atualizadoPor: (await loginOf(p.atualizadoPor)) ?? '—',
  });

  async function list(request, response, identity) {
    const params = gridParams(request);
    const result = await projetos.list(identity, { situacao: params.get('situacao') ?? 'ATIVO', busca: params.get('busca') ?? '' });
    sendJson(response, 200, { itens: result.itens.map(present), podeCriar: result.podeCriar });
  }

  async function create(request, response, identity) {
    const body = await readBody(request, response, ['nome', 'descricao']);
    const projeto = await projetos.create(identity, body, response.locals.correlationId);
    sendJson(response, 201, { id: projeto.id, versao: projeto.versao });
  }

  async function get(_request, response, identity, id) {
    const { projeto, podeEditar } = await projetos.get(identity, id);
    sendJson(response, 200, { ...(await withAuthors(projeto)), podeEditar });
  }

  async function update(request, response, identity, id) {
    const body = await readBody(request, response, ['nome', 'descricao', 'versao']);
    const result = await projetos.update(identity, id, body, response.locals.correlationId);
    sendJson(response, 200, result.unchanged ? { semMudanca: true } : { versao: result.projeto.versao });
  }

  const situation = (action) => async (request, response, identity, id) => {
    const body = await readBody(request, response, ['justificativa', 'versao']);
    const projeto = await projetos[action](identity, id, body, response.locals.correlationId);
    sendJson(response, 200, { versao: projeto.versao, situacao: projeto.situacao });
  };

  async function historyRoute(request, response, identity, id) {
    const raw = gridParams(request).get('pagina') ?? '1';
    sendJson(response, 200, await history.history(identity, id, /^[1-9]\d{0,4}$/.test(raw) ? Number(raw) : Number.NaN));
  }

  return createRouter(
    [
      ['GET', re('/api/projetos'), ['projetos', 'view'], list],
      ['POST', re('/api/projetos'), ['projetos', 'create'], create],
      ['GET', re(`/api/projetos/${ID}`), ['projetos', 'view'], get],
      ['PUT', re(`/api/projetos/${ID}`), ['projetos', 'edit'], update],
      ['POST', re(`/api/projetos/${ID}/arquivar`), ['projetos', 'edit'], situation('archive')],
      ['POST', re(`/api/projetos/${ID}/reativar`), ['projetos', 'edit'], situation('reactivate')],
      ['GET', re(`/api/projetos/${ID}/historico`), ['projetos', 'view'], historyRoute],
    ],
    { authorizer, notFoundMessage: 'Projeto não encontrado.' },
  );
}
