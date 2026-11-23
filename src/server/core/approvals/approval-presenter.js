// Apresentação de um pedido de aprovação (base: PeopleFlow b1): o que muda (de → para) nos rótulos de cada módulo, as etapas
// e as decisões. Nunca mostra id técnico nem senha. Cada módulo novo acrescenta aqui como mostrar o seu "de → para".
import { MODULES, ACTIONS } from '../access/catalog.js';
import { formatDateTime } from '../audit/entity-history.js';
import { STATUS_LABELS } from './approval-service.js';

export const OPERATION_LABELS = Object.freeze({
  create: 'Cadastro',
  update: 'Alteração',
  grant: 'Permissão concedida',
  revoke: 'Permissão retirada',
  'add-member': 'Inclusão no perfil',
  'remove-member': 'Retirada do perfil',
});

const EMPTY = '—';

/** QA da E6: o pedido dos demonstrativos é emissão (ou reemissão), não cadastro. */
export const operationLabelOf = (request) =>
  request.module === 'demonstrativos'
    ? request.operation === 'create'
      ? 'Emissão'
      : 'Reemissão'
    : (OPERATION_LABELS[request.operation] ?? 'Alteração');

const permissionLabel = (key) => {
  const [module, action] = key.split('|');
  return `${MODULES[module]?.label ?? module} · ${(ACTIONS[action] ?? action).toLocaleLowerCase('pt-BR')}`;
};
const yesNo = (value) => (value === true ? 'Ativo' : value === false ? 'Inativo' : EMPTY);
const text = (value) => (value === null || value === undefined || value === '' ? EMPTY : String(value));
const list = (value) => (Array.isArray(value) && value.length > 0 ? value.join(', ') : EMPTY);
const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** Só os campos que mudam (no cadastro, todos os valores iniciais). */
const fieldChanges = (before, after, fields) =>
  fields
    .filter(([field]) => before === null || !same(before[field], after?.[field]))
    .map(([field, label, format]) => ({
      campo: label,
      antes: before === null ? null : format(before[field]),
      depois: format(after?.[field]),
    }));

/** Mudanças "campo: de → para" de um pedido, conforme o módulo. */
/**
 * Pedidos com dado pessoal (achado A1 da revisão da E1): o "de → para" só aparece para quem tem a permissão de ver aquele
 * dado. Quem decide sem ela vê que é dado pessoal, mas não o conteúdo.
 */
export const SENSITIVE_ENTITIES = Object.freeze({
  'client-contacts': Object.freeze({ module: 'client-contacts', action: 'view' }),
});

export const HIDDEN_PERSONAL_DATA = 'Dado pessoal: só quem tem "Contatos de clientes × ver" vê o conteúdo.';

/** "De → para" para quem está vendo: oculta o conteúdo dos pedidos com dado pessoal quando `canSeeSensitive` é falso. */
export function presentChangesFor(request, canSeeSensitive) {
  const changes = presentChanges(request);
  if (!Object.hasOwn(SENSITIVE_ENTITIES, request.entityType) || canSeeSensitive) return changes;
  return changes.map((change) => ({
    campo: change.campo,
    antes: change.antes === null ? null : HIDDEN_PERSONAL_DATA,
    depois: HIDDEN_PERSONAL_DATA,
  }));
}

export function presentChanges(request) {
  const before = request.before ?? null;
  const after = request.after ?? null;
  if (request.module === 'access-profiles') {
    if (before?.permissions || after?.permissions) {
      const had = new Set(before?.permissions ?? []);
      const has = new Set(after?.permissions ?? []);
      return [...new Set([...had, ...has])]
        .filter((key) => had.has(key) !== has.has(key))
        .sort()
        .map((key) => ({ campo: permissionLabel(key), antes: had.has(key) ? 'Sim' : 'Não', depois: has.has(key) ? 'Sim' : 'Não' }));
    }

    if (request.operation === 'add-member' || request.operation === 'remove-member') {
      return [{ campo: 'Pessoa', antes: text(before?.login), depois: text(after?.login) }];
    }

    return fieldChanges(before, after, [
      ['code', 'Código', text],
      ['name', 'Nome', text],
      ['active', 'Situação', yesNo],
    ]);
  }

  if (request.module === 'users') {
    return fieldChanges(before, after, [
      ['login', 'E-mail', text],
      ['profiles', 'Perfis', list],
      ['active', 'Situação', yesNo],
    ]);
  }

  // E1+ (cadastros, parâmetros, competência): o caso de uso já grava o "de → para" com rótulos em português e valores
  // prontos para a tela (sem ids). Mostra só os campos que mudam (no cadastro, todos).
  const keys = [...new Set([...Object.keys(before ?? {}), ...Object.keys(after ?? {})])];
  return keys
    .filter((key) => before === null || !same(before[key], after?.[key]))
    .map((key) => ({ campo: key, antes: before === null ? null : text(before[key]), depois: text(after?.[key]) }));
}

const STEP_STATES = Object.freeze({
  aprovada: 'Aprovada',
  reprovada: 'Reprovada',
  pendente: 'Pendente',
  aguardando: 'Aguardando a etapa anterior',
  'nao-decidida': 'Não decidida',
});

function stepState(request, step, position, current) {
  if (step.decision === 'approved') return 'aprovada';
  if (step.decision === 'rejected') return 'reprovada';
  if (request.status !== 'pending') return 'nao-decidida';
  return position === current ? 'pendente' : 'aguardando';
}

/** Etapas no contrato da API: quem aprova, a situação e a decisão. */
export const presentSteps = (request, current = request.steps.findIndex((step) => step.decision === null)) =>
  request.steps.map((step, position) => {
    const state = stepState(request, step, position, current);
    return {
      aprovador: step.label,
      situacao: state,
      decisao: STEP_STATES[state],
      por: step.decidedByLogin ?? null,
      quando: step.decidedAt ? formatDateTime(step.decidedAt) : null,
      // E9.4.1 (DA-83): decidida por quem pediu (autoaprovação da homologação).
      autoaprovacao: step.selfApproval === true,
    };
  });

/** Decisões do pedido em ordem. */
export const presentEvents = (request) =>
  (request.events ?? []).map((event) => {
    const step = request.steps[event.step]?.label ?? 'etapa';
    const what = { approve: `Aprovou (${step})`, reject: `Reprovou (${step})` }[event.type];
    return {
      oQue: what ?? event.type,
      por: event.byLogin ?? null,
      quando: formatDateTime(event.at),
      motivo: event.reason ?? null,
      autoaprovacao: event.selfApproval === true,
    };
  });

/** Resumo das etapas numa linha (para a lista): "Aprovação de acesso: pendente". */
export const stepsSummary = (request) => {
  const current = request.steps.findIndex((step) => step.decision === null);
  return request.steps
    .map((step, position) => `${step.label}: ${STEP_STATES[stepState(request, step, position, current)].toLowerCase()}`)
    .join(' · ');
};

export const statusLabel = (status) => STATUS_LABELS[status] ?? status;
