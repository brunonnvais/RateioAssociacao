// API da E4 — rateio por área ABL (docs/planos/e4-abl.md). Nenhuma regra aqui: tudo no núcleo; a rota confere a permissão
// antes de ler o corpo e traduz para o contrato em português.
//   Cadastros    GET /api/abl/cadastros · POST /api/abl/cadastros/:tipo (areas|modelos) · PUT /api/abl/cadastros/:tipo/:id
//                POST /api/abl/cadastros/:tipo/vigencias/:id/cancelamento (tudo pela fila, com vigência)
//   Lançamentos  GET /api/abl/meses/:mes/lancamentos · GET /api/abl/meses/:mes/candidatos?grupos=id,id
//                POST /api/abl/lancamentos · POST /api/abl/lancamentos/previa (NSI-34, sem gravar)
//                GET /api/abl/lancamentos/:id/historico (NSI-34, trilha) · PUT /api/abl/lancamentos/:id (pela fila, DA-53) · POST /api/abl/lancamentos/:id/exclusao (sem fila)
import { ValidationError } from '../core/shared/errors.js';
import { formatarNumeroPtBr } from '../../shared/numero-ptbr.js';
import { createRouter, readBody, sendJson } from './route-helpers.js';

/** Teste do Pedro (12/12), item 16: nome legível do grupo (o cadastrado; sem nome, o código). */
const groupName = (group) => (typeof group.name === 'string' && group.name.trim() !== '' ? group.name : group.code);
/** Em ordem pelo nome, com os números em ordem natural (G2 antes de G10). */
const sortByName = (list) =>
  [...list].sort((a, b) => (a.nome ?? a.rotulo).localeCompare(b.nome ?? b.rotulo, 'pt-BR', { numeric: true, sensitivity: 'base' }));

const ID = '([A-Za-z0-9-]{1,64})';
const MONTH = '(\\d{4}-(?:0[1-9]|1[0-2]))';
const TYPE = '(areas|modelos)';
const re = (pattern) => new RegExp(`^${pattern}$`);
const ptbr = (value) => (value === null || value === undefined ? '' : formatarNumeroPtBr(value));
const VIGENCIA = ['inicio', 'justificativa'];
const FIELDS = Object.freeze({
  areas: ['cliente', 'grupo', 'area', 'pctFixo', 'marcadoPorPadrao', 'ordem', 'ativo', ...VIGENCIA],
  modelos: ['nome', 'texto', 'tipo', 'ordem', 'ativo', ...VIGENCIA],
});
const LANC_FIELDS = ['descricao', 'data', 'valorTotal', 'txAdm', 'grupos', 'participantes', 'comunicadoTipo'];

function readVersion(body, kind) {
  const ok =
    kind === 'vigencia'
      ? typeof body.versao === 'string' && /^[A-Za-z0-9-]{1,64}$/.test(body.versao)
      : Number.isInteger(body.versao) && body.versao >= 1;
  if (!ok) throw new ValidationError('invalid-version', 'Versão ausente ou inválida. Recarregue e tente novamente.', { field: 'versao' });
  return body.versao;
}

