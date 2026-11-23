// Fila de aprovação (dupla aprovação, K06). Base: PeopleFlow b1, SIMPLIFICADA (ADR 0003): sem gestor de centro de custo,
// procuração, perguntas, devolução, prazo nem escalonamento — nada disso existe no Pulso.
// Uma gravação vira PEDIDO (o portão da fila chama submit); nada muda no dado até o pedido ser aprovado. Aprovar
// reexecuta o MESMO caso de uso (as mesmas validações, de novo) com a referência do pedido, na mesma transação da
// decisão; a trilha registra quem gerou (ator) e quem aprovou. Reprovar exige motivo e não muda nada.
// Quem gerou NUNCA aprova, nem pela API — exceto com a autoaprovação da homologação (E9.4.1, DA-83: `selfApproval`, que o
// servidor recusa em produção), e cada decisão assim fica marcada no pedido e na trilha. Uma pendência por registro: a segunda espera a decisão da primeira.
// Etapas em sequência: cada etapa tem um tipo, e o tipo diz qual permissão decide (STEP_PERMISSIONS).
import { randomUUID } from 'node:crypto';
import { AccessDeniedError, NotFoundError, PendingChangeExistsError, ValidationError } from '../shared/errors.js';
import { caseInsensitiveKey, normalizeText } from '../shared/values.js';
import { TEMPORARY_PASSWORD_WATCH_DAYS } from '../auth/password-policy.js';

/** Permissão que decide cada tipo de etapa. Novas etapas entram com as entregas que as usam. */
export const STEP_PERMISSIONS = Object.freeze({
  access: Object.freeze({ module: 'approvals-access', action: 'approve' }),
  // E1 (DA-41): o gestor decide cadastro, parâmetros e o fechamento do mês.
  cadastro: Object.freeze({ module: 'approvals-registry', action: 'approve' }),
  parametros: Object.freeze({ module: 'approvals-parameters', action: 'approve' }),
  competencia: Object.freeze({ module: 'approvals-competence', action: 'approve' }),
  // E6 (DA-34): a emissão dos demonstrativos e a reemissão também passam pelo gestor (dupla aprovação para emitir).
  emissao: Object.freeze({ module: 'approvals-emission', action: 'approve' }),
});

export const STEP_LABELS = Object.freeze({
  access: 'Aprovação de acesso',
  cadastro: 'Aprovação de cadastro',
  parametros: 'Aprovação de parâmetros',
  competencia: 'Aprovação do fechamento',
  emissao: 'Aprovação da emissão de demonstrativos',
});

export const STATUS_LABELS = Object.freeze({
  pending: 'Pendente',
  approved: 'Aprovada',
  rejected: 'Reprovada',
});

export const MAX_REASON_LENGTH = 500;

/** Índice da etapa atual (a primeira ainda sem decisão), ou -1. */
export const currentStepIndex = (request) => request.steps.findIndex((step) => step.decision === null);

const UNDECIDED = Object.freeze({ decision: null, decidedBy: null, decidedByLogin: null, decidedAt: null });

/**
 * @param {{
 *   store: { insert(request: object): Promise<void>, get(id: string): Promise<object|null>, update(request: object, expectedVersion: number): Promise<void>,
 *            findPendingByLock(lockKey: string): Promise<object|null>, list(filter?: { status?: string, requestedBy?: string }): Promise<object[]> },
 *   users: { loginOf(userId: string): Promise<string|null>, passwordIssuedBy?(userId: string): Promise<string|null>,
 *            issuancesFor?(userId: string): Promise<Array<{ issuedBy: string, issuedAt: string }>> },
 *   authorizer: { can(identity: object, module: string, action: string): Promise<boolean> },
 *   audit: { record(entry: object): Promise<object> }, transaction?: Function, clock?: () => Date, newId?: () => string,
 *   selfApproval?: boolean,
 * }} deps
 */
