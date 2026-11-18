// Mês de competência com estado POR RATEIO (plano 2.4; DA-32) e os ajustes manuais (prompt, item 5; DA-42).
//   ABERTO → EM_CONFERENCIA (direto, trilha) → FECHADO (pedido na fila; o gestor aprova, DA-41; recusado com ERRO na conferência)
//   EM_CONFERENCIA → ABERTO ("voltar para lançamento", com motivo)
// Mês FECHADO é definitivo (DA-69, decisão do Tadeu): não reabre. O erro achado depois vira ajuste no mês seguinte, com a
// referência ao mês original. assertWritable é a porta que todo lançamento e ajuste usa (409). A conferência é porta injetada: na
// E1 não há sinais (entram na E6), mas o fechamento já respeita "erro bloqueia".
import { randomUUID } from 'node:crypto';
import { applyChange } from '../shared/apply-change.js';
import { NotFoundError, StateConflictError, ValidationError } from '../shared/errors.js';
import { isMonth, monthLabel, nextMonth } from '../shared/vigencia.js';
import { RATEIO_KEYS, isRateio, rateioLabel } from '../shared/rateios.js';
import { centsToDecimal, fromDecimal, toCents } from '../money/rational.js';
import { formatarNumeroPtBr, lerNumeroPtBr } from '../../../shared/numero-ptbr.js';

const MODULE = 'competences';
const ADJUSTMENTS = 'adjustments';
const ROUTING = Object.freeze({ steps: [Object.freeze({ kind: 'competencia' })] });

export const STATES = Object.freeze({ ABERTO: 'Aberto', EM_CONFERENCIA: 'Em conferência', FECHADO: 'Fechado' });
export const ADJUSTMENT_TYPES = Object.freeze({
  VALOR: 'Valor (R$)',
  KWH_EXIBICAO: 'kWh de exibição (não muda o valor)',
});

const reasonOf = (value, field, emptyMessage) => {
  const text = typeof value === 'string' ? value.normalize('NFC').trim() : '';
  if (text === '') throw new ValidationError('reason-required', emptyMessage, { field });
  if (text.length > 500) throw new ValidationError('too-long', 'O texto pode ter até 500 caracteres.', { field });
  return text;
};

/** Rateios FECHADOS, por mês (para o cadastro do cliente: DA-47). */
export async function listClosedMonths(store) {
  return (await store.list()).flatMap((c) =>
    c.rateios.filter((r) => r.estado === 'FECHADO').map((r) => ({ mes: c.mes, rateio: r.rateio })),
  );
}

/** Sem conferência configurada (E1): nenhum sinal. A E6 injeta os sinais reais (nível ERRO bloqueia o fechamento). */
export const NO_CONFERENCE = Object.freeze({ errorsOf: async () => [] });

/**
 * @param {{ store: object, clients: { getClient(id: string): Promise<object|null> }, authorizer: object, gate: object,
 *           audit: object, transaction?: Function, newId?: () => string, clock?: () => Date,
 *           conference?: { errorsOf(month: string, rateio: string): Promise<string[]> },
 *           pendingByLock?: (lockKey: string) => Promise<object|null> }} deps
 *   pendingByLock: o pedido pendente da fila com essa trava (a composição liga à fila; sem ela, nenhum).
 */
/** Campo do pedido de fechamento com quem lançou ou ajustou o mês (revisão técnica de 07/11/2026, 2.1). */
export const AUTHORS_FIELD = 'Quem lançou ou ajustou o mês (quem decide não deveria ser um deles)';

