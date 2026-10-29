// API da E2 — Energia G3 (docs/planos/e2-energia-g3.md). Nenhuma regra aqui: tudo no núcleo; a rota confere a permissão
// antes de ler o corpo e traduz para o contrato em português. Cadastros do G3 viram pedido (202) e têm vigência (DA-49).
//   Cadastros   GET /api/g3/cadastros · POST /api/g3/cadastros/:tipo (linhas|categorias|relogios) · PUT /api/g3/cadastros/:tipo/:id
//               POST /api/g3/cadastros/:tipo/vigencias/:id/cancelamento
import { COST_ROLES, LINE_ROLES, LINE_UNITS, METER_TARGETS, METER_UNITS } from '../core/g3/setup-catalog.js';
import { METER_DISTRIBUTIONS } from '../core/g3/setup-service.js';
import { ValidationError } from '../core/shared/errors.js';
import { createRouter, readBody, sendJson } from './route-helpers.js';

const ID = '([A-Za-z0-9-]{1,64})';
const TYPE = '(linhas|categorias|relogios)';
const re = (pattern) => new RegExp(`^${pattern}$`);
const options = (labels, labelOf = (value) => value) =>
  Object.entries(labels).map(([valor, rotulo]) => ({ valor, rotulo: labelOf(rotulo) }));
const VIGENCIA = ['inicio', 'justificativa'];
const FIELDS = Object.freeze({
  linhas: ['nome', 'unidade', 'papel', 'ordem', 'ativo', ...VIGENCIA],
  categorias: ['nome', 'entraEmA', 'papel', 'ordem', 'ativo', ...VIGENCIA],
  relogios: ['nome', 'unidade', 'destino', 'cliente', 'distribuicao', 'ordem', 'ativo', ...VIGENCIA],
});

/** A versão de um item é o id da última vigência lida (DA-49). */
function readVigenciaVersion(body) {
  if (typeof body.versao !== 'string' || !/^[A-Za-z0-9-]{1,64}$/.test(body.versao)) {
    throw new ValidationError('invalid-version', 'Versão ausente ou inválida. Recarregue e tente novamente.', { field: 'versao' });
  }

  return body.versao;
}

/** @param {{ g3Setup: object, clients: { getClient(id: string): Promise<object|null> }, authorizer: object }} deps */
export function createG3Routes({ g3Setup, clients, authorizer }) {
  /** Os campos de uma vigência no contrato da API. */
  async function fieldsOf(type, row) {
    const base = { nome: row.nome, ordem: row.ordem, ativo: row.ativo };
    if (type === 'linhas') return { ...base, unidade: row.unidade, papel: row.papel };
    if (type === 'categorias') return { ...base, entraEmA: row.entraEmA, papel: row.papel };
    const client = row.clienteId ? await clients.getClient(row.clienteId) : null;
    return {
      ...base,
      unidade: row.unidade,
      destino: row.destino,
      cliente: row.clienteId,
      clienteNome: client?.shortName ?? null,
      distribuicao: row.distribuicao,
    };
  }

  /** Item: a vigência que vale no mês (ou a última), a versão para alterar e todas as vigências com a situação. */
  async function itemBody(type, item) {
    const vigencias = [];
    for (const v of item.vigencias) {
      vigencias.push({
        id: v.id,
        inicio: v.inicio,
        fim: v.fim ?? null,
        situacao: v.situacao === 'CANCELADA' ? 'cancelada' : 'vigente',
        justificativa: v.justificativa,
        motivoCancelamento: v.motivoCancelamento ?? null,
        podeCancelar: v.podeCancelar === true,
        ...(await fieldsOf(type, v)),
      });
    }

    return {
      id: item.id,
      inicio: item.inicio,
      fim: item.fim ?? null,
      versao: item.ultimaVigenciaId,
      ...(await fieldsOf(type, item)),
      vigencias,
    };
  }

  async function listSetup(_request, response, identity) {
    const { month, linhas, categorias, relogios, proximoInicio, canEdit } = await g3Setup.list(identity);
    const many = async (type, items) => {
      const out = [];
      for (const item of items) out.push(await itemBody(type, item));
      return out;
    };
    sendJson(response, 200, {
      mes: month,
      proximoInicio,
      podeEditar: canEdit,
      linhas: await many('linhas', linhas),
      categorias: await many('categorias', categorias),
      relogios: await many('relogios', relogios),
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
    const version = readVigenciaVersion(body);
    const input = Object.fromEntries(Object.entries(body).filter(([key]) => key !== 'versao'));
    await g3Setup.save(identity, type, input, { id, version }, response.locals.correlationId);
    sendJson(response, 200, { semMudanca: true });
  }

  async function cancel(request, response, identity, type, id) {
    const body = await readBody(request, response, ['justificativa']);
    await g3Setup.cancelVigencia(identity, type, { id, justificativa: body.justificativa }, response.locals.correlationId);
    sendJson(response, 200, { semMudanca: true });
  }

  return createRouter(
    [
      ['GET', re('/api/g3/cadastros'), ['g3-setup', 'view'], listSetup],
      ['POST', re(`/api/g3/cadastros/${TYPE}`), ['g3-setup', 'edit'], create],
      ['PUT', re(`/api/g3/cadastros/${TYPE}/${ID}`), ['g3-setup', 'edit'], update],
      ['POST', re(`/api/g3/cadastros/${TYPE}/vigencias/${ID}/cancelamento`), ['g3-setup', 'edit'], cancel],
    ],
    { authorizer, notFoundMessage: 'Registro não encontrado.' },
  );
}