export function createApprovalService({
  store,
  users,
  authorizer,
  audit,
  transaction = (work) => work(),
  clock = () => new Date(),
  newId = randomUUID,
  // E9.4.1 (DA-83): só a homologação liga (PULSO_HOMOLOG_AUTOAPROVACAO=1; config.js recusa em produção).
  selfApproval = false,
}) {
  const isRequester = (identity, request) => request.requestedBy === identity.userId;

  /** Executores por módulo: reexecutam o caso de uso aprovado. Registrados na composição (evita dependência circular). */
  const executors = new Map();
  /** Ganchos por módulo: conferir antes de aprovar e efeito da reprovação. */
  const hooks = new Map();
  /** Pedidos sendo aplicados agora (o portão só aceita `approval` de um pedido que esta fila está executando). */
  const executing = new Set();

  function resolveSteps(routing) {
    const steps = [];
    for (const wanted of routing?.steps ?? []) {
      if (!Object.hasOwn(STEP_PERMISSIONS, wanted.kind)) throw new TypeError(`Etapa de aprovação desconhecida: ${wanted.kind}`);
      // etapas iguais viram uma só (a mesma pessoa não precisa aprovar duas vezes a mesma coisa)
      if (!steps.some((step) => step.kind === wanted.kind)) {
        steps.push({ kind: wanted.kind, label: wanted.label ?? STEP_LABELS[wanted.kind], ...UNDECIDED });
      }
    }

    if (steps.length === 0) throw new TypeError('Pedido de aprovação sem etapas.');
    return steps;
  }

  const fromStored = (stored) => ({ ...stored, ...stored.payload, payload: undefined });
  const toStored = (request) => {
    const { before, after, replay, steps, result, events, affectedUserId, affectedUserIds, affectedProfileId, ...rest } = request;
    return {
      ...rest,
      payload: {
        before,
        after,
        replay,
        steps,
        result: result ?? null,
        events: events ?? [],
        affectedUserId: affectedUserId ?? null,
        affectedUserIds: affectedUserIds ?? [],
        affectedProfileId: affectedProfileId ?? null,
      },
    };
  };

  const issuancesOf = async (userId) => (users.issuancesFor ? users.issuancesFor(userId) : []);
  const isoMinusDays = (iso, days) => new Date(new Date(iso).getTime() - days * 86_400_000).toISOString();

  /**
   * E9 (revisão de 07/11/2026, 1.1): quem pode ter entrado com o usuário de `userId` — quem gerou uma senha provisória dele
   * dentro da janela [since, until] e, de forma TRANSITIVA, quem gerou a senha de quem gerou (entrando como essa pessoa, dava
   * para gerar a senha seguinte), também dentro da janela.
   */
  async function possibleImpersonators(userId, since, until) {
    const found = new Set();
    const queue = [userId];
    while (queue.length > 0) {
      const current = queue.shift();
      for (const row of await issuancesOf(current)) {
        if (row.issuedAt < since || row.issuedAt > until) continue;
        if (row.issuedBy === userId || found.has(row.issuedBy)) continue;
        found.add(row.issuedBy);
        queue.push(row.issuedBy);
      }
    }

    return found;
  }

  /**
   * Por que esta pessoa não pode decidir este pedido, além de ser quem pediu (revisão independente da E0):
   *   - B1: ela é a pessoa afetada (incluída/tirada de um perfil, inativada/reativada);
   *   - A1: a senha provisória do usuário dela foi gerada por quem pediu — quem gerou viu a senha e poderia aprovar o próprio
   *     pedido entrando com ela. Vale para sempre (quem gerou pode ter feito a troca obrigatória no lugar da pessoa). E9: com o
   *     histórico inteiro (não só o último emissor) e, nos últimos TEMPORARY_PASSWORD_WATCH_DAYS dias, de forma transitiva;
   *   - E9 (revisão de 07/11/2026, 1.1): o SENTIDO INVERSO — a senha provisória de quem pediu foi gerada por quem decide (direta ou
   *     transitivamente) nos TEMPORARY_PASSWORD_WATCH_DAYS dias antes do pedido: quem decide pode ter feito o pedido entrando
   *     com o usuário da outra pessoa.
   */
  async function blockedReason(identity, request) {
    if (request.affectedUserId && request.affectedUserId === identity.userId) {
      return 'Você é a pessoa afetada por este pedido: outra pessoa precisa decidir.';
    }

    // Revisão técnica de 07/11/2026 (2.1): permissões ou situação de um perfil do qual você faz parte.
    // Revisão independente da E9 (5): e quem entrou no perfil DEPOIS do pedido também (a lista gravada é a do momento do pedido).
    const inProfileNow =
      request.affectedProfileId && users.profileIdsOf
        ? (await users.profileIdsOf(identity.userId)).includes(request.affectedProfileId)
        : false;
    if (request.affectedUserIds?.includes(identity.userId) || inProfileNow) {
      return 'Você está no perfil afetado por este pedido: outra pessoa precisa decidir.';
    }

    const now = clock().toISOString();
    const issuer = users.passwordIssuedBy ? await users.passwordIssuedBy(identity.userId) : null;
    const everIssuedByRequester = (await issuancesOf(identity.userId)).some((row) => row.issuedBy === request.requestedBy);
    const deciderImpersonators = await possibleImpersonators(identity.userId, isoMinusDays(now, TEMPORARY_PASSWORD_WATCH_DAYS), now);
    if ((issuer && issuer === request.requestedBy) || everIssuedByRequester || deciderImpersonators.has(request.requestedBy)) {
      return 'A senha provisória do seu usuário foi gerada por quem fez este pedido: outra pessoa precisa decidir.';
    }

    const requestedAt = request.requestedAt ?? now;
    const requesterImpersonators = await possibleImpersonators(
      request.requestedBy,
      isoMinusDays(requestedAt, TEMPORARY_PASSWORD_WATCH_DAYS),
      requestedAt,
    );
    if (requesterImpersonators.has(identity.userId)) {
      return `Você gerou a senha provisória de quem fez este pedido (ou de alguém na cadeia) nos ${TEMPORARY_PASSWORD_WATCH_DAYS} dias antes do pedido: outra pessoa precisa decidir.`;
    }

    return null;
  }

  async function requireRequest(id) {
    const stored = typeof id === 'string' ? await store.get(id) : null;
    if (!stored) throw new NotFoundError();
    return fromStored(stored);
  }

  /**
   * Pode decidir a etapa: tem a permissão da etapa e não é quem gerou. Com a autoaprovação da homologação (DA-83), quem gerou
   * decide as etapas do PRÓPRIO pedido (mesmo sem a permissão de aprovar: é o teste de uma pessoa só); os outros bloqueios
   * (ex.: a pessoa afetada) continuam valendo, e para os demais nada muda.
   */
  async function canDecideStep(identity, request, step) {
    if (!step) return false;
    if (isRequester(identity, request)) return selfApproval && !(await blockedReason(identity, request));
    if (await blockedReason(identity, request)) return false;
    const permission = STEP_PERMISSIONS[step.kind];
    return authorizer.can(identity, permission.module, permission.action);
  }

  async function canDecide(identity, request) {
    if (request.status !== 'pending') return false;
    return canDecideStep(identity, request, request.steps[currentStepIndex(request)]);
  }

  /** Quem pode ver o pedido: quem gerou, quem já decidiu e quem tem a permissão de alguma etapa. Os demais: "não encontrado". */
  async function canSee(identity, request) {
    if (request.requestedBy === identity.userId) return true;
    if (request.steps.some((step) => step.decidedBy === identity.userId)) return true;
    for (const step of request.steps) {
      const permission = STEP_PERMISSIONS[step.kind];
      if (await authorizer.can(identity, permission.module, permission.action)) return true;
    }

    return false;
  }

  const auditSummary = (request) => ({
    module: request.module,
    operation: request.operation,
    label: request.label,
    status: request.status,
    steps: request.steps.map(({ kind, label, decision, decidedByLogin, selfApproval: self }) => ({
      kind,
      label,
      decision,
      decidedByLogin,
      ...(self ? { selfApproval: true } : {}),
    })),
    ...(request.reason ? { reason: request.reason } : {}),
  });

  /** Pedido pendente que esta identidade pode decidir, na versão aberta por ela. */
  async function requireForDecision(identity, id, expectedVersion) {
    if (!identity?.userId) throw new AccessDeniedError();
    const request = await requireRequest(id);
    if (!(await canSee(identity, request))) throw new NotFoundError();
    if (request.status !== 'pending') throw new ValidationError('already-decided', 'Este pedido já foi decidido.');
    if (isRequester(identity, request) && !selfApproval) throw new AccessDeniedError('Quem gerou o pedido não pode aprová-lo.');
    const blocked = await blockedReason(identity, request);
    if (blocked) throw new AccessDeniedError(blocked);
    if (!(await canDecide(identity, request))) throw new AccessDeniedError();
    if (request.version !== expectedVersion) {
      throw new ValidationError('stale-request', 'O pedido mudou desde que você abriu. Recarregue e decida de novo.', { field: 'versao' });
    }

    return request;
  }

  /** Decide a etapa atual. Aprovada a última, aplica a alteração (executor) na mesma transação da decisão. */
  async function decide(identity, id, { version, decision, reason, correlationId }) {
    const request = await requireForDecision(identity, id, version);
    // Revisão da E9.4.1 (M1): sem a autoaprovação (ex.: a produção a partir de uma cópia da homologação), um pedido com
    // etapa autoaprovada não fecha com a aprovação que falta: reprove-o e peça de novo.
    if (decision === 'approve' && !selfApproval && request.steps.some((step) => step.selfApproval === true)) {
      throw new ValidationError(
        'self-approved-step',
        'Este pedido tem uma etapa aprovada pelo próprio solicitante (autoaprovação da homologação). Reprove-o e peça de novo.',
      );
    }

    const text = typeof reason === 'string' ? String(normalizeText(reason)) : '';
    if (decision === 'reject' && text === '') {
      throw new ValidationError('reason-required', 'Informe o motivo da reprovação.', { field: 'motivo' });
    }

    if (text.length > MAX_REASON_LENGTH) {
      throw new ValidationError('too-long', `O motivo pode ter no máximo ${MAX_REASON_LENGTH} caracteres.`, { field: 'motivo' });
    }

    const now = clock().toISOString();
    const login = identity.login ?? (await users.loginOf(identity.userId));
    const index = currentStepIndex(request);
    // DA-83: decisão de quem pediu (autoaprovação da homologação) — marcada na etapa, no evento e na trilha.
    const self = isRequester(identity, request);
    const selfMark = self ? { selfApproval: true } : {};
    const verdict = decision === 'approve' ? 'approved' : 'rejected';
    const steps = request.steps.map((step, position) =>
      position === index
        ? { ...step, decision: verdict, decidedBy: identity.userId, decidedByLogin: login, decidedAt: now, ...selfMark }
        : step,
    );
    const status = decision === 'reject' ? 'rejected' : steps.every((step) => step.decision === 'approved') ? 'approved' : 'pending';
    const after = {
      ...request,
      steps,
      status,
      pendingLock: status === 'pending' ? request.lockKey : null,
      decidedAt: status === 'pending' ? null : now,
      reason: decision === 'reject' ? text : request.reason,
      version: request.version + 1,
      events: [
        ...request.events,
        { type: decision, by: identity.userId, byLogin: login, at: now, step: index, ...(text ? { reason: text } : {}), ...selfMark },
      ],
    };

    return transaction(async () => {
      const hook = hooks.get(request.module) ?? {};
      if (decision === 'approve' && hook.beforeApprove) await hook.beforeApprove(request, identity);
      if (status === 'rejected' && hook.onReject) await hook.onReject(after, identity);
      if (status === 'approved') {
        const approvedBy = [...new Set(steps.map((step) => step.decidedByLogin).filter(Boolean))].join(', ');
        executing.add(request.id);
        try {
          const result = await executors.get(request.module)(request, { requestId: request.id, approvedBy });
          after.result = { entityId: result?.id ?? result?.profile?.id ?? request.entityId ?? null };
        } finally {
          executing.delete(request.id);
        }
      }

      await store.update(toStored(after), request.version);
      await audit.record({
        actorUserId: identity.userId,
        operation: 'update',
        entityType: 'approval-request',
        entityId: request.id,
        before: auditSummary(request),
        after: auditSummary(after),
        correlationId,
        context: { gate: 'approval-queue', ...(login ? { actorLogin: login } : {}), ...selfMark },
      });
      return after;
    });
  }

  return Object.freeze({
    /**
     * Executor de um módulo: `(request, approval) => Promise<any>` — reexecuta o caso de uso como quem gerou, passando
     * `approval` (o portão confere que o pedido está sendo executado por esta fila).
     */
    registerExecutor(module, execute, { beforeApprove, onReject } = {}) {
      executors.set(module, execute);
      hooks.set(module, { beforeApprove, onReject });
    },

    /** O portão só deixa passar `approval` de um pedido que esta fila está aplicando agora. */
    isExecuting: (requestId) => executing.has(requestId),

    /**
     * Grava o pedido (chamado pelo portão da fila). Uma pendência por registro.
     * @returns {Promise<string>} id do pedido
     */
    async submit(request) {
      const { proposal } = request;
      if (!proposal?.lockKey || !proposal.replay?.action || !executors.has(request.module)) {
        // Erro de programação: todo caso de uso que grava declara a proposta, e todo módulo tem executor.
        throw new TypeError(`Alteração sem proposta de aprovação (${request.module}/${request.operation}).`);
      }

      const lockKey = caseInsensitiveKey(proposal.lockKey);
      const pending = await store.findPendingByLock(lockKey);
      if (pending) throw new PendingChangeExistsError(pending.id);

      const record = {
        id: newId(),
        module: request.module,
        entityType: request.entityType,
        entityId: request.entityId ?? null,
        operation: request.operation,
        lockKey,
        pendingLock: lockKey,
        label: String(proposal.label).slice(0, 300),
        status: 'pending',
        requestedBy: request.actorUserId,
        requestedByLogin: request.actorLogin ?? (await users.loginOf(request.actorUserId)),
        requestedAt: clock().toISOString(),
        decidedAt: null,
        reason: null,
        correlationId: request.correlationId,
        version: 1,
        before: proposal.before ?? null,
        after: proposal.after ?? null,
        replay: proposal.replay,
        steps: resolveSteps(proposal.routing),
        result: null,
        events: [],
        affectedUserId: proposal.affectedUserId ?? null,
        affectedUserIds: proposal.affectedUserIds ?? [],
        affectedProfileId: proposal.affectedProfileId ?? null,
      };

      await transaction(async () => {
        await store.insert(toStored(record)); // índice único em pending_lock: corrida entre dois envios → um só passa
        await audit.record({
          actorUserId: record.requestedBy,
          operation: 'create',
          entityType: 'approval-request',
          entityId: record.id,
          after: auditSummary(record),
          correlationId: record.correlationId,
          context: { gate: 'approval-queue', ...(record.requestedByLogin ? { actorLogin: record.requestedByLogin } : {}) },
        });
      });
      return record.id;
    },

    /** Pedidos pendentes que a identidade pode decidir agora ("Para eu decidir"). */
    async listForDecision(identity) {
      if (!identity?.userId) throw new AccessDeniedError();
      const result = [];
      for (const stored of await store.list({ status: 'pending' })) {
        const request = fromStored(stored);
        if (await canDecide(identity, request)) result.push(request);
      }

      return result;
    },

    /** Pedidos que a identidade gerou, em qualquer situação ("Minhas solicitações"). */
    async listMine(identity) {
      if (!identity?.userId) throw new AccessDeniedError();
      return (await store.list({ requestedBy: identity.userId })).map(fromStored);
    },

    /** Detalhe, com o que esta identidade pode fazer. Quem não tem relação com o pedido recebe "não encontrado". */
    async get(identity, id) {
      if (!identity?.userId) throw new AccessDeniedError();
      const request = await requireRequest(id);
      if (!(await canSee(identity, request))) throw new NotFoundError();
      return {
        request,
        canDecide: await canDecide(identity, request),
        isRequester: isRequester(identity, request),
        // DA-83: a autoaprovação da homologação está ligada (a tela avisa quem pediu).
        selfApproval,
        currentStep: currentStepIndex(request),
      };
    },

    approve: (identity, id, { version, correlationId }) => decide(identity, id, { version, decision: 'approve', correlationId }),

    reject: (identity, id, { version, reason, correlationId }) =>
      decide(identity, id, { version, decision: 'reject', reason, correlationId }),
  });
}
