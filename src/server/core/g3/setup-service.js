// Cadastros do G3 (docs/planos/e2-energia-g3.md, seção 3; DA-07, DA-13, DA-49): linhas do espelho da fatura ENEL, categorias
// de custo e relógios internos. Toda gravação vira pedido (aprovação de cadastro, DA-41) e vai para a trilha. O cálculo lê o
// PAPEL de cada item (setup-catalog.js), por isso os papéis são únicos entre os itens ativos, mês a mês, e as categorias com
// papel respeitam o "entra em A" do SIGA. Os valores (R$, kWh, leituras) são do mês, não daqui.
// DA-49: cada item tem VIGÊNCIAS, com a regra dos parâmetros (E1 e DA-48). Uma alteração é uma vigência nova que fecha a
// anterior no mês de antes; nada que cubra mês FECHADO do G3 muda; a vigência ainda não usada em mês fechado pode ser
// cancelada. O cálculo lê o cadastro do mês da competência (setupAt), então o cálculo de hoje de um mês fechado usa o que valia nele.
// E3: o mesmo serviço, parametrizado por rateio (RATEIO_SETUP), mantém as categorias do G1+G2 (sem papéis, com a descrição
// para o cliente), com a mesma vigência (DA-47/DA-49) e a mesma fila. E4: o ABL mantém aqui as áreas por cliente e grupo
// (área m² ou % fixo, "marcado por padrão" no lançamento; DA-21) e o modelo do comunicado (18:58-77).
import { randomUUID } from 'node:crypto';
import { applyChange } from '../shared/apply-change.js';
import { ConcurrencyError, NotFoundError, StateConflictError, ValidationError } from '../shared/errors.js';
import { covers, isMonth, monthInSaoPaulo, monthLabel, nextMonth, previousMonth } from '../shared/vigencia.js';
import { PARAMETER_DEFINITIONS } from '../parameters/definitions.js';
import { formatarNumeroPtBr, lerNumeroPtBr } from '../../../shared/numero-ptbr.js';
import { COST_ROLES, G1G2_COST_ROLES, LINE_ROLES, LINE_UNITS, METER_TARGETS, METER_UNITS, SETUP_KINDS } from './setup-catalog.js';

const ROUTING = Object.freeze({ steps: [Object.freeze({ kind: 'cadastro' })] });

/**
 * Cadastros por rateio: o módulo de permissão, o prefixo da trilha e da fila, os tipos de item e os papéis das categorias
 * (null = sem papéis: toda categoria vigente soma no total) e se a categoria tem "entra em A" (só o G3).
 */
export const RATEIO_SETUP = Object.freeze({
  G3: Object.freeze({ module: 'g3-setup', prefix: 'g3', short: 'G3', kinds: SETUP_KINDS, roles: COST_ROLES, entraEmA: true }),
  G1G2: Object.freeze({
    module: 'g1g2-setup',
    prefix: 'g1g2',
    short: 'G1+G2',
    kinds: Object.freeze({ categorias: 'categoria' }),
    roles: G1G2_COST_ROLES, // DA-23: só a manutenção G1/G2
    entraEmA: false,
  }),
  ABL: Object.freeze({
    module: 'abl-setup',
    prefix: 'abl',
    short: 'ABL',
    kinds: Object.freeze({ areas: 'area', modelos: 'modelo' }),
    roles: null,
  }),
});
const VIGENTE = 'VIGENTE';
const CANCELADA = 'CANCELADA';

/** Tabelas de divisão do G3 que um relógio pode usar (ex.: g3.vestiario). */
export const METER_DISTRIBUTIONS = Object.freeze(
  PARAMETER_DEFINITIONS.filter((d) => d.kind === 'distribuicao' && d.rateio === 'G3').map((d) => ({ valor: d.key, rotulo: d.label })),
);

/** Campos de cada tipo (além de nome, ordem e ativo): o que uma vigência guarda e compara. */
const KIND_FIELDS = Object.freeze({
  linha: ['unidade', 'papel'],
  categoria: ['rateio', 'entraEmA', 'papel', 'descricaoCliente'],
  relogio: ['unidade', 'destino', 'clienteId', 'distribuicao'],
  area: ['clienteId', 'grupoId', 'areaM2', 'pctFixo', 'marcadoPorPadrao'],
  modelo: ['texto', 'tipo'],
});