/** @param {{ ablSetup: object, abl: object, clients: { getClient(id: string): Promise<object|null>, listGroups(): Promise<object[]> }, authorizer: object }} deps */
export function createAblRoutes({ ablSetup, abl, clients, authorizer, lancHistory = null }) {
  // ---------------------------------------------------------------- cadastros
  async function fieldsOf(type, row, groups) {
    const base = { ordem: row.ordem, ativo: row.ativo };
    if (type === 'modelos') return { ...base, nome: row.nome, texto: row.texto, tipo: row.tipo ?? 'REALIZADO' };
    return {
      ...base,
      nome: row.nome,
      cliente: row.clienteId,
      clienteNome: (await clients.getClient(row.clienteId))?.shortName ?? '(cliente removido)',
      grupo: row.grupoId,
      grupoCodigo: groups.get(row.grupoId)?.code ?? '',
      area: ptbr(row.areaM2),
      pctFixo: ptbr(row.pctFixo),
      marcadoPorPadrao: row.marcadoPorPadrao,
    };
  }

  async function itemBody(type, item, groups) {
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
        ...(await fieldsOf(type, v, groups)),
      });
    }

    return {
      id: item.id,
      inicio: item.inicio,
      fim: item.fim ?? null,
      versao: item.ultimaVigenciaId,
      ...(await fieldsOf(type, item, groups)),
      vigencias,
    };
  }

  async function listSetup(_request, response, identity) {
    const data = await ablSetup.list(identity);
    const groups = new Map((await clients.listGroups()).map((g) => [g.id, g]));
    const many = async (type, items) => {
      const out = [];
      for (const item of items) out.push(await itemBody(type, item, groups));
      return out;
    };
    sendJson(response, 200, {
      mes: data.month,
      proximoInicio: data.proximoInicio,
      podeEditar: data.canEdit,
      areas: await many('areas', data.areas),
      modelos: await many('modelos', data.modelos),
      // Teste do Pedro (12/12), item 16: o grupo pelo nome (não o código, ex.: SETORGERAL), em ordem.
      opcoes: {
        grupos: sortByName(
          [...groups.values()].filter((g) => g.active !== false).map((g) => ({ valor: g.id, rotulo: groupName(g), codigo: g.code })),
        ),
      },
    });
  }

  async function createItem(request, response, identity, type) {
    const body = await readBody(request, response, FIELDS[type]);
    await ablSetup.save(identity, type, body, {}, response.locals.correlationId);
    sendJson(response, 200, { semMudanca: true });
  }

  async function updateItem(request, response, identity, type, id) {
    const body = await readBody(request, response, [...FIELDS[type], 'versao']);
    const version = readVersion(body, 'vigencia');
    const input = Object.fromEntries(Object.entries(body).filter(([key]) => key !== 'versao'));
    await ablSetup.save(identity, type, input, { id, version }, response.locals.correlationId);
    sendJson(response, 200, { semMudanca: true });
  }

  async function cancelItem(request, response, identity, type, id) {
    const body = await readBody(request, response, ['justificativa']);
    await ablSetup.cancelVigencia(identity, type, { id, justificativa: body.justificativa }, response.locals.correlationId);
    sendJson(response, 200, { semMudanca: true });
  }

  // ---------------------------------------------------------------- lançamentos
  /** Item 16: o nome de cada grupo pelo id (o serviço devolve só o código). */
  const groupNames = async () => new Map((await clients.listGroups()).map((g) => [g.id, groupName(g)]));
  const lancBody = (l, names = new Map()) => ({
    id: l.id,
    numero: l.numero,
    mes: l.mes,
    descricao: l.descricao,
    data: l.data,
    comunicadoTipo: l.comunicadoTipo,
    comunicadoRotulo: l.comunicadoRotulo,
    valorTotal: l.valorTotal,
    totalFinal: l.totalFinal,
    txAdm: ptbr(l.txAdm),
    grupos: l.grupos.map((g) => ({ ...g, nome: names.get(g.id) ?? g.codigo })),
    situacao: l.situacao === 'ATIVO' ? 'ativo' : 'excluido',
    motivoExclusao: l.motivoExclusao ?? null,
    versao: l.versao,
    hash: l.hash,
    atual: l.atual,
    alterado: l.alterado === true,
    totalOriginal: l.totalOriginal ?? null,
    aCobrar: l.aCobrar ?? null,
    participantes: l.participantes.map((p) => ({
      cliente: p.clienteId,
      clienteNome: p.cliente,
      grupo: p.grupoId,
      grupoCodigo: p.grupo,
      grupoNome: names.get(p.grupoId) ?? p.grupo,
      area: ptbr(p.area),
      pctFixo: ptbr(p.pctFixo),
      emiteNf: p.emiteNf,
      pctImposto: ptbr(p.pctImposto),
      justificativaNf: p.justificativaNf ?? null,
      valorNegociado: p.valorNegociado,
      justificativaExcecao: p.justificativaExcecao ?? null,
      participacao: p.participacao,
      valorBase: p.valorBase,
      valorFinal: p.valorFinal,
      comunicado: p.comunicado,
      assunto: p.assunto,
      areaDesatualizada: p.areaDesatualizada === true,
      areaAtual: ptbr(p.areaAtual),
      pctFixoAtual: ptbr(p.pctFixoAtual),
      foraDoCadastro: p.foraDoCadastro === true,
    })),
  });

  async function listLancamentos(_request, response, identity, month) {
    const data = await abl.list(identity, month);
    const names = await groupNames();
    sendJson(response, 200, {
      mes: data.month,
      podeEditar: data.canEdit,
      lancamentos: data.lancamentos.map((l) => lancBody(l, names)),
    });
  }

  async function candidates(request, response, identity, month) {
    const raw = new URL(request.originalUrl, 'http://localhost').searchParams.get('grupos') ?? '';
    const data = await abl.prepare(identity, month, raw.split(',').filter(Boolean));
    const names = await groupNames();
    sendJson(response, 200, {
      mes: data.month,
      txAdmPadrao: ptbr(data.txAdmPadrao),
      impostoPadrao: ptbr(data.impostoPadrao),
      grupos: sortByName(data.grupos.map((g) => ({ ...g, nome: names.get(g.id) ?? g.codigo }))),
      setorGeral: data.setorGeral
        ? {
            grupo: data.setorGeral.grupoId,
            rotulo: data.setorGeral.rotulo,
            faltando: data.setorGeral.faltando,
            avisos: data.setorGeral.avisos.map((a) => ({ cliente: a.cliente, digitada: ptbr(a.digitada), soma: ptbr(a.soma) })),
          }
        : null,
      candidatos: data.candidatos.map((c) => ({
        cliente: c.clienteId,
        clienteNome: c.cliente,
        marcado: c.marcado,
        emiteNf: c.emiteNf,
        pctImposto: ptbr(c.pctImposto),
        grupos: c.grupos.map((g) => ({
          grupo: g.grupoId,
          codigo: g.codigo,
          nome: names.get(g.grupoId) ?? g.codigo,
          area: ptbr(g.area),
          pctFixo: ptbr(g.pctFixo),
          calculada: g.calculada === true,
        })),
      })),
    });
  }

  async function createLanc(request, response, identity) {
    const body = await readBody(request, response, LANC_FIELDS);
    sendJson(response, 200, await abl.create(identity, body, response.locals.correlationId));
  }

  async function updateLanc(request, response, identity, id) {
    const body = await readBody(request, response, [...LANC_FIELDS, 'justificativa', 'versao']);
    const version = readVersion(body, 'inteiro');
    const input = Object.fromEntries(Object.entries(body).filter(([key]) => key !== 'versao'));
    const result = await abl.update(identity, id, input, version, response.locals.correlationId);
    sendJson(response, 200, result.unchanged ? { semMudanca: true } : result);
  }

  /** NSI-34: prévia do recálculo (nada é gravado); "id" na alteração. */
  async function previewLanc(request, response, identity) {
    const body = await readBody(request, response, [...LANC_FIELDS, 'id']);
    const { id = null, ...input } = body;
    const data = await abl.preview(identity, input, typeof id === 'string' && id !== '' ? id : null);
    sendJson(response, 200, {
      txAdm: ptbr(data.txAdm),
      totalFinal: data.totalFinal,
      diferencaHoje: data.diferencaHoje,
      aCobrar: data.aCobrar,
      linhas: data.linhas.map((l) => ({
        cliente: l.clienteId,
        clienteNome: l.cliente,
        area: ptbr(l.area),
        pctFixo: ptbr(l.pctFixo),
        participacao: l.participacao,
        valorBase: l.valorBase,
        valorFinal: l.valorFinal,
      })),
    });
  }

  async function lancHistoryRoute(request, response, identity, id) {
    if (!lancHistory) throw new ValidationError('unavailable', 'Histórico indisponível.');
    const raw = new URL(request.originalUrl, 'http://localhost').searchParams.get('pagina') ?? '1';
    sendJson(response, 200, await lancHistory.history(identity, id, /^[1-9]\d{0,4}$/.test(raw) ? Number(raw) : Number.NaN));
  }

  async function removeLanc(request, response, identity, id) {
    const body = await readBody(request, response, ['motivo', 'versao']);
    sendJson(response, 200, await abl.remove(identity, id, body.motivo, readVersion(body, 'inteiro'), response.locals.correlationId));
  }

  return createRouter(
    [
      ['GET', re('/api/abl/cadastros'), ['abl-setup', 'view'], listSetup],
      ['POST', re(`/api/abl/cadastros/${TYPE}`), ['abl-setup', 'edit'], createItem],
      ['PUT', re(`/api/abl/cadastros/${TYPE}/${ID}`), ['abl-setup', 'edit'], updateItem],
      ['POST', re(`/api/abl/cadastros/${TYPE}/vigencias/${ID}/cancelamento`), ['abl-setup', 'edit'], cancelItem],
      ['GET', re(`/api/abl/meses/${MONTH}/lancamentos`), ['abl', 'view'], listLancamentos],
      ['GET', re(`/api/abl/meses/${MONTH}/candidatos`), ['abl', 'view'], candidates],
      ['POST', re('/api/abl/lancamentos'), ['abl', 'edit'], createLanc],
      ['POST', re('/api/abl/lancamentos/previa'), ['abl', 'edit'], previewLanc],
      ['GET', re(`/api/abl/lancamentos/${ID}/historico`), ['abl', 'view'], lancHistoryRoute],
      ['PUT', re(`/api/abl/lancamentos/${ID}`), ['abl', 'edit'], updateLanc],
      ['POST', re(`/api/abl/lancamentos/${ID}/exclusao`), ['abl', 'edit'], removeLanc],
    ],
    { authorizer, notFoundMessage: 'Registro não encontrado.' },
  );
}
