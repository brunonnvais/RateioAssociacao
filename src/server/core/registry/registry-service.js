// Cadastros da E1 (plano 2.2; DA-30): clientes POR ID — nunca vínculo por nome em texto —, grupos, grupos do cliente,
// fiscal (emite NF, % de imposto), códigos por rateio (CV/UC) e aliases, todos com vigência por competência (DA-44); e os
// contatos (dado pessoal, permissão própria). Toda gravação passa pela fila (K06; DA-41: o gestor aprova) e vai para a
// trilha na mesma transação. Números chegam em texto pt-BR e passam pelo leitor único (src/shared/numero-ptbr.js).
import { randomUUID } from 'node:crypto';
import { applyChange } from '../shared/apply-change.js';
import { NotFoundError, StateConflictError, ValidationError } from '../shared/errors.js';
import { assertPeriods, covers, monthInSaoPaulo, monthLabel, nextMonth } from '../shared/vigencia.js';
import { closedMonthViolation } from './closed-months.js';
import { RATEIOS, isRateio } from '../shared/rateios.js';
import { lerNumeroPtBr, formatarNumeroPtBr } from '../../../shared/numero-ptbr.js';
import { cvCurtoValido, exigeCvCurto, formatarCodigoCliente } from '../../../shared/codigo-cliente.js';
import { compare, fromDecimal, ratio } from '../money/rational.js';
import { cnpjChars, formatCnpj, isValidCnpj } from './cnpj.js';
import { ExportTooLargeError, defineGrid, parseGridQuery, projectRow } from '../grid/grid.js';
import { CSV_MAX_ROWS, csvFileName, csvHeader, csvRow } from '../grid/csv.js';
import { countMatching, pageOf } from '../grid/in-memory.js';