/** NSI-28 (SIGA v39.51): os dois modelos do comunicado do ABL. Vazio no banco = REALIZADO (o de antes). */
export const MODEL_TYPES = Object.freeze({ REALIZADO: 'Serviço realizado', PROGRAMADO: 'Serviço programado (aviso prévio)' });
export const modelTypeOf = (row) => row?.tipo ?? 'REALIZADO';

const KIND_LABELS = Object.freeze({
  linha: 'Linha do espelho ENEL',
  categoria: 'Categoria de custo',
  relogio: 'Relógio',
  area: 'Área ABL (cliente e grupo)',
  modelo: 'Modelo do comunicado',
});
const text = (value) => (typeof value === 'string' ? value.normalize('NFC').trim().replace(/\s+/g, ' ') : '');
const fold = (value) => text(value).toLocaleUpperCase('pt-BR');
const active = (rows) => rows.filter((row) => (row.situacao ?? VIGENTE) === VIGENTE);
const latestOf = (rows) => [...rows].sort((a, b) => b.inicio.localeCompare(a.inicio))[0] ?? null;
/** A vigência alcança algum mês a partir de `month`? */
const reaches = (row, month) => row.fim === null || row.fim === undefined || row.fim >= month;
const fieldsOf = (kind, row) =>
  Object.fromEntries(
    ['nome', 'ordem', 'ativo', ...KIND_FIELDS[kind]].map((key) => [
      key,
      kind === 'modelo' && key === 'tipo' ? (row.tipo ?? 'REALIZADO') : (row[key] ?? null),
    ]),
  );

function readOrder(value) {
  const raw = typeof value === 'number' ? String(value) : text(value);
  if (!/^\d{1,3}$/.test(raw) || Number(raw) < 1) {
    throw new ValidationError('invalid-order', 'Ordem: um número inteiro de 1 a 999.', { field: 'ordem' });
  }

  return Number(raw);
}

const reason = (value, what) => {
  const typed = typeof value === 'string' ? value.normalize('NFC').trim() : '';
  if (typed === '') throw new ValidationError('justification-required', `Informe a justificativa ${what}.`, { field: 'justificativa' });
  if (typed.length > 500) throw new ValidationError('too-long', 'A justificativa pode ter até 500 caracteres.', { field: 'justificativa' });
  return typed;
};

/**
 * @param {{ rateio?: 'G3'|'G1G2', store: object, clients: { getClient(id: string): Promise<object|null> },
 *           competences: { closedFrom(month: string, rateios: string[]): Promise<string|null>, lastClosed(rateio: string): Promise<string|null> },
 *           authorizer: object, gate: object, audit: object, transaction?: Function, newId?: () => string, clock?: () => Date,
 *           postedValue?: (kind: string, itemId: string, month: string) => Promise<{ valor: string|null, quantidade?: string|null }|null> }} deps
 *   postedValue: o lançamento do item no mês (revisão técnica de 07/11/2026, 2.3: o pedido de inativação mostra o valor já
 *   lançado). Sem ele (ABL e testes antigos), o pedido diz que não há lançamento a mostrar.
 */
