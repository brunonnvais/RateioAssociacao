// API da E2 — Energia G3 (docs/planos/e2-energia-g3.md). Nenhuma regra aqui: tudo no núcleo; a rota confere a permissão
// antes de ler o corpo e traduz para o contrato em português. Cadastros do G3 viram pedido (202) e têm vigência (DA-49).
//   Cadastros   GET /api/g3/cadastros · POST /api/g3/cadastros/:tipo (linhas|categorias|relogios) · PUT /api/g3/cadastros/:tipo/:id
//               POST /api/g3/cadastros/:tipo/vigencias/:id/cancelamento
//   Mês         GET /api/g3/meses/:mes/entradas · PUT /api/g3/meses/:mes/entradas/:secao (sem fila; G3 aberto ou em conferência)
import { COST_ROLES, LINE_ROLES, LINE_UNITS, METER_TARGETS, METER_UNITS } from '../core/g3/setup-catalog.js';
import { METER_DISTRIBUTIONS } from '../core/g3/setup-service.js';
import { DEFINITION_BY_KEY } from '../core/parameters/definitions.js';
import { formatarNumeroPtBr } from '../../shared/numero-ptbr.js';
import { ValidationError } from '../core/shared/errors.js';
import { createRouter, readBody, sendJson } from './route-helpers.js';

const ID = '([A-Za-z0-9-]{1,64})';
const TYPE = '(linhas|categorias|relogios)';
const MONTH = '(\\d{4}-(?:0[1-9]|1[0-2]))';
const SECTION = '(espelho|custos|relogios|consumos|camaras|mes)';
const MONTH_FIELDS = ['baseAj9', 'cmFonte', 'vucKwh', 'manutencaoDesignada'];
/** Número canônico → texto pt-BR que a tela mostra no campo (vazio quando não lançado). */
const ptbr = (value) => (value === null || value === undefined ? '' : formatarNumeroPtBr(value));
/** Valor em R$ para o campo: sempre 2 casas ("1.234,00"), aceito de volta pelo leitor (QA da E2, defeito 1). */
const reais = (value) => (value === null || value === undefined ? '' : formatarNumeroPtBr(value, { casas: 2 }));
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

/**
 * @param {{ g3Setup: object, g3Entries: object, clients: { getClient(id: string): Promise<object|null> }, authorizer: object }} deps
 */
export function createG3Routes({ g3Setup, g3Entries, clients, authorizer }) {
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

  // ---------------------------------------------------------------- entradas do mês
  /** O cadastro do mês com os valores lançados (campos vazios onde não há valor) e as linhas por cliente. */
  async function getEntries(_request, response, identity, month) {
    const data = await g3Entries.get(identity, month);
    const byId = (rows, key) => new Map(rows.map((row) => [row[key], row]));
    const mirror = byId(data.espelho, 'linhaId');
    const costs = byId(data.custos, 'categoriaId');
    const readings = byId(data.relogios, 'relogioId');
    const named = async (rows, map) => {
      const out = [];
      for (const row of rows) {
        out.push({
          cliente: row.clienteId,
          clienteNome: (await clients.getClient(row.clienteId))?.shortName ?? '(cliente removido)',
          ...map(row),
        });
      }

      return out;
    };
    sendJson(response, 200, {
      mes: data.month,
      versao: data.version,
      podeEditar: data.canEdit,
      espelho: data.setup.linhas.map((line) => ({
        linha: line.id,
        nome: line.nome,
        unidade: line.unidade,
        papel: line.papel,
        quantidade: ptbr(mirror.get(line.id)?.quantidade),
        valor: reais(mirror.get(line.id)?.valor),
      })),
      custos: data.setup.categorias.map((category) => ({
        categoria: category.id,
        nome: category.nome,
        entraEmA: category.entraEmA,
        papel: category.papel,
        valor: reais(costs.get(category.id)?.valor),
      })),
      relogios: data.setup.relogios.map((meter) => ({
        relogio: meter.id,
        nome: meter.nome,
        unidade: meter.unidade,
        unidadeRotulo: METER_UNITS[meter.unidade],
        valor: ptbr(readings.get(meter.id)?.valor),
      })),
      consumos: await named(data.consumos, (row) => ({
        apoioKwh: ptbr(row.apoioKwh),
        cmKwh: ptbr(row.cmKwh),
        cmPct: ptbr(row.cmPct),
        semanas: row.semanas.map(ptbr),
      })),
      camaras: await named(data.camaras, (row) => ({ codigo: row.codigo, kwh: ptbr(row.kwh), semanas: row.semanas.map(ptbr) })),
      campos: {
        baseAj9: ptbr(data.mes.baseAj9),
        cmFonte: data.mes.cmFonte ?? '',
        vucKwh: ptbr(data.mes.vucKwh),
        manutencaoDesignada: reais(data.mes.manutencaoDesignada),
      },
      opcoes: { fontesCm: options(DEFINITION_BY_KEY.get('g3.cm_fonte_padrao').opcoes) },
    });
  }

  async function saveEntries(request, response, identity, month, section) {
    const body = await readBody(request, response, section === 'mes' ? [...MONTH_FIELDS, 'versao'] : ['itens', 'versao']);
    const input = section === 'mes' ? Object.fromEntries(MONTH_FIELDS.map((key) => [key, body[key]])) : body.itens;
    const result = await g3Entries.save(identity, month, section, input, body.versao, response.locals.correlationId);
    sendJson(response, 200, result.unchanged ? { semMudanca: true } : { versao: result.version });
  }

  return createRouter(
    [
      ['GET', re('/api/g3/cadastros'), ['g3-setup', 'view'], listSetup],
      ['POST', re(`/api/g3/cadastros/${TYPE}`), ['g3-setup', 'edit'], create],
      ['PUT', re(`/api/g3/cadastros/${TYPE}/${ID}`), ['g3-setup', 'edit'], update],
      ['POST', re(`/api/g3/cadastros/${TYPE}/vigencias/${ID}/cancelamento`), ['g3-setup', 'edit'], cancel],
      ['GET', re(`/api/g3/meses/${MONTH}/entradas`), ['g3', 'view'], getEntries],
      ['PUT', re(`/api/g3/meses/${MONTH}/entradas/${SECTION}`), ['g3', 'edit'], saveEntries],
    ],
    { authorizer, notFoundMessage: 'Registro não encontrado.' },
  );
}
