// F37 / D10 — Portão de alteração. D10 [DEF]: "Qualquer alteração exige dupla checagem e aprovação."
// Todo caso de uso que grava chama o portão ANTES de gravar. O fluxo operacional de D10 (quem faz a segunda
// checagem, como aprova, linha × lote) está EM ABERTO (P-23, P-35): nenhuma implementação daqui cumpre D10.
import { ChangeNotApprovedError } from '../shared/errors.js';

/**
 * Contrato:
 *   gate.d10Compliant: boolean — se a implementação cumpre D10 (nenhuma cumpre ainda)
 *   gate.ensureCanApplyNow(request): Promise<{ approvalRef: string|null }>
 *     request = { actorUserId, module, entityType, entityId, operation, correlationId, batchId? }
 *     Lança ChangeNotApprovedError se a alteração não pode ser aplicada agora.
 */

/** Ambientes em que o portão que aplica direto pode ser montado. Qualquer outro (inclusive ausente) falha fechado. */
export const DIRECT_GATE_ENVIRONMENTS = Object.freeze(['development', 'test']);

/**
 * Aplica direto. SOMENTE desenvolvimento e testes: NÃO é dupla checagem e NÃO cumpre D10.
 * [ASSUNÇÃO TÉCNICA TEMPORÁRIA] até a definição de P-23/P-35. Exige o ambiente explícito: não pode ser escolhido em silêncio
 * fora de Development/Test.
 */
export function createProvisionalDirectGate({ environment, onRequest = () => {} } = {}) {
  if (!DIRECT_GATE_ENVIRONMENTS.includes(environment)) {
    throw new Error('Portão que aplica direto (não aderente à D10) só pode ser usado em development ou test.');
  }

  return Object.freeze({
    kind: 'provisional-direct',
    d10Compliant: false,
    async ensureCanApplyNow(request) {
      onRequest(request);
      return { approvalRef: null };
    },
  });
}

/** Recusa toda alteração direta: nada é aplicado sem um fluxo de aprovação (ainda inexistente). */
export function createApprovalRequiredGate({ onRequest = () => {} } = {}) {
  return Object.freeze({
    kind: 'approval-required',
    d10Compliant: false,
    async ensureCanApplyNow(request) {
      onRequest(request);
      throw new ChangeNotApprovedError();
    },
  });
}

/**
 * Composição do portão por ambiente. Enquanto D10 não estiver implementado, todo ambiente que não seja development/test
 * (produção, homologação, ambiente desconhecido ou ausente) recebe o portão que RECUSA toda alteração: falha fechada.
 * O ambiente deve vir da configuração validada (config.js: PULSO_ENV obrigatório, sem padrão), nunca de texto livre.
 */
export function selectChangeGate({ environment, onRequest } = {}) {
  return DIRECT_GATE_ENVIRONMENTS.includes(environment)
    ? createProvisionalDirectGate({ environment, onRequest })
    : createApprovalRequiredGate({ onRequest });
}
