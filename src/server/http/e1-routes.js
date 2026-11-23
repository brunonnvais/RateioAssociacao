// API da E1 (docs/planos/e1-cadastros-parametros.md). Nenhuma regra aqui: tudo no núcleo; a rota confere a permissão antes
// de ler o corpo e traduz para o contrato em português. Gravações de cadastro, parâmetros e fechamento viram
// pedido (202); transições diretas e ajustes respondem 200 (trilha). Números sempre em TEXTO pt-BR (leitor único).
//   Grupos      GET/POST /api/grupos · PUT /api/grupos/:id
//   Clientes    GET /api/clientes (grid) · GET /api/clientes/exportar.csv · GET /api/clientes/opcoes · GET /api/clientes/formulario
//               POST /api/clientes
//               GET/PUT /api/clientes/:id · PUT /api/clientes/:id/contatos · GET /api/clientes/:id/historico
//   Parâmetros  GET /api/parametros?mes= · GET /api/parametros/:chave · POST /api/parametros/:chave/vigencias
//               POST /api/parametros/:chave/vigencias/:id/cancelamento (DA-48)
//               POST /api/parametros/lote { itens: [{ chave, valor, cliente? }], inicio, justificativa } (E9.5, um pedido)
//   Competência GET/POST /api/competencias · GET /api/competencias/:mes
//               POST /api/competencias/:mes/:rateio/(conferencia|voltar|fechamento|ajustes); sem reabertura (DA-69)
//   Ajustes     POST /api/ajustes/:id/exclusao
import { CODE_TYPES } from '../core/registry/registry-service.js';
import { formatCnpj } from '../core/registry/cnpj.js';
import { formatarCodigoCliente } from '../../shared/codigo-cliente.js';
import { RATEIOS } from '../core/shared/rateios.js';
import { monthLabel } from '../core/shared/vigencia.js';
import { ADJUSTMENT_TYPES, STATES } from '../core/competences/competences-service.js';
import { createRouter, gridParams, readBody, readVersion, sendJson, toApiColumn } from './route-helpers.js';
import { sendCsv } from './csv-response.js';
import { toFixed } from '../core/money/rational.js';
import { formatarNumeroPtBr } from '../../shared/numero-ptbr.js';

const ID = '([A-Za-z0-9-]{1,64})';
const MONTH = '(\\d{4}-\\d{2})';
const RATEIO = `(${Object.keys(RATEIOS).join('|')})`;
const KEY = '([a-z0-9_.]{1,80})';
const re = (pattern) => new RegExp(`^${pattern}$`);

const groupBody = (group) => ({ id: group.id, codigo: group.code, nome: group.name, ativo: group.active, versao: group.version });
const period = (p) => ({ inicio: p.inicio, fim: p.fim ?? null });

