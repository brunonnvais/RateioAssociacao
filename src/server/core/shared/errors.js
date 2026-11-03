// Erros do núcleo. Mensagens em pt-BR, com código e campo, NUNCA com o valor recebido (P4: sem dado pessoal/salarial em erro).

export class DomainError extends Error {
  /**
   * @param {string} code código estável para o chamador (ex.: 'invalid-date')
   * @param {string} message mensagem amigável, sem dado do usuário
   * @param {Record<string, unknown>} [details] somente metadados (campo, linha), nunca valores
   */
  constructor(code, message, details = {}) {
    super(message);
    this.name = new.target.name;
    this.code = code;
    this.details = Object.freeze({ ...details });
  }
}

/** Dado recusado pela regra. */
export class ValidationError extends DomainError {}

/** Acesso negado. A mensagem é sempre a mesma: não revela se o registro existe nem por que foi negado. */
export class AccessDeniedError extends DomainError {
  /** @param {string} [message] motivo mais preciso (ex.: quem gerou o pedido não aprova, D51) */
  constructor(message = 'Você não tem permissão para esta ação.') {
    super('access-denied', message);
  }
}

/** Registro alterado por outra pessoa desde a leitura (concorrência otimista). */
export class ConcurrencyError extends DomainError {
  /** @param {{ cause?: unknown }} [options] causa técnica (ex.: conflito de serialização do banco), só para o log */
  constructor(options = {}) {
    super('concurrency-conflict', 'O registro foi alterado por outra pessoa. Recarregue e tente novamente.');
    if (options.cause !== undefined) {
      this.cause = options.cause;
    }
  }
}

/** A situação atual do registro não permite a operação (ex.: alterar colaborador desligado). A API responde 409 com a mensagem. */
export class StateConflictError extends DomainError {}

export class NotFoundError extends DomainError {
  constructor() {
    super('not-found', 'Registro não encontrado.');
  }
}

/** Comportamento que depende de decisão funcional ainda em aberto (docs/decisoes-em-aberto.md). Nunca é resolvido em silêncio. */
export class PendingDecisionError extends DomainError {
  /** @param {string} question ID da pergunta em aberto (ex.: 'P-37') */
  constructor(code, message, question) {
    super(code, message, { question });
  }
}

/** O portão de alteração (D10) não autorizou a aplicação imediata. Nada foi gravado. */
export class ChangeNotApprovedError extends DomainError {
  constructor() {
    super('change-requires-approval', 'Esta alteração exige dupla checagem e aprovação antes de ser aplicada.');
  }
}

/**
 * D10 (b1): a alteração virou pedido na fila de aprovação; NADA foi gravado no dado. Não é falha: a API responde 202.
 * details: { requestId } — número do pedido, para acompanhar em "Aprovações".
 */
export class PendingApprovalError extends DomainError {
  /** @param {string} requestId @param {string} [message] texto próprio do caso de uso (ex.: a reemissão, QA da E6) */
  constructor(requestId, message = 'Alteração enviada para aprovação. O cadastro só muda depois de aprovada.') {
    super('pending-approval', message, { requestId });
  }
}

/** P-92: já existe um pedido pendente para o mesmo registro; o segundo espera a decisão do primeiro (409). */
export class PendingChangeExistsError extends DomainError {
  constructor(requestId) {
    super('pending-change-exists', 'Já existe uma alteração deste registro esperando aprovação. Aguarde a decisão antes de enviar outra.', {
      requestId,
    });
  }
}

/** Política obrigatória não informada ao montar o caso de uso: a decisão ainda é do negócio, não do código. */
export function requirePolicy(value, name, question) {
  if (value === undefined || value === null) {
    throw new PendingDecisionError('policy-required', `Política "${name}" não definida (decisão em aberto ${question}).`, question);
  }

  return value;
}
