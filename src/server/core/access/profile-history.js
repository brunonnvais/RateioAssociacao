// F35 × F37 — Histórico do PERFIL de acesso: cadastro, ativação/inativação e cada permissão concedida ou retirada
// ("Cadastro de colaboradores · exportar: de Não → para Sim"). Só apresentação da trilha; nunca id técnico.
import { ACTIONS, MODULES } from './catalog.js';
import { createEntityHistoryService, historyItemBase } from '../audit/entity-history.js';

const FIELDS = Object.freeze([
  { field: 'code', label: 'Código' },
  { field: 'name', label: 'Nome' },
  { field: 'active', label: 'Situação', format: (value) => (value === true ? 'Ativo' : value === false ? 'Inativo' : '—') },
]);
const display = (spec, value) =>
  spec.format ? spec.format(value) : value === null || value === undefined || value === '' ? '—' : String(value);

/** "Cadastro de colaboradores · exportar" */
export const permissionLabel = (module, action) =>
  `${MODULES[module]?.label ?? module} · ${(ACTIONS[action] ?? action).toLocaleLowerCase('pt-BR')}`;

/**
 * Nome da operação: cadastro; "Inativação"/"Ativação" quando muda a situação (coerente com o "Desligamento" do F39,
 * QA de 09/10/2026; vale também para entradas antigas da trilha); "Alteração" no resto.
 */
function operationOf(before, after) {
  if (before === null) return 'Cadastro';
  if (before.active === true && after.active === false) return 'Inativação';
  if (before.active === false && after.active === true) return 'Ativação';
  return 'Alteração';
}

/** Item do histórico do perfil a partir de uma entrada já projetada. */
export function presentProfileHistoryEntry(entry, who) {
  const base = historyItemBase(entry, who);
  if (entry.operation === 'add-member' || entry.operation === 'remove-member') {
    // b1: pessoas do perfil (o login de quem entrou ou saiu, gravado no momento; nunca o id).
    const adding = entry.operation === 'add-member';
    const person = (adding ? entry.after : entry.before) ?? {};
    return {
      ...base,
      operacao: adding ? 'Pessoa incluída' : 'Pessoa retirada',
      mudancas: [{ campo: 'Pessoa', antes: adding ? '—' : (person.login ?? '—'), depois: adding ? (person.login ?? '—') : '—' }],
    };
  }

  if (entry.operation === 'grant' || entry.operation === 'revoke') {
    const grant = entry.after ?? entry.before ?? {};
    const granted = entry.operation === 'grant';
    return {
      ...base,
      operacao: granted ? 'Permissão concedida' : 'Permissão retirada',
      mudancas: [{ campo: permissionLabel(grant.module, grant.action), antes: granted ? 'Não' : 'Sim', depois: granted ? 'Sim' : 'Não' }],
    };
  }

  const before = entry.before ?? null;
  const after = entry.after ?? {};
  const mudancas =
    before === null
      ? FIELDS.map((spec) => ({ campo: spec.label, antes: null, depois: display(spec, after[spec.field]) }))
      : FIELDS.filter((spec) => (before[spec.field] ?? null) !== (after[spec.field] ?? null)).map((spec) => ({
          campo: spec.label,
          antes: display(spec, before[spec.field]),
          depois: display(spec, after[spec.field]),
        }));
  return { ...base, operacao: operationOf(before, after), mudancas };
}

/**
 * Ver o histórico do perfil: "perfis × ver" + "auditoria × ver".
 * @param {{ audit: object, store: { getProfile(id: string): Promise<object|null> }, authorizer: object,
 *           currentLoginOf: (userId: string) => Promise<string|null> }} deps
 */
export function createProfileHistoryService({ audit, store, authorizer, currentLoginOf }) {
  return createEntityHistoryService({
    audit,
    authorizer,
    currentLoginOf,
    entityType: 'profile',
    viewPermission: { module: 'access-profiles', action: 'view' },
    exists: async (id) => (await store.getProfile(id)) !== null,
    present: presentProfileHistoryEntry,
  });
}