const MODULE = 'clients';
const CONTACTS = 'client-contacts';
const ROUTING = Object.freeze({ steps: [Object.freeze({ kind: 'cadastro' })] });
export const CODE_TYPES = Object.freeze({ CV: 'CV (centro de valor)', UC: 'UC (unidade consumidora)' });
const EMAIL = /^[^\s@()<>,;:"]+@[^\s@()<>,;:"]+\.[^\s@()<>,;:"]+$/;
const GROUP_CODE = /^[A-Z0-9][A-Z0-9 _+-]{0,19}$/;

const text = (value) => (typeof value === 'string' ? value.normalize('NFC').trim().replace(/\s+/g, ' ') : '');
const fold = (value) => text(value).toLocaleUpperCase('pt-BR');
const periodText = (p) => `${monthLabel(p.inicio)} a ${p.fim ? monthLabel(p.fim) : 'em aberto'}`;

export const CLIENT_GRID = defineGrid({
  id: 'clientes',
  columns: [
    // DA-53: o código próprio (CLI-0001), dado pelo sistema e que nunca muda; com 4 dígitos, a ordem do texto é a do número.
    { key: 'codigo', label: 'Código', type: 'text', field: 'code', filter: true, searchable: true },
    { key: 'nome', label: 'Nome', type: 'text', field: 'shortName', filter: true, searchable: true, principal: true },
    { key: 'razaosocial', label: 'Razão social', type: 'text', field: 'legalName', filter: true, searchable: true, secondary: true },
    { key: 'cnpj', label: 'CNPJ', type: 'text', field: 'cnpj', filter: true, searchable: true },
    { key: 'grupos', label: 'Grupos (este mês)', type: 'text', field: 'groups', filter: true, searchable: true },
    {
      key: 'situacao',
      label: 'Situação',
      type: 'list',
      field: 'status',
      filter: true,
      options: [
        { value: 'ativo', stored: 'active', label: 'Ativo' },
        { value: 'inativo', stored: 'inactive', label: 'Inativo' },
      ],
    },
  ],
  defaultSort: { key: 'nome', direction: 'asc' },
});

/**
 * @param {{ store: object, authorizer: object, gate: object, audit: object, transaction?: Function, newId?: () => string,
 *           clock?: () => Date, closedMonths?: () => Promise<Array<{ mes: string, rateio: string }>> }} deps
 *   closedMonths: rateios FECHADOS por mês (a composição liga à competência; DA-47).
 */
export function createRegistryService({
  store,
  authorizer,
  gate,
  audit,
  transaction = (work) => work(),
  newId = randomUUID,
  clock = () => new Date(),
  closedMonths = async () => [],
}) {
  const write = (identity, change, persist) =>
    applyChange({ gate, audit, transaction }, { actorUserId: identity.userId, actorLogin: identity.login, ...change }, persist);
  const currentMonth = () => monthInSaoPaulo(clock());

  // ------------------------------------------------------------------ grupos
  async function groupSnapshot(group) {
    return group ? { Código: group.code, Nome: group.name, Situação: group.active ? 'Ativo' : 'Inativo' } : null;
  }

  async function requireGroup(id) {
    const group = typeof id === 'string' ? await store.getGroup(id) : null;
    if (!group) throw new NotFoundError();
    return group;
  }

  /**
   * DA-47: grupo, imposto/NF e códigos que valeram num mês FECHADO não mudam (409). A mensagem diz a partir de quando lançar:
   * o mês seguinte ao último fechado daquele rateio (ou de todos, para grupo e imposto); o mês fechado não reabre (DA-69).
   */
  async function assertClosedMonthsKept(before, after) {
    const closed = await closedMonths();
    const violation = closedMonthViolation(before, after, closed);
    if (!violation) return;
    const scope = violation.field === 'codigos' ? closed.filter((c) => c.rateio === violation.rateio) : closed;
    const from = nextMonth(
      scope
        .map((c) => c.mes)
        .sort()
        .at(-1),
    );
    throw new StateConflictError(
      'closed-month',
      `${violation.label} mudaria em ${monthLabel(violation.mes)}, mês já fechado no ${RATEIOS[violation.rateio]}. Lance a mudança como vigência a partir de ${monthLabel(from)} (próxima competência aberta); para corrigir o mês fechado, use um ajuste no mês seguinte, com a referência a ele (DA-69).`,
      { field: violation.field },
    );
  }

  // ------------------------------------------------------------------ clientes
  /** Entrada da tela/API → cliente canônico validado (sem id nem versão). */
  async function normalizeClient(input, { clientId = null } = {}) {
    const shortName = text(input?.nome);
    if (shortName === '' || shortName.length > 60) {
      throw new ValidationError('invalid-name', 'Informe o nome curto do cliente (até 60 caracteres).', { field: 'nome' });
    }

    const legalName = text(input?.razaoSocial) || null;
    if (legalName && legalName.length > 200) {
      throw new ValidationError('invalid-legal-name', 'A razão social pode ter até 200 caracteres.', { field: 'razaoSocial' });
    }

    const rawCnpj = cnpjChars(input?.cnpj);
    if (rawCnpj !== '' && !isValidCnpj(rawCnpj)) {
      throw new ValidationError('invalid-cnpj', 'CNPJ inválido (confira os dígitos verificadores).', { field: 'cnpj' });
    }

    const groups = await store.listGroups();
    const groupById = new Map(groups.map((group) => [group.id, group]));
    const grupos = (Array.isArray(input?.grupos) ? input.grupos : []).map((item) => ({
      grupoId: item?.grupo,
      inicio: item?.inicio,
      fim: item?.fim || null,
    }));
    for (const item of grupos) {
      if (!groupById.has(item.grupoId)) throw new ValidationError('invalid-group', 'Escolha um grupo cadastrado.', { field: 'grupos' });
    }

    assertPeriods(grupos, (p) => p.grupoId, { field: 'grupos', label: (p) => `Grupo ${groupById.get(p.grupoId).code}` });

    const fiscal = (Array.isArray(input?.fiscal) ? input.fiscal : []).map((item) => {
      const pct = lerNumeroPtBr(String(item?.pctImposto ?? '0'), { tipo: 'percentual', negativo: false });
      if (!pct.ok) throw new ValidationError('invalid-tax', `% de imposto: ${pct.erro}`, { field: 'fiscal' });
      if (compare(fromDecimal(pct.valor), ratio(100n)) >= 0)
        throw new ValidationError('invalid-tax', 'O % de imposto precisa ser menor que 100.', { field: 'fiscal' });
      return { emiteNf: item?.emiteNf === true, pctImposto: pct.valor, inicio: item?.inicio, fim: item?.fim || null };
    });
    assertPeriods(fiscal, () => 'fiscal', { field: 'fiscal', label: () => 'Fiscal' });

    const codigos = (Array.isArray(input?.codigos) ? input.codigos : []).map((item) => ({
      rateio: item?.rateio,
      tipo: item?.tipo,
      codigo: text(item?.codigo),
      inicio: item?.inicio,
      fim: item?.fim || null,
    }));
    for (const item of codigos) {
      if (!isRateio(item.rateio)) throw new ValidationError('invalid-rateio', 'Escolha o rateio do código.', { field: 'codigos' });
      if (!Object.hasOwn(CODE_TYPES, item.tipo))
        throw new ValidationError('invalid-code-type', 'Tipo do código: CV ou UC.', { field: 'codigos' });
      if (item.codigo === '' || item.codigo.length > 40) {
        throw new ValidationError('invalid-code', 'Informe o código (até 40 caracteres).', { field: 'codigos' });
      }

      // NSI-37 (SIGA v39.50): o CV do gerador e do lixo tem no máximo 4 dígitos numéricos.
      if (exigeCvCurto(item.rateio, item.tipo) && !cvCurtoValido(item.codigo)) {
        throw new ValidationError(
          'invalid-cv',
          `CV do ${RATEIOS[item.rateio]}: no máximo 4 dígitos, só números (ex.: 2192). Recebido: "${item.codigo}".`,
          { field: 'codigos' },
        );
      }
    }

    assertPeriods(codigos, (p) => `${p.rateio}|${p.tipo}`, { field: 'codigos', label: (p) => `${p.tipo} do ${RATEIOS[p.rateio]}` });

    const aliases = (Array.isArray(input?.aliases) ? input.aliases : []).map((item) => ({
      origem: item?.origem,
      // Exatamente como vem na planilha (só tira espaços nas pontas): a importação compara o texto exato.
      texto: typeof item?.texto === 'string' ? item.texto.normalize('NFC').trim() : '',
    }));
    const seen = new Set();
    for (const alias of aliases) {
      if (!isRateio(alias.origem))
        throw new ValidationError('invalid-origin', 'Escolha a origem do nome (o rateio).', { field: 'aliases' });
      if (alias.texto === '' || alias.texto.length > 120) {
        throw new ValidationError('invalid-alias', 'Informe o nome como aparece na planilha (até 120 caracteres).', { field: 'aliases' });
      }

      const key = `${alias.origem}|${alias.texto}`;
      if (seen.has(key)) throw new ValidationError('duplicate-alias', `"${alias.texto}" repetido na mesma origem.`, { field: 'aliases' });
      seen.add(key);
      const owner = await store.findAlias(alias.origem, alias.texto);
      if (owner && owner.clientId !== clientId) {
        throw new ValidationError('alias-taken', `"${alias.texto}" (${RATEIOS[alias.origem]}) já é de outro cliente.`, {
          field: 'aliases',
        });
      }
    }

    const byName = await store.findClientByShortName(shortName);
    if (byName && byName.id !== clientId)
      throw new ValidationError('duplicate-name', 'Já existe um cliente com este nome.', { field: 'nome' });
    if (rawCnpj !== '') {
      const byCnpj = await store.findClientByCnpj(rawCnpj);
      if (byCnpj && byCnpj.id !== clientId)
        throw new ValidationError('duplicate-cnpj', 'Já existe um cliente com este CNPJ.', { field: 'cnpj' });
    }

    return {
      shortName,
      legalName,
      cnpj: rawCnpj || null,
      active: input?.ativo !== false,
      grupos,
      fiscal,
      codigos,
      aliases,
    };
  }

  /** Retrato legível (pedido e trilha): o "de → para" em português, sem ids. */
  /**
   * Linhas em ordem fixa (achado M4 da revisão): o banco devolve as vigências por início e a tela manda na ordem digitada;
   * sem ordenar, salvar sem mudança viraria um pedido "vazio" na fila.
   */
  const ordered = (items, keyOf) => [...items].sort((a, b) => keyOf(a).localeCompare(keyOf(b)));
  const byPeriod = (items, rest) => ordered(items, (p) => `${p.inicio}|${p.fim ?? ''}|${rest(p)}`);

  async function clientSnapshot(client) {
    if (!client) return null;
    const groups = new Map((await store.listGroups()).map((group) => [group.id, group.code]));
    return {
      'Nome curto': client.shortName,
      'Razão social': client.legalName ?? '—',
      CNPJ: client.cnpj ? formatCnpj(client.cnpj) : '—',
      Situação: client.active ? 'Ativo' : 'Inativo',
      Grupos:
        byPeriod(client.grupos, (p) => groups.get(p.grupoId) ?? '')
          .map((p) => `${groups.get(p.grupoId) ?? '?'} (${periodText(p)})`)
          .join('; ') || '—',
      Fiscal:
        byPeriod(client.fiscal, (p) => `${p.emiteNf}|${p.pctImposto}`)
          .map((p) => `${p.emiteNf ? 'emite NF' : 'sem NF'}, imposto ${formatarNumeroPtBr(p.pctImposto)}% (${periodText(p)})`)
          .join('; ') || '—',
      Códigos:
        byPeriod(client.codigos, (p) => `${p.rateio}|${p.tipo}|${p.codigo}`)
          .map((p) => `${p.tipo} ${p.codigo} no ${RATEIOS[p.rateio]} (${periodText(p)})`)
          .join('; ') || '—',
      'Nomes nas planilhas':
        ordered(client.aliases, (a) => `${a.origem}|${a.texto}`)
          .map((a) => `${RATEIOS[a.origem]}: "${a.texto}"`)
          .join('; ') || '—',
    };
  }

  async function requireClient(id) {
    const client = typeof id === 'string' ? await store.getClient(id) : null;
    if (!client) throw new NotFoundError();
    return client;
  }

  /** Linhas do grid de clientes ("Grupos (este mês)": os vigentes na competência atual). */
  async function clientRows() {
    const groups = new Map((await store.listGroups()).map((group) => [group.id, group.code]));
    const month = currentMonth();
    return (await store.listClients()).map((client) => ({
      id: client.id,
      code: formatarCodigoCliente(client.codigo),
      shortName: client.shortName,
      legalName: client.legalName ?? '—',
      cnpj: client.cnpj ? formatCnpj(client.cnpj) : '—',
      groups:
        client.grupos
          .filter((p) => covers(p, month))
          .map((p) => groups.get(p.grupoId))
          .sort()
          .join(', ') || '—',
      status: client.active ? 'active' : 'inactive',
    }));
  }

  function normalizeContacts(list) {
    const contacts = (Array.isArray(list) ? list : []).map((item) => ({
      nome: text(item?.nome),
      email: text(item?.email).toLowerCase(),
    }));
    for (const contact of contacts) {
      if (contact.nome === '' || contact.nome.length > 120) {
        throw new ValidationError('invalid-contact', 'Informe o nome do contato (até 120 caracteres).', { field: 'contatos' });
      }

      if (contact.email.length > 254 || !EMAIL.test(contact.email)) {
        throw new ValidationError('invalid-email', `E-mail inválido para ${contact.nome}.`, { field: 'contatos' });
      }
    }

    if (new Set(contacts.map((c) => c.email)).size !== contacts.length) {
      throw new ValidationError('duplicate-email', 'E-mail repetido nos contatos.', { field: 'contatos' });
    }

    return contacts;
  }

  return Object.freeze({
    // ---------------------------------------------------------------- grupos
    async listGroups(identity) {
      await authorizer.ensure(identity, MODULE, 'view');
      return (await store.listGroups()).sort((a, b) => a.code.localeCompare(b.code));
    },

    async createGroup(identity, input, correlationId, { approval } = {}) {
      await authorizer.ensure(identity, MODULE, 'create');
      const code = fold(input?.codigo);
      const name = text(input?.nome);
      if (!GROUP_CODE.test(code))
        throw new ValidationError('invalid-code', 'Código do grupo: até 20 letras ou números.', { field: 'codigo' });
      if (name === '' || name.length > 100)
        throw new ValidationError('invalid-name', 'Informe o nome do grupo (até 100 caracteres).', { field: 'nome' });
      if ((await store.listGroups()).some((group) => group.code === code)) {
        throw new ValidationError('duplicate-code', 'Já existe um grupo com este código.', { field: 'codigo' });
      }

      const id = newId();
      const after = await groupSnapshot({ code, name, active: true });
      return write(
        identity,
        {
          module: MODULE,
          operation: 'create',
          entityType: 'group',
          entityId: approval ? id : null,
          correlationId,
          approval,
          proposal: {
            label: `Novo grupo ${code}`,
            lockKey: `group-code:${code}`,
            before: null,
            after,
            routing: ROUTING,
            replay: { action: 'createGroup', args: { codigo: code, nome: name } },
          },
        },
        async () => {
          await store.saveGroup({ id, code, name, active: true, version: 1 }, null);
          return { before: null, after, result: { id } };
        },
      );
    },

    async updateGroup(identity, id, input, version, correlationId, { approval } = {}) {
      await authorizer.ensure(identity, MODULE, 'edit');
      const group = await requireGroup(id);
      const name = text(input?.nome) || group.name;
      if (name.length > 100) throw new ValidationError('invalid-name', 'O nome do grupo pode ter até 100 caracteres.', { field: 'nome' });
      const updated = {
        ...group,
        name,
        active: input?.ativo === undefined ? group.active : input.ativo === true,
        version: group.version + 1,
      };
      if (updated.name === group.name && updated.active === group.active) return { unchanged: true };
      const [before, after] = [await groupSnapshot(group), await groupSnapshot(updated)];
      return write(
        identity,
        {
          module: MODULE,
          operation: 'update',
          entityType: 'group',
          entityId: id,
          correlationId,
          approval,
          proposal: {
            label: `Grupo ${group.code}`,
            lockKey: `group:${id}`,
            before,
            after,
            routing: ROUTING,
            replay: { action: 'updateGroup', args: { id, input: { nome: name, ativo: updated.active }, version } },
          },
        },
        async () => {
          await store.saveGroup(updated, version);
          return { before, after, result: { id } };
        },
      );
    },

    // ---------------------------------------------------------------- clientes
    /** Lista no grid padrão, em memória (dezenas de clientes). */
    async listClients(identity, entries) {
      await authorizer.ensure(identity, MODULE, 'view');
      const rows = await clientRows();
      const columns = CLIENT_GRID.columns;
      const query = parseGridQuery(entries, columns, { defaultSort: CLIENT_GRID.defaultSort });
      return {
        columns,
        rows: pageOf(rows, { ...query, fields: columns.map((column) => column.field) }).map((row) => projectRow(row, columns)),
        page: query.page,
        pageSize: query.pageSize,
        total: countMatching(rows, query),
        sort: { key: query.sort.key, direction: query.sort.direction },
        canCreate: await authorizer.can(identity, MODULE, 'create'),
        canExport: await authorizer.can(identity, MODULE, 'export'),
      };
    },

    /** Detalhe; os contatos só para quem tem "Contatos de clientes × ver". */
    async getClient(identity, id) {
      await authorizer.ensure(identity, MODULE, 'view');
      const client = await requireClient(id);
      const seesContacts = await authorizer.can(identity, CONTACTS, 'view');
      return {
        client,
        groups: await store.listGroups(),
        contacts: seesContacts ? await store.getContacts(id) : null,
        canEdit: await authorizer.can(identity, MODULE, 'edit'),
        canEditContacts: await authorizer.can(identity, CONTACTS, 'edit'),
      };
    },

    async createClient(identity, input, correlationId, { approval } = {}) {
      await authorizer.ensure(identity, MODULE, 'create');
      const client = await normalizeClient(input);
      await assertClosedMonthsKept(null, client);
      const id = newId();
      const after = await clientSnapshot(client);
      return write(
        identity,
        {
          module: MODULE,
          operation: 'create',
          entityType: 'client',
          entityId: approval ? id : null,
          correlationId,
          approval,
          proposal: {
            label: `Novo cliente ${client.shortName}`,
            lockKey: `client-name:${fold(client.shortName)}`,
            before: null,
            after,
            routing: ROUTING,
            replay: { action: 'createClient', args: { input } },
          },
        },
        async () => {
          // De novo na transação: nome, CNPJ e aliases continuam livres; nenhum mês fechou no meio (DA-47).
          await assertClosedMonthsKept(null, await normalizeClient(input));
          await store.saveClient({ id, ...client, version: 1 }, null);
          return { before: null, after, result: { id } };
        },
      );
    },

    async updateClient(identity, id, input, version, correlationId, { approval } = {}) {
      await authorizer.ensure(identity, MODULE, 'edit');
      const current = await requireClient(id);
      const client = await normalizeClient(input, { clientId: id });
      const [before, after] = [await clientSnapshot(current), await clientSnapshot(client)];
      if (JSON.stringify(before) === JSON.stringify(after)) return { unchanged: true };
      await assertClosedMonthsKept(current, client);
      return write(
        identity,
        {
          module: MODULE,
          operation: 'update',
          entityType: 'client',
          entityId: id,
          correlationId,
          approval,
          proposal: {
            label: `Cliente ${current.shortName}`,
            lockKey: `client:${id}`,
            before,
            after,
            routing: ROUTING,
            replay: { action: 'updateClient', args: { id, input, version } },
          },
        },
        async () => {
          const latest = await requireClient(id);
          const next = await normalizeClient(input, { clientId: id });
          await assertClosedMonthsKept(latest, next); // um mês pode ter fechado depois do pedido (DA-47)
          await store.saveClient({ id, ...next, version: version + 1 }, version);
          return { before, after, result: { id } };
        },
      );
    },

    /** Contatos (dado pessoal): substitui a lista inteira; pela fila; e-mails mascarados na leitura da trilha. */
    async setContacts(identity, id, list, correlationId, { approval } = {}) {
      await authorizer.ensure(identity, CONTACTS, 'edit');
      const client = await requireClient(id);
      const contacts = normalizeContacts(list);
      const current = await store.getContacts(id);
      const show = (items) => ({
        Contatos:
          ordered(items, (c) => c.email)
            .map((c) => `${c.nome} <${c.email}>`)
            .join('; ') || '—',
      });
      if (JSON.stringify(show(current)) === JSON.stringify(show(contacts))) return { unchanged: true };
      return write(
        identity,
        {
          module: MODULE,
          operation: 'update',
          entityType: 'client-contacts',
          entityId: id,
          correlationId,
          approval,
          sensitiveFields: ['Contatos'],
          proposal: {
            label: `Contatos do cliente ${client.shortName}`,
            lockKey: `client-contacts:${id}`,
            before: show(current),
            after: show(contacts),
            routing: ROUTING,
            replay: { action: 'setContacts', args: { id, contatos: contacts } },
          },
        },
        async () => {
          await store.setContacts(id, contacts);
          return { before: show(current), after: show(contacts), result: { id } };
        },
      );
    },

    /** Para as listas de escolha (parâmetros, ajustes, distribuições): clientes ativos, por nome. */
    async clientOptions(identity) {
      await authorizer.ensure(identity, MODULE, 'view');
      return (await store.listClients())
        .filter((client) => client.active)
        .map((client) => ({ id: client.id, shortName: client.shortName }))
        .sort((a, b) => a.shortName.localeCompare(b.shortName, 'pt-BR'));
    },

    /** Exportação CSV da lista (mesmos filtros e ordem, sem paginar), para quem tem "Clientes × exportar". */
    async exportClients(identity, entries, { now = new Date() } = {}) {
      await authorizer.ensure(identity, MODULE, 'export');
      const rows = await clientRows();
      const columns = CLIENT_GRID.columns;
      const query = parseGridQuery(entries, columns, { defaultSort: CLIENT_GRID.defaultSort, paged: false });
      const total = countMatching(rows, query);
      if (total > CSV_MAX_ROWS) throw new ExportTooLargeError(total, CSV_MAX_ROWS);
      const page = pageOf(rows, { ...query, fields: columns.map((column) => column.field), offset: 0, limit: total });
      return {
        fileName: csvFileName(CLIENT_GRID.id, now),
        total,
        async *chunks() {
          yield csvHeader(columns);
          yield page.map((row) => csvRow(projectRow(row, columns), columns)).join('');
        },
      };
    },

    /** Para os cálculos e a importação (E2+): o id do cliente de um nome de planilha, ou null. */
    async resolveAlias(origem, texto) {
      return (await store.findAlias(origem, typeof texto === 'string' ? texto.normalize('NFC').trim() : ''))?.clientId ?? null;
    },
  });
}

/** Executor da fila: reaplica a ação aprovada como quem pediu. */
export const registryExecutor = (service) => (request, approval) => {
  const identity = { userId: request.requestedBy, login: request.requestedByLogin };
  const { action, args } = request.replay;
  const options = { approval };
  if (action === 'createGroup') return service.createGroup(identity, args, request.correlationId, options);
  if (action === 'updateGroup') return service.updateGroup(identity, args.id, args.input, args.version, request.correlationId, options);
  if (action === 'createClient') return service.createClient(identity, args.input, request.correlationId, options);
  if (action === 'updateClient') return service.updateClient(identity, args.id, args.input, args.version, request.correlationId, options);
  if (action === 'setContacts') return service.setContacts(identity, args.id, args.contatos, request.correlationId, options);
  throw new TypeError(`Ação desconhecida na fila: ${action}`);
};