/** @param {{ registry: object, parameters: object, competences: object, clientHistory: object, authorizer: object, logger: object }} deps */
export function createE1Routes({ registry, parameters, competences, clientHistory, authorizer, logger }) {
  const done = (response) => sendJson(response, 200, { semMudanca: true });
  const ok = (response, body) => sendJson(response, 200, body);

  // ---------------------------------------------------------------- grupos e clientes
  async function listGroups(_request, response, identity) {
    const groups = await registry.listGroups(identity);
    ok(response, {
      itens: groups.map(groupBody),
      podeCriar: await authorizer.can(identity, 'clients', 'create'),
      podeEditar: await authorizer.can(identity, 'clients', 'edit'),
    });
  }

  async function createGroup(request, response, identity) {
    const body = await readBody(request, response, ['codigo', 'nome']);
    await registry.createGroup(identity, body, response.locals.correlationId);
    done(response);
  }

  async function updateGroup(request, response, identity, id) {
    const body = await readBody(request, response, ['nome', 'ativo', 'versao']);
    await registry.updateGroup(identity, id, body, readVersion(body), response.locals.correlationId);
    done(response);
  }

  async function listClients(request, response, identity) {
    const result = await registry.listClients(identity, gridParams(request));
    ok(response, {
      colunas: result.columns.map(toApiColumn),
      itens: result.rows,
      pagina: result.page,
      tamanho: result.pageSize,
      total: result.total,
      ordem: { coluna: result.sort.key, direcao: result.sort.direction },
      podeExportar: result.canExport,
      podeCriar: result.canCreate,
    });
  }

  async function exportClients(request, response, identity) {
    await sendCsv(response, await registry.exportClients(identity, gridParams(request)), { logger, identity, list: 'clientes' });
  }

  async function clientOptions(_request, response, identity) {
    ok(response, { itens: (await registry.clientOptions(identity)).map((c) => ({ id: c.id, nome: c.shortName })) });
  }

  // Opções do formulário de cliente (novo e editar): grupos ativos, rateios e tipos de código. Na edição, também os grupos
  // inativos que o cliente já usa (achado M1 da revisão): sem eles, a linha antiga não teria opção e não daria para salvar.
  const formOptions = (groups, used = new Set()) => ({
    grupos: groups
      .filter((g) => g.active || used.has(g.id))
      .map((g) => ({ id: g.id, codigo: g.code, nome: g.active ? g.name : `${g.name} (inativo)` })),
    rateios: Object.entries(RATEIOS).map(([valor, rotulo]) => ({ valor, rotulo })),
    tiposCodigo: Object.entries(CODE_TYPES).map(([valor, rotulo]) => ({ valor, rotulo })),
  });

  async function clientForm(_request, response, identity) {
    ok(response, formOptions(await registry.listGroups(identity)));
  }

  async function clientDetail(_request, response, identity, id) {
    const { client, groups, contacts, canEdit, canEditContacts } = await registry.getClient(identity, id);
    const code = new Map(groups.map((group) => [group.id, group.code]));
    ok(response, {
      id: client.id,
      codigo: formatarCodigoCliente(client.codigo),
      nome: client.shortName,
      razaoSocial: client.legalName,
      cnpj: client.cnpj,
      cnpjFormatado: client.cnpj ? formatCnpj(client.cnpj) : null,
      ativo: client.active,
      versao: client.version,
      grupos: client.grupos.map((p) => ({ grupo: p.grupoId, codigo: code.get(p.grupoId) ?? '?', ...period(p) })),
      fiscal: client.fiscal.map((p) => ({ emiteNf: p.emiteNf, pctImposto: p.pctImposto, ...period(p) })),
      codigos: client.codigos.map((p) => ({ rateio: p.rateio, tipo: p.tipo, codigo: p.codigo, ...period(p) })),
      aliases: client.aliases.map((a) => ({ origem: a.origem, texto: a.texto })),
      contatos: contacts, // null = sem "Contatos de clientes × ver"
      podeEditar: canEdit,
      podeEditarContatos: canEditContacts,
      opcoes: formOptions(groups, new Set(client.grupos.map((p) => p.grupoId))),
    });
  }

  const CLIENT_FIELDS = ['nome', 'razaoSocial', 'cnpj', 'ativo', 'grupos', 'fiscal', 'codigos', 'aliases'];
  async function createClient(request, response, identity) {
    const body = await readBody(request, response, CLIENT_FIELDS);
    await registry.createClient(identity, body, response.locals.correlationId);
    done(response);
  }

  async function updateClient(request, response, identity, id) {
    const body = await readBody(request, response, [...CLIENT_FIELDS, 'versao']);
    const version = readVersion(body);
    const input = Object.fromEntries(Object.entries(body).filter(([key]) => key !== 'versao'));
    await registry.updateClient(identity, id, input, version, response.locals.correlationId);
    done(response);
  }

  async function setContacts(request, response, identity, id) {
    const body = await readBody(request, response, ['contatos']);
    await registry.setContacts(identity, id, body.contatos, response.locals.correlationId);
    done(response);
  }

  async function history(request, response, identity, id) {
    const raw = gridParams(request).get('pagina') ?? '1';
    ok(response, await clientHistory.history(identity, id, /^[1-9]\d{0,4}$/.test(raw) ? Number(raw) : Number.NaN));
  }

  // ---------------------------------------------------------------- parâmetros
  // DA-48: situação da vigência e se quem vê pode pedir o cancelamento.
  const cancelBody = (v) => ({
    situacao: v.situacao === 'CANCELADA' ? 'cancelada' : 'vigente',
    motivoCancelamento: v.motivoCancelamento ?? null,
    podeCancelar: v.podeCancelar === true,
  });

  const definitionBody = (definition) => ({
    chave: definition.key,
    rotulo: definition.label,
    rateio: definition.rateio,
    rateioRotulo: definition.rateio === 'TODOS' ? 'Todos' : RATEIOS[definition.rateio],
    tipo: definition.kind === 'distribuicao' ? 'distribuicao' : definition.tipo,
    escopo: definition.escopo ?? 'global',
    unidade: definition.unidade ?? null,
    casas: definition.casas ?? null,
    minimo: definition.min ?? null,
    maximo: definition.max ?? null,
    opcoes: definition.opcoes ? Object.entries(definition.opcoes).map(([valor, rotulo]) => ({ valor, rotulo })) : null,
    soma: definition.soma ?? null,
    extras: (definition.extras ?? []).map((extra) => ({ chave: extra.key, rotulo: extra.label })),
    origem: definition.origem ?? null,
    // E9.3 (DA-81; revisão, M1): o valor lançado no mês (nesta tela) ganha deste parâmetro.
    lancadoNoMes: definition.lancadoNoMes ?? null,
  });

  async function listParameters(request, response, identity) {
    const month = gridParams(request).get('mes') ?? undefined;
    const result = await parameters.list(identity, month);
    ok(response, {
      mes: result.month,
      podeEditar: result.canEdit,
      itens: result.items.map((item) => ({
        ...definitionBody(item.definition),
        rateioRotulo: item.rateioLabel,
        vigente: item.vigente,
        ultima: item.ultima ?? null, // E9.5 (revisão, M4)
        papel: item.papel ?? null,
      })),
    });
  }

  async function parameterDetail(_request, response, identity, key) {
    const { definition, vigencias, canEdit } = await parameters.get(identity, key);
    ok(response, {
      ...definitionBody(definition),
      podeEditar: canEdit,
      vigencias: vigencias.map((v) =>
        definition.kind === 'distribuicao'
          ? {
              id: v.id,
              ...period(v),
              ...cancelBody(v),
              justificativa: v.justificativa,
              // Soma exata da tabela, já formatada (o front não faz conta).
              soma: formatarNumeroPtBr(toFixed(v.somaPercentual, 15).replace(/\.?0+$/, '')),
              itens: v.itens.map((item) => ({
                cliente: item.cliente,
                clienteId: item.clienteId,
                percentual: item.percentual,
                extras: item.extras,
              })),
            }
          : {
              id: v.id,
              ...period(v),
              ...cancelBody(v),
              justificativa: v.justificativa,
              cliente: v.cliente,
              clienteId: v.clienteId,
              valor: v.valor,
              texto: v.texto,
            },
      ),
    });
  }

  async function cancelVigencia(request, response, identity, key, id) {
    const body = await readBody(request, response, ['justificativa']);
    await parameters.cancelVigencia(identity, { chave: key, id, justificativa: body.justificativa }, response.locals.correlationId);
    done(response);
  }

  async function proposeVigencia(request, response, identity, key) {
    const body = await readBody(request, response, ['cliente', 'valor', 'itens', 'inicio', 'justificativa']);
    if (Array.isArray(body.itens)) {
      await parameters.proposeDistribution(identity, { ...body, chave: key }, response.locals.correlationId);
    } else {
      await parameters.proposeValue(identity, { ...body, chave: key }, response.locals.correlationId);
    }

    done(response);
  }

  /** E9.5: várias vigências de valores num pedido só (a fila responde 202). */
  async function proposeBatch(request, response, identity) {
    const body = await readBody(request, response, ['itens', 'inicio', 'justificativa']);
    await parameters.proposeBatch(identity, body, response.locals.correlationId);
    done(response);
  }

  // ---------------------------------------------------------------- competência e ajustes
  const rateioBody = (entry) => ({
    id: entry.id,
    rateio: entry.rateio,
    rateioRotulo: RATEIOS[entry.rateio],
    estado: entry.estado,
    estadoRotulo: STATES[entry.estado],
    versao: entry.version,
  });

  async function listCompetences(_request, response, identity) {
    const { items, canEdit } = await competences.list(identity);
    ok(response, {
      podeEditar: canEdit,
      itens: items.map((c) => ({ mes: c.mes, rotulo: monthLabel(c.mes), rateios: c.rateios.map(rateioBody) })),
    });
  }

  async function openCompetence(request, response, identity) {
    const body = await readBody(request, response, ['mes']);
    ok(response, await competences.open(identity, body.mes, response.locals.correlationId));
  }

  async function competenceDetail(_request, response, identity, month) {
    const { competence, canEdit, canAdjust } = await competences.get(identity, month);
    ok(response, {
      mes: competence.mes,
      rotulo: monthLabel(competence.mes),
      podeEditar: canEdit,
      podeAjustar: canAdjust,
      rateios: competence.rateios.map((entry) => ({
        ...rateioBody(entry),
        // QA da E6 (parte 2): tipos de ajuste e clientes (null = todos) que valem para o rateio no mês.
        tiposAjuste: entry.opcoesAjuste.tipos.map((valor) => ({ valor, rotulo: ADJUSTMENT_TYPES[valor] })),
        clientesAjuste: entry.opcoesAjuste.clientes,
        // DA-69: os meses fechados que um ajuste deste mês pode corrigir.
        mesesReferencia: entry.opcoesAjuste.mesesReferencia.map((valor) => ({ valor, rotulo: monthLabel(valor) })),
        ajustes:
          entry.ajustes?.map((a) => ({
            id: a.id,
            cliente: a.cliente,
            tipo: a.tipo,
            valor: a.valorTexto,
            justificativa: a.justificativa,
            mesReferencia: a.mesReferencia ? monthLabel(a.mesReferencia) : null,
            mostrar: a.mostrar,
            criadoEm: a.criadoEm,
            excluido: Boolean(a.excluidoEm),
            motivoExclusao: a.motivoExclusao,
          })) ?? null,
      })),
    });
  }

  const transition = (action) => async (request, response, identity, month, rateio) => {
    const correlationId = response.locals.correlationId;
    if (action === 'conferencia') {
      ok(response, await competences.sendToReview(identity, month, rateio, correlationId));
    } else if (action === 'voltar') {
      const body = await readBody(request, response, ['motivo']);
      ok(response, await competences.backToOpen(identity, month, rateio, body.motivo, correlationId));
    } else {
      // ABL sem lançamento: só com a confirmação explícita (QA da E4, defeito 5).
      const body = await readBody(request, response, ['confirmarSemLancamentos']);
      await competences.requestClose(identity, month, rateio, correlationId, { confirmEmpty: body.confirmarSemLancamentos === true });
      done(response);
    }
  };

  async function addAdjustment(request, response, identity, month, rateio) {
    const body = await readBody(request, response, ['cliente', 'tipo', 'valor', 'justificativa', 'mesReferencia', 'mostrar']);
    ok(response, await competences.addAdjustment(identity, { ...body, mes: month, rateio }, response.locals.correlationId));
  }

  async function removeAdjustment(request, response, identity, id) {
    const body = await readBody(request, response, ['motivo']);
    ok(response, await competences.removeAdjustment(identity, id, body.motivo, response.locals.correlationId));
  }

  return createRouter(
    [
      ['GET', re('/api/grupos'), ['clients', 'view'], listGroups],
      ['POST', re('/api/grupos'), ['clients', 'create'], createGroup],
      ['PUT', re(`/api/grupos/${ID}`), ['clients', 'edit'], updateGroup],
      ['GET', re('/api/clientes'), ['clients', 'view'], listClients],
      ['GET', re('/api/clientes/exportar\\.csv'), ['clients', 'export'], exportClients],
      ['GET', re('/api/clientes/opcoes'), ['clients', 'view'], clientOptions],
      ['GET', re('/api/clientes/formulario'), ['clients', 'view'], clientForm],
      ['POST', re('/api/clientes'), ['clients', 'create'], createClient],
      ['GET', re(`/api/clientes/${ID}/historico`), ['clients', 'view'], history],
      ['PUT', re(`/api/clientes/${ID}/contatos`), ['client-contacts', 'edit'], setContacts],
      ['GET', re(`/api/clientes/${ID}`), ['clients', 'view'], clientDetail],
      ['PUT', re(`/api/clientes/${ID}`), ['clients', 'edit'], updateClient],
      ['GET', re('/api/parametros'), ['parameters', 'view'], listParameters],
      ['POST', re('/api/parametros/lote'), ['parameters', 'edit'], proposeBatch],
      ['GET', re(`/api/parametros/${KEY}`), ['parameters', 'view'], parameterDetail],
      ['POST', re(`/api/parametros/${KEY}/vigencias`), ['parameters', 'edit'], proposeVigencia],
      ['POST', re(`/api/parametros/${KEY}/vigencias/${ID}/cancelamento`), ['parameters', 'edit'], cancelVigencia],
      ['GET', re('/api/competencias'), ['competences', 'view'], listCompetences],
      ['POST', re('/api/competencias'), ['competences', 'edit'], openCompetence],
      ['GET', re(`/api/competencias/${MONTH}`), ['competences', 'view'], competenceDetail],
      ['POST', re(`/api/competencias/${MONTH}/${RATEIO}/conferencia`), ['competences', 'edit'], transition('conferencia')],
      ['POST', re(`/api/competencias/${MONTH}/${RATEIO}/voltar`), ['competences', 'edit'], transition('voltar')],
      ['POST', re(`/api/competencias/${MONTH}/${RATEIO}/fechamento`), ['competences', 'edit'], transition('fechamento')],
      ['POST', re(`/api/competencias/${MONTH}/${RATEIO}/ajustes`), ['adjustments', 'create'], addAdjustment],
      ['POST', re(`/api/ajustes/${ID}/exclusao`), ['adjustments', 'create'], removeAdjustment],
    ],
    { authorizer, notFoundMessage: 'Registro não encontrado.' },
  );
}
