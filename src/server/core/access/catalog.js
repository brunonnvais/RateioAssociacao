// Catálogo de ações e módulos protegidos (base: PeopleFlow F35). Perfis NÃO estão aqui: perfis são dados (seed + cadastro).
// Nova funcionalidade protegida = novo módulo aqui + authorizer.ensure no caso de uso.

/** Ações da matriz perfil × módulo × ação. */
export const ACTIONS = Object.freeze({
  view: 'Ver',
  create: 'Criar',
  edit: 'Editar',
  approve: 'Aprovar',
  delete: 'Excluir',
  export: 'Exportar',
});

/**
 * Módulos protegidos. [DECISÃO TÉCNICA] um módulo por funcionalidade. actions: as ações que algum caso de uso USA de fato (a
 * matriz da tela de perfis mostra só essas). Os módulos dos rateios entram com as entregas que os criam (E1 em diante).
 */
export const MODULES = Object.freeze({
  'access-profiles': Object.freeze({
    label: 'Perfis de acesso',
    feature: 'E0',
    actions: Object.freeze(['view', 'create', 'edit', 'export']),
  }),
  users: Object.freeze({ label: 'Usuários', feature: 'E0', actions: Object.freeze(['view', 'create', 'edit']) }),
  audit: Object.freeze({ label: 'Trilha de auditoria', feature: 'E0', actions: Object.freeze(['view']) }),
  // Quem decide os pedidos de usuários e perfis (K06: quem pede não aprova).
  'approvals-access': Object.freeze({
    label: 'Aprovações de acesso (usuários e perfis)',
    feature: 'E0',
    actions: Object.freeze(['approve']),
  }),
});

/** Matriz da tela de perfis: módulo × ações usadas, na ordem do catálogo. */
export const PERMISSION_MATRIX = Object.freeze(
  Object.entries(MODULES).map(([module, entry]) =>
    Object.freeze({
      module,
      label: entry.label,
      sensitive: entry.sensitive === true,
      sensitiveNote: entry.sensitiveNote ?? null, // aviso mostrado na tela de perfis ao marcar (só texto; não cria regra)
      actions: entry.actions,
    }),
  ),
);

/**
 * Segregação de funções: permissões que não podem ficar com a mesma pessoa (nem no mesmo perfil, nem somando perfis).
 * Regra do catálogo (segregatedFrom), nunca por nome de perfil. Nenhuma regra ainda.
 * @returns {{ module: string, action: string, conflict: { module: string, action: string } }[]}
 */
export const SEGREGATION_RULES = Object.freeze(
  Object.entries(MODULES).flatMap(([module, entry]) =>
    (entry.segregatedFrom ?? []).flatMap((conflict) => entry.actions.map((action) => Object.freeze({ module, action, conflict }))),
  ),
);

/** Permissões (selfGrantForbidden) que quem administra perfis não dá a um perfil do qual faz parte ("módulo|ação"). */
export const SELF_GRANT_FORBIDDEN = Object.freeze(
  new Set(
    Object.entries(MODULES).flatMap(([module, entry]) =>
      entry.selfGrantForbidden ? entry.actions.map((action) => `${module}|${action}`) : [],
    ),
  ),
);

/** Segregação violada num conjunto de permissões ("módulo:ação")? Devolve a primeira regra violada ou null. */
export function segregationViolation(permissions) {
  const has = new Set(permissions);
  return (
    SEGREGATION_RULES.find(
      (rule) => has.has(`${rule.module}:${rule.action}`) && has.has(`${rule.conflict.module}:${rule.conflict.action}`),
    ) ?? null
  );
}

/** A combinação está na matriz (módulo conhecido e ação usada por ele)? */
export function isMatrixPermission(module, action) {
  return isKnownModule(module) && MODULES[module].actions.includes(action);
}

export function isKnownAction(action) {
  return typeof action === 'string' && Object.hasOwn(ACTIONS, action);
}

export function isKnownModule(module) {
  return typeof module === 'string' && Object.hasOwn(MODULES, module);
}
