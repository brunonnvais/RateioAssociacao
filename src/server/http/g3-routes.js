// API da E2 — Energia G3 (docs/planos/e2-energia-g3.md). Nenhuma regra aqui: tudo no núcleo; a rota confere a permissão
// antes de ler o corpo e traduz para o contrato em português. Cadastros do G3 viram pedido (202).
//   Cadastros   GET /api/g3/cadastros · POST /api/g3/cadastros/:tipo (linhas|categorias|relogios) · PUT /api/g3/cadastros/:tipo/:id
import { COST_ROLES, LINE_ROLES, LINE_UNITS, METER_TARGETS, METER_UNITS } from '../core/g3/setup-catalog.js';
import { METER_DISTRIBUTIONS } from '../core/g3/setup-service.js';
import { createRouter, readBody, readVersion, sendJson } from './route-helpers.js';

const ID = '([A-Za-z0-9-]{1,64})';
const TYPE = '(linhas|categorias|relogios)';
const re = (pattern) => new RegExp(`^${pattern}$`);
const options = (labels, labelOf = (value) => value) =>
  Object.entries(labels).map(([valor, rotulo]) => ({ valor, rotulo: labelOf(rotulo) }));
const FIELDS = Object.freeze({
  linhas: ['nome', 'unidade', 'papel', 'ordem', 'ativo'],
  categorias: ['nome', 'entraEmA', 'papel', 'ordem', 'ativo'],
  relogios: ['nome', 'unidade', 'destino', 'cliente', 'distribuicao', 'ordem', 'ativo'],
});

/** @param {{ g3Setup: object, clients: { getClient(id: string): Promise<object|null> }, authorizer: object }} deps */
export function createG3Routes({ g3Setup, clients, authorizer }) {
  const common = (item) => ({ id: item.id, nome: item.nome, ordem: item.ordem, ativo: item.ativo, versao: item.version });

  async function listSetup(_request, response, identity) {
    const { linhas, categorias, relogios, canEdit } = await g3Setup.list(identity);
    const meters = [];
    for (const item of relogios) {
      const client = item.clienteId ? await clients.getClient(item.clienteId) : null;
      meters.push({
        ...common(item),
        unidade: item.unidade,
        destino: item.destino,
        cliente: item.clienteId,
        clienteNome: client?.shortName ?? null,
        distribuicao: item.distribuicao,
      });
    }

    sendJson(response, 200, {
      podeEditar: canEdit,
      linhas: linhas.map((item) => ({ ...common(item), unidade: item.unidade, papel: item.papel })),
      categorias: categorias.map((item) => ({ ...common(item), entraEmA: item.entraEmA, papel: item.papel })),
      relogios: meters,
      opcoes: {
        unidadesLinha: options(LINE_UNITS),
        papeisLinha: options(LINE_ROLES),
        papeisCategoria: Object.entries(COST_ROLES).map(([valor, role]) => ({ valor, rotulo: role.label, entraEmA: role.inA })),
        unidadesRelogio: options(METER_UNITS),
        destinosRelogio: options(METER_TARGETS),
        distribuicoes: METER_DISTRIBUTIONS,
      },
    });
  }

  async function create(request, response, identity, type) {
    const body = await readBody(request, response, FIELDS[type]);
    await g3Setup.save(identity, type, body, {}, response.locals.correlationId);
    sendJson(response, 200, { semMudanca: true });
  }

  async function update(request, response, identity, type, id) {
    const body = await readBody(request, response, [...FIELDS[type], 'versao']);
    const version = readVersion(body);
    const input = Object.fromEntries(Object.entries(body).filter(([key]) => key !== 'versao'));
    await g3Setup.save(identity, type, input, { id, version }, response.locals.correlationId);
    sendJson(response, 200, { semMudanca: true });
  }

  return createRouter(
    [
      ['GET', re('/api/g3/cadastros'), ['g3-setup', 'view'], listSetup],
      ['POST', re(`/api/g3/cadastros/${TYPE}`), ['g3-setup', 'edit'], create],
      ['PUT', re(`/api/g3/cadastros/${TYPE}/${ID}`), ['g3-setup', 'edit'], update],
    ],
    { authorizer, notFoundMessage: 'Registro não encontrado.' },
  );
}