export function createCompetencesService({
  store,
  clients,
  authorizer,
  gate,
  audit,
  transaction = (work) => work(),
  newId = randomUUID,
  clock = () => new Date(),
  conference = NO_CONFERENCE,
  pendingByLock = async () => null,
  monthAuthors = null,
}) {
  const write = (identity, change, persist) =>
    applyChange({ gate, audit, transaction }, { actorUserId: identity.userId, actorLogin: identity.login, ...change }, persist);
  /** Ganchos do fechamento por rateio (ex.: a foto do G3), registrados pela composição: evitam a dependência circular. */
  let conferencePanel = conference; // E6: o painel registra-se depois (registerConference), como os ganchos do fechamento
  const closeHooks = new Map();
  const closeGuards = new Map(); // rateio → trava do fechamento (QA da E4, defeito 1): 409 ou o resumo para o gestor
  // QA da E6 (parte 2): por rateio, os tipos de ajuste que o cálculo usa (o kWh de exibição só no G1+G2, DA-22, e no G3, C1 da E9.1) e, quando
  // houver, os clientes que participam no mês (o gerador: a divisão vigente). Sem registro: só "Valor (R$)", qualquer cliente.
  const adjustmentPolicies = new Map();
  /** DA-69: os meses FECHADOS do rateio antes de month, do mais novo ao mais antigo (os que um ajuste pode corrigir). */
  async function closedBefore(month, rateio) {
    return (await store.list())
      .filter((c) => c.mes < month && c.rateios.some((r) => r.rateio === rateio && r.estado === 'FECHADO'))
      .map((c) => c.mes)
      .sort((a, b) => b.localeCompare(a));
  }

  async function adjustmentOptions(month, rateio) {
    const policy = adjustmentPolicies.get(rateio);
    return {
      tipos: policy?.tipos ?? ['VALOR'],
      clientes: policy?.clientsOf ? await policy.clientsOf(month) : null,
      mesesReferencia: await closedBefore(month, rateio),
    };
  }

  /** Gravação direta com trilha (transições que não precisam de segunda pessoa; ajustes com a exceção DA-42 marcada). */
  const direct = (identity, { entityType, entityId, operation, before, after, correlationId, context = {} }, persist) =>
    transaction(async () => {
      const result = await persist();
      await audit.record({
        actorUserId: identity.userId,
        operation,
        entityType,
        entityId,
        before,
        after,
        correlationId,
        context: { actorLogin: identity.login, ...context },
      });
      return result;
    });

  async function requireRateio(month, rateio) {
    if (!isMonth(month)) throw new ValidationError('invalid-month', 'Mês inválido (AAAA-MM).', { field: 'mes' });
    if (!isRateio(rateio)) throw new ValidationError('invalid-rateio', 'Rateio inválido.', { field: 'rateio' });
    const competence = await store.getByMonth(month);
    const entry = competence?.rateios.find((r) => r.rateio === rateio);
    if (!entry) throw new NotFoundError();
    return { competence, entry };
  }

  const stateSnapshot = (month, rateio, state) => ({
    Competência: monthLabel(month),
    Rateio: rateioLabel(rateio),
    Situação: STATES[state],
  });

  /** Trocar o estado de um rateio (com versão otimista); `expected` = o estado que precisa estar agora. */
  async function moveTo(entry, expected, next) {
    if (entry.estado !== expected) {
      throw new StateConflictError('wrong-state', `O rateio está "${STATES[entry.estado]}": a ação não vale nesse estado.`);
    }

    await store.updateState(entry.id, next, entry.version);
  }

  /**
   * Revisão da DA-42 (achado A2): com o fechamento pedido, os ajustes ficam congelados até a decisão. Sem isso o gestor
   * aprovaria uma lista de ajustes diferente da que viu no pedido.
   */
  async function assertNoPendingClose(month, rateio) {
    const pending = await pendingByLock(`competence:${month}:${rateio}`);
    if (pending) {
      throw new StateConflictError(
        'pending-close',
        `${rateioLabel(rateio)} de ${monthLabel(month)} tem um pedido esperando aprovação: aguarde a decisão (ou peça para recusar) antes de mudar os ajustes ou voltar para lançamento.`,
      );
    }
  }

  /** Os ajustes que valem, como o gestor os vê no pedido de fechamento. */
  async function adjustmentsText(entry) {
    const listed = [];
    for (const adjustment of (await store.listAdjustments(entry.id)).filter((a) => !a.excluidoEm)) {
      const view = await adjustmentView(adjustment);
      const reference = adjustment.mesReferencia ? ` (corrige ${monthLabel(adjustment.mesReferencia)})` : '';
      listed.push(`${view.cliente}: ${view.valorTexto} — ${adjustment.justificativa}${reference}`);
    }

    return listed.join('; ') || 'Nenhum';
  }

  async function adjustmentView(adjustment) {
    const client = await clients.getClient(adjustment.clienteId);
    return {
      ...adjustment,
      cliente: client?.shortName ?? '(cliente removido)',
      valorTexto:
        adjustment.tipo === 'VALOR'
          ? `R$ ${formatarNumeroPtBr(centsToDecimal(BigInt(adjustment.valorCentavos)), { casas: 2 })}`
          : `${formatarNumeroPtBr(adjustment.kwh)} kWh`,
    };
  }

  const service = Object.freeze({
    /** Meses, do mais novo ao mais antigo, com o estado de cada rateio. */
    async list(identity) {
      await authorizer.ensure(identity, MODULE, 'view');
      return {
        items: (await store.list()).sort((a, b) => b.mes.localeCompare(a.mes)),
        canEdit: await authorizer.can(identity, MODULE, 'edit'),
      };
    },

    /** Um mês: estados e ajustes de cada rateio (ajustes só para quem tem "Ajustes × ver"). */
    async get(identity, month) {
      await authorizer.ensure(identity, MODULE, 'view');
      if (!isMonth(month)) throw new ValidationError('invalid-month', 'Mês inválido (AAAA-MM).', { field: 'mes' });
      const competence = await store.getByMonth(month);
      if (!competence) throw new NotFoundError();
      const seesAdjustments = await authorizer.can(identity, ADJUSTMENTS, 'view');
      const rateios = [];
      for (const entry of [...competence.rateios].sort((a, b) => RATEIO_KEYS.indexOf(a.rateio) - RATEIO_KEYS.indexOf(b.rateio))) {
        const adjustments = seesAdjustments ? await store.listAdjustments(entry.id) : null;
        const views = [];
        for (const adjustment of adjustments ?? []) views.push(await adjustmentView(adjustment));
        rateios.push({ ...entry, ajustes: adjustments ? views : null, opcoesAjuste: await adjustmentOptions(month, entry.rateio) });
      }

      return {
        competence: { ...competence, rateios },
        canEdit: await authorizer.can(identity, MODULE, 'edit'),
        canAdjust: await authorizer.can(identity, ADJUSTMENTS, 'create'),
      };
    },

    /** Abre o mês: a competência e os 5 rateios em ABERTO. Só o primeiro mês ou o seguinte ao último aberto. */
    async open(identity, month, correlationId) {
      await authorizer.ensure(identity, MODULE, 'edit');
      if (!isMonth(month)) throw new ValidationError('invalid-month', 'Informe o mês (AAAA-MM).', { field: 'mes' });
      const existing = await store.list();
      if (existing.some((c) => c.mes === month))
        throw new ValidationError('already-open', `A competência ${monthLabel(month)} já existe.`, { field: 'mes' });
      const latest = existing
        .map((c) => c.mes)
        .sort()
        .at(-1);
      if (latest && month !== nextMonth(latest)) {
        throw new ValidationError('not-next-month', `Abra os meses em ordem: o próximo é ${monthLabel(nextMonth(latest))}.`, {
          field: 'mes',
        });
      }

      const competence = {
        id: newId(),
        mes: month,
        criadoEm: clock().toISOString(),
        rateios: RATEIO_KEYS.map((rateio) => ({ id: newId(), rateio, estado: 'ABERTO', version: 1 })),
      };
      return direct(
        identity,
        {
          entityType: 'competence',
          entityId: month,
          operation: 'create',
          before: null,
          after: { Competência: monthLabel(month), Rateios: RATEIO_KEYS.map(rateioLabel).join(', '), Situação: STATES.ABERTO },
          correlationId,
        },
        async () => {
          await store.insert(competence);
          return { id: competence.id, mes: month };
        },
      );
    },

    /** ABERTO → EM CONFERÊNCIA. */
    async sendToReview(identity, month, rateio, correlationId) {
      await authorizer.ensure(identity, MODULE, 'edit');
      const { entry } = await requireRateio(month, rateio);
      return direct(
        identity,
        {
          entityType: 'competence-rateio',
          entityId: `${month}:${rateio}`,
          operation: 'update',
          before: stateSnapshot(month, rateio, entry.estado),
          after: stateSnapshot(month, rateio, 'EM_CONFERENCIA'),
          correlationId,
        },
        async () => {
          await moveTo(entry, 'ABERTO', 'EM_CONFERENCIA');
          return { estado: 'EM_CONFERENCIA' };
        },
      );
    },

    /** EM CONFERÊNCIA → ABERTO ("voltar para lançamento"), com motivo. */
    async backToOpen(identity, month, rateio, reason, correlationId) {
      await authorizer.ensure(identity, MODULE, 'edit');
      const { entry } = await requireRateio(month, rateio);
      const text = reasonOf(reason, 'motivo', 'Informe por que o rateio volta para lançamento.');
      await assertNoPendingClose(month, rateio);
      return direct(
        identity,
        {
          entityType: 'competence-rateio',
          entityId: `${month}:${rateio}`,
          operation: 'update',
          before: stateSnapshot(month, rateio, entry.estado),
          after: { ...stateSnapshot(month, rateio, 'ABERTO'), Motivo: text },
          correlationId,
        },
        async () => {
          await moveTo(entry, 'EM_CONFERENCIA', 'ABERTO');
          return { estado: 'ABERTO' };
        },
      );
    },

    /** EM CONFERÊNCIA → FECHADO: pedido na fila; recusado se a conferência tiver ERRO (agora e de novo ao aprovar). */
    async requestClose(identity, month, rateio, correlationId, { approval, adjustmentsSeen, confirmEmpty = false } = {}) {
      await authorizer.ensure(identity, MODULE, 'edit');
      const { entry } = await requireRateio(month, rateio);
      if (entry.estado !== 'EM_CONFERENCIA') {
        throw new StateConflictError('wrong-state', 'Só fecha um rateio que está "Em conferência".');
      }

      // Na aprovação (adjustmentsSeen vem do pedido), corrigir e recalcular está bloqueado pela pendência: a orientação é recusar
      // o pedido antes (revisão da E5, B7), também para os erros do painel (E6).
      const onApproval = adjustmentsSeen !== undefined;
      const refuseAfterQueue = onApproval
        ? ' Recuse este pedido de fechamento, corrija ou calcule de novo e peça o fechamento outra vez.'
        : '';
      const assertConference = async () => {
        const errors = await conferencePanel.errorsOf(month, rateio);
        if (errors.length > 0) {
          // QA da E6 (parte 2): o ponto final só quando a última mensagem não termina com ele ("antes de fechar..").
          const listed = errors.join(' · ');
          throw new ValidationError(
            'conference-errors',
            `O painel de conferência tem erro: ${listed}${/[.!?]$/.test(listed) ? '' : '.'}${refuseAfterQueue}`,
            {
              field: 'conferencia',
            },
          );
        }
      };
      await assertConference();

      // Sem cálculo, ou com as entradas mudadas depois dele, não fecha (409); o resumo do cálculo vai para o pedido. Na aprovação
      // (adjustmentsSeen vem do pedido), calcular está bloqueado pela pendência: a orientação é recusar o pedido antes (revisão
      // da E5, B7).
      const guard = async () => {
        try {
          return (await closeGuards.get(rateio)?.(month, { confirmEmpty })) ?? {};
        } catch (error) {
          if (!(error instanceof StateConflictError) || adjustmentsSeen === undefined) throw error;
          throw new StateConflictError(
            error.code,
            `${error.message} Recuse este pedido de fechamento, corrija ou calcule de novo e peça o fechamento outra vez.`,
          );
        }
      };
      const summary = await guard();
      const before = stateSnapshot(month, rateio, 'EM_CONFERENCIA');
      // O gestor vê no pedido todos os ajustes do mês (DA-42: a revisão dos ajustes é o fechamento).
      const after = { ...stateSnapshot(month, rateio, 'FECHADO'), ...summary, 'Ajustes do mês': await adjustmentsText(entry) };
      // Revisão técnica de 07/11/2026 (2.1): quem lançou ou ajustou o mês vai no pedido, para quem decide ver se é autor (SINAL,
      // não recusa: recusar depende da resposta do negócio sobre o gestor lançar — DA-78).
      if (monthAuthors) {
        const adjustmentAuthors = (await store.listAdjustments(entry.id)).filter((a) => !a.excluidoEm).map((a) => a.criadoPor);
        const authors = await monthAuthors(month, rateio, adjustmentAuthors.filter(Boolean));
        after[AUTHORS_FIELD] = authors.length > 0 ? authors.join(', ') : 'Ninguém registrado';
      }
      return write(
        identity,
        {
          module: MODULE,
          operation: 'update',
          entityType: 'competence-rateio',
          entityId: `${month}:${rateio}`,
          correlationId,
          approval,
          proposal: {
            label: `Fechar ${rateioLabel(rateio)} de ${monthLabel(month)}`,
            lockKey: `competence:${month}:${rateio}`,
            before,
            after,
            routing: ROUTING,
            // A lista que o gestor vê no pedido vai junto: ao aprovar, o fechamento só vale para ela (achado A2).
            replay: { action: 'requestClose', args: { month, rateio, ajustes: after['Ajustes do mês'], confirmEmpty } },
          },
        },
        async () => {
          const { entry: current } = await requireRateio(month, rateio);
          await assertConference();

          // O gestor decide sobre a lista que viu: se os ajustes mudaram depois do pedido, recusa (achado A2).
          if (adjustmentsSeen !== undefined && (await adjustmentsText(current)) !== adjustmentsSeen) {
            throw new StateConflictError(
              'adjustments-changed',
              'Os ajustes do mês mudaram depois do pedido de fechamento: recuse este pedido e peça o fechamento de novo.',
            );
          }

          // De novo ao aprovar: as entradas podem ter mudado depois do pedido (QA da E4, defeito 1).
          await guard();

          await moveTo(current, 'EM_CONFERENCIA', 'FECHADO');
          // DA-49: a foto do que o cálculo usou, na MESMA transação do fechamento (o rateio registra o gancho).
          await closeHooks.get(rateio)?.(month, { userId: identity.userId });
          return { before, after, result: { estado: 'FECHADO' } };
        },
      );
    },

    /** Porta para todo lançamento e ajuste (E1+): o rateio do mês existe e NÃO está fechado. */
    async assertWritable(month, rateio) {
      const { entry } = await requireRateio(month, rateio);
      if (entry.estado === 'FECHADO') {
        throw new StateConflictError(
          'closed',
          `${rateioLabel(rateio)} de ${monthLabel(month)} está fechado e não reabre (DA-69): corrija com um ajuste no mês seguinte.`,
        );
      }

      await assertNoPendingClose(month, rateio);

      return entry;
    },

    /** E6: o estado do rateio no mês (ABERTO, EM_CONFERENCIA, FECHADO), ou null se o mês não foi aberto. */
    async stateOf(month, rateio) {
      const competence = await store.getByMonth(month);
      return competence?.rateios.find((r) => r.rateio === rateio)?.estado ?? null;
    },

    /** Para os parâmetros: o primeiro mês ≥ month com algum dos rateios fechado, ou null. */
    async closedFrom(month, rateios) {
      return (
        (await store.list())
          .filter((c) => c.mes >= month && c.rateios.some((r) => rateios.includes(r.rateio) && r.estado === 'FECHADO'))
          .map((c) => c.mes)
          .sort()[0] ?? null
      );
    },

    /** Composição (E6): o painel de conferência; os sinais ERRO dele bloqueiam o pedido e a aprovação do fechamento. */
    registerConference(panel) {
      conferencePanel = panel;
    },

    /** Composição: o rateio registra o que fazer na transação do fechamento aprovado (DA-49: a foto). */
    registerCloseHook(rateio, hook) {
      closeHooks.set(rateio, hook);
    },

    /** Composição: os tipos de ajuste do rateio e os clientes que podem receber ajuste no mês (clientsOf → ids). */
    registerAdjustmentPolicy(rateio, policy) {
      adjustmentPolicies.set(rateio, policy);
    },

    /** Revisão de 07/11/2026 (1.2): o cálculo do rateio usa ajuste? (não, no ABL até a DA-74) — para o Excel e o painel. */
    adjustmentsApply(rateio) {
      return (adjustmentPolicies.get(rateio)?.tipos ?? ['VALOR']).length > 0;
    },

    /** Composição: a trava do fechamento do rateio — lança 409 ou devolve o resumo que o gestor vê no pedido. */
    registerCloseGuard(rateio, guard) {
      closeGuards.set(rateio, guard);
    },

    /** Para os cálculos: os ajustes ATIVOS (não excluídos) do rateio no mês. */
    async adjustmentsAt(month, rateio) {
      const { entry } = await requireRateio(month, rateio);
      return (await store.listAdjustments(entry.id))
        .filter((a) => !a.excluidoEm)
        .sort((a, b) => a.criadoEm.localeCompare(b.criadoEm) || a.id.localeCompare(b.id)); // ordem estável (revisão da E3)
    },

    /** Para os cadastros com vigência (DA-49): o último mês com o rateio FECHADO, ou null. */
    async lastClosed(rateio) {
      return (
        (await store.list())
          .filter((c) => c.rateios.some((r) => r.rateio === rateio && r.estado === 'FECHADO'))
          .map((c) => c.mes)
          .sort()
          .at(-1) ?? null
      );
    },

    /** Ajuste manual (DA-42): justificativa obrigatória, trilha; só com o rateio aberto ou em conferência. */
    async addAdjustment(identity, input, correlationId) {
      await authorizer.ensure(identity, ADJUSTMENTS, 'create');
      const month = input?.mes;
      const rateio = input?.rateio;
      const entry = await service.assertWritable(month, rateio);
      // Revisão de 07/11/2026 (1.2): um rateio cujo cálculo não usa ajuste (o ABL, até a DA-74) recusa o lançamento, em vez de
      // aceitar um ajuste que seria aprovado e nunca entraria no valor cobrado.
      if ((await adjustmentOptions(month, rateio)).tipos.length === 0) {
        throw new ValidationError(
          'adjustments-not-applicable',
          `${rateioLabel(rateio)}: este rateio não aceita ajuste (o valor de cada cliente sai do lançamento). Corrija o lançamento.`,
          { field: 'rateio' },
        );
      }
      const client = typeof input?.cliente === 'string' ? await clients.getClient(input.cliente) : null;
      if (!client) throw new ValidationError('invalid-client', 'Escolha o cliente do ajuste.', { field: 'cliente' });
      if (!Object.hasOwn(ADJUSTMENT_TYPES, input?.tipo))
        throw new ValidationError('invalid-type', 'Escolha o tipo do ajuste.', { field: 'tipo' });
      const options = await adjustmentOptions(month, rateio);
      if (!options.tipos.includes(input.tipo)) {
        throw new ValidationError('invalid-type', `${rateioLabel(rateio)}: este tipo de ajuste não vale para o rateio.`, { field: 'tipo' });
      }

      if (options.clientes && !options.clientes.includes(client.id)) {
        throw new ValidationError('client-not-in-rateio', `${client.shortName} não participa do ${rateioLabel(rateio)} neste mês.`, {
          field: 'cliente',
        });
      }
      let valorCentavos = null;
      let kwh = null;
      if (input.tipo === 'VALOR') {
        const parsed = lerNumeroPtBr(input?.valor, { tipo: 'reais', negativo: true });
        if (!parsed.ok) throw new ValidationError('invalid-value', `Valor: ${parsed.erro}`, { field: 'valor' });
        valorCentavos = toCents(fromDecimal(parsed.valor));
        if (valorCentavos === 0n) throw new ValidationError('zero-value', 'O ajuste não pode ser zero.', { field: 'valor' });
      } else {
        const parsed = lerNumeroPtBr(input?.valor, { tipo: 'kwh', negativo: false });
        if (!parsed.ok) throw new ValidationError('invalid-value', `kWh: ${parsed.erro}`, { field: 'valor' });
        kwh = parsed.valor;
      }

      const reason = reasonOf(input?.justificativa, 'justificativa', 'Informe a justificativa do ajuste.');
      // DA-69: o erro de um mês fechado se corrige aqui, com a referência a ele (opcional; só um mês fechado anterior).
      const reference =
        input?.mesReferencia === undefined || input?.mesReferencia === null || input?.mesReferencia === '' ? null : input.mesReferencia;
      if (reference !== null && !options.mesesReferencia.includes(reference)) {
        throw new ValidationError(
          'invalid-reference',
          `Escolha um mês fechado do ${rateioLabel(rateio)} anterior a ${monthLabel(month)}.`,
          {
            field: 'mesReferencia',
          },
        );
      }

      const adjustment = {
        id: newId(),
        competenciaRateioId: entry.id,
        clienteId: client.id,
        tipo: input.tipo,
        valorCentavos: valorCentavos === null ? null : valorCentavos.toString(),
        kwh,
        justificativa: reason,
        mesReferencia: reference,
        mostrar: input?.mostrar === true,
        criadoPor: identity.userId,
        criadoEm: clock().toISOString(),
        excluidoPor: null,
        excluidoEm: null,
        motivoExclusao: null,
      };
      const view = await adjustmentView(adjustment);
      return direct(
        identity,
        {
          entityType: 'adjustment',
          entityId: adjustment.id,
          operation: 'create',
          before: null,
          after: {
            Competência: monthLabel(month),
            Rateio: rateioLabel(rateio),
            Cliente: client.shortName,
            Tipo: ADJUSTMENT_TYPES[adjustment.tipo],
            Valor: view.valorTexto,
            Justificativa: reason,
            ...(reference ? { 'Corrige o mês': monthLabel(reference) } : {}),
            'Mostrar no demonstrativo': adjustment.mostrar ? 'Sim' : 'Não',
          },
          correlationId,
          context: { exception: 'DA-42' },
        },
        async () => {
          await service.assertWritable(month, rateio); // de novo na transação: o mês não pode ter fechado no meio
          await store.insertAdjustment(adjustment);
          return { id: adjustment.id };
        },
      );
    },

    /** Excluir = marcar com motivo (nunca apagar); só com o rateio aberto ou em conferência. */
    async removeAdjustment(identity, id, reason, correlationId) {
      await authorizer.ensure(identity, ADJUSTMENTS, 'create');
      const adjustment = typeof id === 'string' ? await store.getAdjustment(id) : null;
      if (!adjustment) throw new NotFoundError();
      if (adjustment.excluidoEm) throw new StateConflictError('already-removed', 'Este ajuste já foi excluído.');
      const owner = await store.getRateioById(adjustment.competenciaRateioId);
      await service.assertWritable(owner.mes, owner.rateio);
      const text = reasonOf(reason, 'motivo', 'Informe o motivo da exclusão do ajuste.');
      const view = await adjustmentView(adjustment);
      return direct(
        identity,
        {
          entityType: 'adjustment',
          entityId: id,
          operation: 'update',
          before: { Cliente: view.cliente, Valor: view.valorTexto, Situação: 'Ativo' },
          after: { Cliente: view.cliente, Valor: view.valorTexto, Situação: 'Excluído', 'Motivo da exclusão': text },
          correlationId,
          context: { exception: 'DA-42' },
        },
        async () => {
          await service.assertWritable(owner.mes, owner.rateio);
          await store.markAdjustmentRemoved(id, { excluidoPor: identity.userId, excluidoEm: clock().toISOString(), motivoExclusao: text });
          return { id };
        },
      );
    },
  });
  return service;
}

/** Executor da fila: o fechamento aprovado, como quem pediu. */
export const competencesExecutor = (service) => (request, approval) => {
  const identity = { userId: request.requestedBy, login: request.requestedByLogin };
  const { action, args } = request.replay;
  const options = { approval };
  if (action === 'requestClose') {
    // Pedido anterior a esta regra (sem a lista) recebe "" e é recusado: o gestor pede de novo e vê a lista.
    return service.requestClose(identity, args.month, args.rateio, request.correlationId, {
      ...options,
      adjustmentsSeen: args.ajustes ?? '',
      confirmEmpty: args.confirmEmpty === true,
    });
  }

  // Pedido de reabertura que ficou na fila antes da DA-69: não executa (o mês fechado não reabre).
  if (action === 'requestReopen') {
    throw new StateConflictError('reopen-removed', 'A reabertura do mês foi retirada (DA-69): recuse este pedido.');
  }

  throw new TypeError(`Ação desconhecida na fila: ${action}`);
};