export function createSetupService({
  rateio = 'G3',
  store,
  clients,
  competences,
  authorizer,
  gate,
  audit,
  transaction = (work) => work(),
  newId = randomUUID,
  clock = () => new Date(),
  postedValue = async () => null,
  // NSI-34 (só o ABL): a regra do Setor Geral automático num mês ({ grupoId, rotulo } ou null).
  setorGeralAt = async () => null,
}) {
  const config = RATEIO_SETUP[rateio];
  if (!config) throw new TypeError(`Rateio sem cadastro: ${rateio}`);
  const { module: MODULE, prefix: PREFIX, short: SHORT } = config;
  const RATEIO = rateio;
  const write = (identity, change, persist) =>
    applyChange(
      { gate, audit, transaction },
      { actorUserId: identity.userId, actorLogin: identity.login, module: MODULE, ...change },
      persist,
    );

  /**
   * As vigências do tipo SÓ deste rateio: as categorias de todos os rateios moram na mesma tabela (revisão da E3, A1: o
   * cancelamento lia sem filtro e a rota de um rateio cancelava a vigência do outro).
   */
  const listRows = async (kind) => (await store.listVigencias(kind)).filter((row) => kind !== 'categoria' || row.rateio === RATEIO);

  /** Vigências de cada item (só as vigentes, ou todas), agrupadas por item. */
  async function byItem(kind, { all = false } = {}) {
    const rows = await listRows(kind);
    const groups = new Map();
    for (const row of all ? rows : active(rows)) {
      if (!groups.has(row.itemId)) groups.set(row.itemId, []);
      groups.get(row.itemId).push(row);
    }

    return groups;
  }

  /** DA-49: o primeiro mês FECHADO do G3 dentro do período (a vigência já valeu e é imutável), ou null. */
  async function usedInClosedMonth(period) {
    const closed = await competences.closedFrom(period.inicio, [RATEIO]);
    return closed && reaches(period, closed) ? closed : null;
  }

  /** Início de uma vigência nova: depois da vigência atual do item e sem cobrir mês FECHADO do G3 (409). */
  async function assertStart(start, latest) {
    if (!isMonth(start)) throw new ValidationError('invalid-month', 'Informe o mês de início (AAAA-MM).', { field: 'inicio' });
    if (latest && start <= latest.inicio) {
      throw new ValidationError(
        'start-before-latest',
        `A nova vigência precisa começar depois de ${monthLabel(latest.inicio)} (início da vigência atual).`,
        { field: 'inicio' },
      );
    }

    const closed = await competences.closedFrom(start, [RATEIO]);
    if (closed) {
      throw new StateConflictError(
        'closed-month',
        `A competência ${monthLabel(closed)} do ${SHORT} já está fechada: a alteração só pode valer depois dela. Para corrigir aquele mês, use um ajuste no mês seguinte, com a referência a ele (DA-69).`,
        { field: 'inicio' },
      );
    }
  }

  /** Entrada da tela/API → campos canônicos validados, para uma vigência que começa em `start`. */
  async function normalize(kind, input, itemId, start) {
    // Área ABL: o "nome" é o par cliente × grupo (único por mês), montado do cadastro — nunca digitado.
    let areaKey = null;
    if (kind === 'area') {
      const client = typeof input?.cliente === 'string' ? await clients.getClient(input.cliente) : null;
      if (!client) throw new ValidationError('invalid-client', 'Escolha o cliente.', { field: 'cliente' });
      const group = (await clients.listGroups()).find((g) => g.id === input?.grupo);
      if (!group) throw new ValidationError('invalid-group', 'Escolha o grupo.', { field: 'grupo' });
      areaKey = { client, group, nome: `${client.shortName} · ${group.code}` };
    }

    const nome = areaKey ? areaKey.nome : text(input?.nome);
    if (nome === '' || nome.length > 80)
      throw new ValidationError('invalid-name', 'Informe o nome (até 80 caracteres).', { field: 'nome' });
    const base = { nome, ordem: readOrder(input?.ordem ?? (areaKey ? 1 : undefined)), ativo: input?.ativo !== false };
    // Os outros itens no período da vigência nova (de `start` em diante); sem início válido, todas as vigências deles.
    const others = [...(await byItem(kind)).entries()]
      .filter(([id]) => id !== itemId)
      .flatMap(([, rows]) => rows)
      .filter((row) => !isMonth(start) || reaches(row, start));
    // Revisão da E4 (M2): a área é única pelo par (cliente, grupo) — os ids, não o texto (o nome curto pode mudar).
    const clash = areaKey
      ? others.some((row) => row.clienteId === areaKey.client.id && row.grupoId === areaKey.group.id)
      : others.some((row) => fold(row.nome) === fold(nome));
    if (clash) {
      throw new ValidationError(
        'duplicate-name',
        areaKey ? 'Este cliente já tem área neste grupo no período.' : `Já existe ${KIND_LABELS[kind].toLowerCase()} com este nome.`,
        { field: areaKey ? 'cliente' : 'nome' },
      );
    }

    /** Papel único entre os itens ativos em cada mês (o cálculo precisa achar um só). */
    const uniqueRole = (papel, labels) => {
      if (papel === null) return;
      if (!Object.hasOwn(labels, papel)) throw new ValidationError('invalid-role', 'Escolha um papel da lista.', { field: 'papel' });
      const taken = base.ativo && others.find((row) => row.ativo && row.papel === papel);
      if (taken) {
        throw new ValidationError(
          'duplicate-role',
          `"${taken.nome}" já tem este papel no período: só um item ativo pode tê-lo em cada mês.`,
          { field: 'papel' },
        );
      }
    };

    if (kind === 'area') {
      // Área m² ou % fixo, um dos dois (18:300-416; DA-21: % fixo por cliente e grupo, com vigência).
      const hasArea = !(input?.area === undefined || input?.area === null || String(input.area).trim() === '');
      const hasFixed = !(input?.pctFixo === undefined || input?.pctFixo === null || String(input.pctFixo).trim() === '');
      if (hasArea === hasFixed) {
        throw new ValidationError('area-or-fixed', 'Informe a área (m²) ou o % fixo — um dos dois.', {
          field: hasArea ? 'pctFixo' : 'area',
        });
      }

      const parse = (raw, tipo, field, label) => {
        const parsed = lerNumeroPtBr(raw, { tipo, negativo: false });
        if (!parsed.ok) throw new ValidationError('invalid-value', `${label}: ${parsed.erro}`, { field });
        return parsed.valor;
      };
      const areaM2 = hasArea ? parse(input.area, 'kwh', 'area', 'Área (m²)') : null;
      if (areaM2 !== null && Number(areaM2) <= 0) {
        throw new ValidationError('out-of-range', 'Área (m²): maior que zero (revisão da E4, M1).', { field: 'area' });
      }

      // NSI-34: no grupo do Setor Geral automático, a área é a soma dos grupos (só leitura): não se digita m².
      if (areaM2 !== null && isMonth(start)) {
        const rule = await setorGeralAt(start);
        if (rule && rule.grupoId === areaKey.group.id) {
          throw new ValidationError(
            'setor-geral-calculado',
            `A área do Setor Geral é calculada (soma de ${rule.rotulo}) e não se digita. Cadastre a área nos grupos somados ou use o % fixo.`,
            { field: 'area' },
          );
        }
      }

      const pctFixo = hasFixed ? parse(input.pctFixo, 'percentual', 'pctFixo', '% fixo') : null;
      if (pctFixo !== null && (Number(pctFixo) <= 0 || Number(pctFixo) >= 100)) {
        throw new ValidationError('out-of-range', '% fixo: maior que 0 e menor que 100.', { field: 'pctFixo' });
      }

      return {
        ...base,
        clienteId: areaKey.client.id,
        grupoId: areaKey.group.id,
        areaM2,
        pctFixo,
        marcadoPorPadrao: input?.marcadoPorPadrao !== false,
      };
    }

    if (kind === 'modelo') {
      const texto = typeof input?.texto === 'string' ? input.texto.normalize('NFC').trim() : '';
      if (texto === '' || texto.length > 4000) {
        throw new ValidationError('invalid-text', 'Informe o texto do modelo (até 4.000 caracteres).', { field: 'texto' });
      }

      const tipo = input?.tipo === undefined || input?.tipo === null || input?.tipo === '' ? 'REALIZADO' : input.tipo;
      if (!Object.hasOwn(MODEL_TYPES, tipo)) throw new ValidationError('invalid-type', 'Escolha o tipo do modelo.', { field: 'tipo' });
      // Bruno, aprovação da E6 (DA-58): só um modelo do comunicado ativo por vez — NSI-28: um por TIPO (realizado e programado).
      const otherActive = base.ativo && others.find((row) => row.ativo && modelTypeOf(row) === tipo);
      if (otherActive) {
        throw new ValidationError(
          'one-active-model',
          `"${otherActive.nome}" já é o modelo ativo de "${MODEL_TYPES[tipo]}" no período: só um modelo ativo de cada tipo. Inative o outro antes.`,
          { field: 'ativo' },
        );
      }

      return { ...base, texto, tipo };
    }

    if (kind === 'linha') {
      const unidade = typeof input?.unidade === 'string' ? input.unidade : '';
      if (!Object.hasOwn(LINE_UNITS, unidade)) throw new ValidationError('invalid-unit', 'Escolha a unidade.', { field: 'unidade' });
      const papel = input?.papel || null;
      uniqueRole(papel, LINE_ROLES);
      if ((papel === 'KWH_PONTA' || papel === 'KWH_FORA_PONTA') && unidade !== 'kWh') {
        throw new ValidationError('invalid-unit', 'Linha de kWh da tarifa precisa ter a unidade kWh.', { field: 'unidade' });
      }

      return { ...base, unidade, papel };
    }

    if (kind === 'categoria') {
      const descricaoCliente = text(input?.descricaoCliente) || null;
      if (descricaoCliente && descricaoCliente.length > 80) {
        throw new ValidationError('too-long', 'A descrição para o cliente pode ter até 80 caracteres.', { field: 'descricaoCliente' });
      }

      if (!config.entraEmA) {
        // G1+G2: sem "entra em A" — toda categoria vigente soma no total do mês (16:13-14); o único papel é o da manutenção
        // G1/G2 (DA-23), que aplica o % no lançamento.
        const papel = input?.papel || null;
        if (papel && !config.roles)
          throw new ValidationError('invalid-role', 'As categorias deste rateio não têm papel.', { field: 'papel' });
        if (config.roles) uniqueRole(papel, config.roles);
        return { ...base, rateio: RATEIO, entraEmA: false, papel, descricaoCliente };
      }

      const entraEmA = input?.entraEmA === true;
      const papel = input?.papel || null;
      uniqueRole(papel, COST_ROLES);
      if (papel && COST_ROLES[papel].inA !== entraEmA) {
        throw new ValidationError(
          'role-outside-a',
          COST_ROLES[papel].inA
            ? 'Esta categoria entra em A no cálculo do G3 (como no SIGA): marque "entra em A".'
            : 'Esta categoria soma ao custo por fora de A no cálculo do G3 (como no SIGA): desmarque "entra em A".',
          { field: 'entraEmA' },
        );
      }

      return { ...base, rateio: RATEIO, entraEmA, papel, descricaoCliente };
    }

    const unidade = input?.unidade;
    if (!Object.hasOwn(METER_UNITS, unidade ?? '')) throw new ValidationError('invalid-unit', 'Escolha a unidade.', { field: 'unidade' });
    const destino = input?.destino;
    if (!Object.hasOwn(METER_TARGETS, destino ?? ''))
      throw new ValidationError('invalid-target', 'Escolha o destino.', { field: 'destino' });
    let clienteId = null;
    let distribuicao = null;
    if (destino === 'CLIENTE') {
      clienteId = typeof input?.cliente === 'string' ? input.cliente : '';
      if (!(await clients.getClient(clienteId))) throw new ValidationError('invalid-client', 'Escolha o cliente.', { field: 'cliente' });
    } else if (destino === 'DISTRIBUICAO') {
      distribuicao = input?.distribuicao;
      if (!METER_DISTRIBUTIONS.some((d) => d.valor === distribuicao)) {
        throw new ValidationError('invalid-distribution', 'Escolha a tabela de divisão.', { field: 'distribuicao' });
      }
    }

    return { ...base, unidade, destino, clienteId, distribuicao };
  }

  /** Snapshot para a trilha e o pedido (rótulos em português, sem id). */
  async function snapshot(kind, item) {
    if (!item) return null;
    const common = { Nome: item.nome, Ordem: String(item.ordem), Situação: item.ativo ? 'Ativo' : 'Inativo' };
    if (kind === 'linha') return { ...common, Unidade: LINE_UNITS[item.unidade], Papel: item.papel ? LINE_ROLES[item.papel] : '—' };
    if (kind === 'area') {
      return {
        Cliente: (await clients.getClient(item.clienteId))?.shortName ?? '(cliente removido)',
        Grupo: (await clients.listGroups()).find((g) => g.id === item.grupoId)?.code ?? '(grupo removido)',
        ...(item.areaM2 !== null ? { 'Área (m²)': formatarNumeroPtBr(item.areaM2) } : { '% fixo': `${formatarNumeroPtBr(item.pctFixo)}%` }),
        'Marcado por padrão no lançamento': item.marcadoPorPadrao ? 'Sim' : 'Não',
        Situação: common.Situação,
      };
    }

    if (kind === 'modelo') return { ...common, Tipo: MODEL_TYPES[modelTypeOf(item)], Texto: item.texto };
    if (kind === 'categoria') {
      const described = { ...common, 'Descrição para o cliente': item.descricaoCliente ?? '—' };
      if (!config.entraEmA) return config.roles && item.papel ? { ...described, Papel: config.roles[item.papel].label } : described;
      return { ...described, 'Entra em A': item.entraEmA ? 'Sim' : 'Não', Papel: item.papel ? COST_ROLES[item.papel].label : '—' };
    }

    const target =
      item.destino === 'CLIENTE'
        ? `Cliente ${(await clients.getClient(item.clienteId))?.shortName ?? '(cliente removido)'}`
        : item.destino === 'DISTRIBUICAO'
          ? (METER_DISTRIBUTIONS.find((d) => d.valor === item.distribuicao)?.rotulo ?? item.distribuicao)
          : METER_TARGETS.NAO_COBRADO;
    return { ...common, Unidade: METER_UNITS[item.unidade], Destino: target };
  }

  const period = (row) => `${monthLabel(row.inicio)} a ${row.fim ? monthLabel(row.fim) : 'em aberto'}`;

  const kindOf = (type) => {
    const kind = config.kinds[type];
    if (!kind) throw new NotFoundError();
    return kind;
  };

  /** Mês sugerido para a próxima alteração: o seguinte ao último fechado do G3 (ou o mês atual, se for depois). */
  async function suggestedStart() {
    const today = monthInSaoPaulo(clock());
    const closed = await competences.lastClosed(RATEIO);
    return closed && nextMonth(closed) > today ? nextMonth(closed) : today;
  }

  /**
   * Revisão técnica de 07/11/2026 (2.3): na inativação, o que já foi lançado no item do início da inativação até o mês atual
   * (um lançamento que sai do cálculo quando o pedido for aprovado; o painel o mostra como ERRO até regravar ou zerar).
   */
  async function postedSummary(kind, itemId, start) {
    const today = monthInSaoPaulo(clock());
    const parts = [];
    for (let month = start, steps = 0; month <= today && steps < 24; month = nextMonth(month), steps += 1) {
      const row = await postedValue(kind, itemId, month);
      const values = [row?.valor, row?.quantidade].filter((value) => value !== null && value !== undefined);
      if (values.length === 0 || values.every((value) => Number(value) === 0)) continue;
      const shown =
        kind === 'relogio'
          ? `leitura ${formatarNumeroPtBr(row.valor)}`
          : `${row.quantidade !== null && row.quantidade !== undefined ? `${formatarNumeroPtBr(row.quantidade)} · ` : ''}R$ ${formatarNumeroPtBr(row.valor ?? '0', { casas: 2 })}`;
      parts.push(`${monthLabel(month)}: ${shown}`);
    }

    return parts.length > 0 ? parts.join('; ') : 'Nenhum';
  }

  const service = Object.freeze({
    /**
     * Os três cadastros: cada item com a vigência que vale no mês (ou a última, se ainda não começou) e todas as vigências,
     * com `podeCancelar` (DA-49). Ordem de exibição pela vigência mostrada.
     */
    async list(identity, month = monthInSaoPaulo(clock())) {
      await authorizer.ensure(identity, MODULE, 'view');
      if (!isMonth(month)) throw new ValidationError('invalid-month', 'Mês inválido (AAAA-MM).', { field: 'mes' });
      const canEdit = await authorizer.can(identity, MODULE, 'edit');
      const listKind = async (kind) => {
        const items = [];
        for (const [itemId, rows] of await byItem(kind, { all: true })) {
          const live = active(rows);
          const shown = live.find((row) => covers(row, month)) ?? latestOf(live);
          if (!shown) continue; // só vigências canceladas: o item nunca valeu
          const vigencias = [];
          for (const row of [...rows].sort((a, b) => b.inicio.localeCompare(a.inicio) || (a.situacao === CANCELADA ? 1 : -1))) {
            const vigente = (row.situacao ?? VIGENTE) === VIGENTE;
            vigencias.push({ ...row, podeCancelar: canEdit && vigente && !(await usedInClosedMonth(row)) });
          }

          items.push({ ...shown, id: itemId, vigenciaId: shown.id, ultimaVigenciaId: latestOf(live).id, vigencias });
        }

        return items.sort((a, b) => a.ordem - b.ordem || a.nome.localeCompare(b.nome));
      };
      return {
        month,
        linhas: config.kinds.linhas ? await listKind('linha') : [],
        categorias: config.kinds.categorias ? await listKind('categoria') : [],
        relogios: config.kinds.relogios ? await listKind('relogio') : [],
        areas: config.kinds.areas ? await listKind('area') : [],
        modelos: config.kinds.modelos ? await listKind('modelo') : [],
        proximoInicio: await suggestedStart(),
        canEdit,
      };
    },

    /**
     * Cria (sem id) ou altera (com o id do item e a última vigência lida) um item: vigência nova a partir de `input.inicio`,
     * pedido na fila. A anterior é fechada no mês de antes.
     */
    async save(identity, type, input, { id = null, version = null } = {}, correlationId, { approval } = {}) {
      await authorizer.ensure(identity, MODULE, 'edit');
      const kind = kindOf(type);
      const rows = id ? ((await byItem(kind)).get(id) ?? []) : [];
      if (id && rows.length === 0) throw new NotFoundError();
      const latest = latestOf(rows);
      if (id && latest.id !== version) throw new ConcurrencyError();
      const start = input?.inicio;
      const item = await normalize(kind, input, id, start);
      if (kind === 'area' && latest && (item.clienteId !== latest.clienteId || item.grupoId !== latest.grupoId)) {
        throw new ValidationError('immutable-key', 'O cliente e o grupo de uma área não mudam: cadastre outra área.', { field: 'cliente' });
      }

      const [before, after] = [await snapshot(kind, latest), await snapshot(kind, item)];
      if (latest && JSON.stringify(fieldsOf(kind, latest)) === JSON.stringify(fieldsOf(kind, item))) return { unchanged: true };
      await assertStart(start, latest);
      const why = reason(input?.justificativa, 'da alteração');
      const itemId = id ?? newId();
      const vigenciaId = newId();
      const shown = (snap, row) => (snap ? { ...snap, Vigência: period(row) } : null);
      const auditBefore = shown(before, latest ?? {});
      const inactivating = Boolean(latest?.ativo) && !item.ativo;
      const auditAfter = {
        ...shown(after, { inicio: start, fim: null }),
        ...(inactivating ? { 'Valor já lançado (sai do cálculo)': await postedSummary(kind, itemId, start) } : {}),
        Justificativa: why,
      };
      return write(
        identity,
        {
          operation: latest ? 'update' : 'create',
          entityType: `${PREFIX}-${kind}`,
          entityId: latest || approval ? itemId : null,
          correlationId,
          approval,
          proposal: {
            label: `${KIND_LABELS[kind]}: ${item.nome}${latest ? '' : ' (novo)'} — a partir de ${monthLabel(start)}`,
            lockKey: latest
              ? `${PREFIX}-${kind}:${id}`
              : kind === 'area'
                ? `${PREFIX}-area-key:${item.clienteId}:${item.grupoId}`
                : `${PREFIX}-${kind}-name:${fold(item.nome)}`,
            before: auditBefore,
            after: auditAfter,
            routing: ROUTING,
            replay: { action: 'save', args: { type, input, id, version } },
          },
        },
        async () => {
          // De novo na transação: a última vigência é a lida, o início continua livre, nome e papel continuam livres.
          const current = id ? latestOf((await byItem(kind)).get(id) ?? []) : null;
          if (id && current?.id !== version) throw new ConcurrencyError();
          await assertStart(start, current);
          const checked = await normalize(kind, input, id, start);
          if (current && reaches(current, start)) await store.closeVigencia(kind, current.id, previousMonth(start));
          await store.insertVigencia(kind, {
            id: vigenciaId,
            itemId,
            ...checked,
            inicio: start,
            fim: null,
            situacao: VIGENTE,
            justificativa: why,
            criadoEm: clock().toISOString(),
          });
          return { before: auditBefore, after: auditAfter, result: { id: itemId, vigencia: vigenciaId } };
        },
      );
    },

    /** DA-49 (regra da DA-48): cancela uma vigência ainda não usada em mês fechado do G3; a anterior volta a cobrir o período. */
    async cancelVigencia(identity, type, { id, justificativa } = {}, correlationId, { approval } = {}) {
      await authorizer.ensure(identity, MODULE, 'edit');
      const kind = kindOf(type);
      const target = (await listRows(kind)).find((row) => row.id === id);
      if (!target) throw new NotFoundError();
      const assertCancelable = async (row) => {
        if ((row.situacao ?? VIGENTE) === CANCELADA) throw new StateConflictError('already-canceled', 'Esta vigência já foi cancelada.');
        const closed = await usedInClosedMonth(row);
        if (closed) {
          throw new StateConflictError(
            'used-in-closed-month',
            `Esta vigência já valeu em ${monthLabel(closed)}, competência fechada do ${SHORT}: ela não muda mais. Para corrigir daqui para frente, lance uma nova vigência a partir do próximo mês aberto.`,
          );
        }
      };
      /**
       * Revisão independente da E2 (M1): a vigência anterior volta a cobrir o período da cancelada; nesse período nenhum outro
       * item pode ter o mesmo nome nem (estando os dois ativos) o mesmo papel — senão o cálculo acharia dois itens no papel.
       */
      const assertReopenFree = (rows, row) => {
        const previous = active(rows).find((other) => other.itemId === row.itemId && other.fim === previousMonth(row.inicio));
        if (!previous) return null;
        const overlaps = (other) => (row.fim === null || row.fim === undefined || other.inicio <= row.fim) && reaches(other, row.inicio);
        const others = active(rows).filter((other) => other.itemId !== row.itemId && overlaps(other));
        const sameName = others.find((other) =>
          kind === 'area'
            ? other.clienteId === previous.clienteId && other.grupoId === previous.grupoId
            : fold(other.nome) === fold(previous.nome),
        );
        const sameRole =
          previous.ativo &&
          (kind === 'modelo'
            ? others.find((other) => other.ativo && modelTypeOf(other) === modelTypeOf(previous))
            : previous.papel && others.find((other) => other.ativo && other.papel === previous.papel));
        if (sameName || sameRole) {
          throw new StateConflictError(
            sameName ? 'duplicate-name' : 'duplicate-role',
            `Cancelar esta vigência faria a anterior ("${previous.nome}", desde ${monthLabel(previous.inicio)}) voltar a valer junto com "${(sameName ?? sameRole).nome}", que tem o mesmo ${sameName ? 'nome' : 'papel'} no período. Ajuste o outro item antes, ou lance uma nova vigência em vez de cancelar.`,
          );
        }

        return previous;
      };
      await assertCancelable(target);
      assertReopenFree(await listRows(kind), target);
      const why = reason(justificativa, 'do cancelamento');
      const before = { ...(await snapshot(kind, target)), Vigência: period(target) };
      const after = { ...before, Situação: 'Vigência cancelada', Justificativa: why };
      return write(
        identity,
        {
          operation: 'update',
          entityType: `${PREFIX}-${kind}`,
          entityId: target.itemId,
          correlationId,
          approval,
          proposal: {
            label: `Cancelar vigência: ${target.nome} (${period(target)})`,
            lockKey: `${PREFIX}-${kind}:${target.itemId}`,
            before,
            after,
            routing: ROUTING,
            replay: { action: 'cancelVigencia', args: { type, id, justificativa } },
          },
        },
        async () => {
          const rows = await listRows(kind);
          const current = rows.find((row) => row.id === id);
          await assertCancelable(current);
          const previous = assertReopenFree(rows, current); // de novo na transação: outro item pode ter mudado no meio
          if (previous) await store.closeVigencia(kind, previous.id, current.fim ?? null);
          await store.cancelVigencia(kind, id, {
            canceladaEm: clock().toISOString(),
            canceladaPor: identity.userId,
            motivoCancelamento: why,
          });
          return { before, after, result: { id } };
        },
      );
    },

    /**
     * O cadastro que vale no mês da competência, só os itens ativos (sem identidade: o cálculo já autorizou). `id` é o do
     * item; `vigenciaId` identifica a versão usada (vai para a foto do fechamento).
     */
    async setupAt(month) {
      if (!isMonth(month)) throw new ValidationError('invalid-month', 'Mês inválido (AAAA-MM).', { field: 'mes' });
      const at = async (kind) =>
        [...(await byItem(kind)).entries()]
          .map(([itemId, rows]) => {
            const row = rows.find((candidate) => covers(candidate, month));
            return row ? { ...row, id: itemId, vigenciaId: row.id } : null;
          })
          .filter((row) => row?.ativo)
          .sort((a, b) => a.ordem - b.ordem || a.nome.localeCompare(b.nome));
      return {
        linhas: config.kinds.linhas ? await at('linha') : [], // o G1+G2 não tem linhas nem relógios
        categorias: config.kinds.categorias ? (await at('categoria')).filter((c) => c.rateio === RATEIO) : [],
        relogios: config.kinds.relogios ? await at('relogio') : [],
        areas: config.kinds.areas ? await at('area') : [],
        modelos: config.kinds.modelos ? await at('modelo') : [],
      };
    },
  });
  return service;
}

/** Cadastros do G3 (E2): o serviço com o rateio G3. */
export const createG3SetupService = (deps) => createSetupService({ ...deps, rateio: 'G3' });

/** Executor da fila: reaplica o cadastro aprovado como quem pediu. */
export const g3SetupExecutor = (service) => (request, approval) => {
  const identity = { userId: request.requestedBy, login: request.requestedByLogin };
  const { action, args } = request.replay;
  if (action === 'save') {
    return service.save(identity, args.type, args.input, { id: args.id, version: args.version }, request.correlationId, { approval });
  }

  if (action === 'cancelVigencia') {
    return service.cancelVigencia(identity, args.type, { id: args.id, justificativa: args.justificativa }, request.correlationId, {
      approval,
    });
  }

  throw new TypeError(`Ação desconhecida na fila: ${action}`);
};
