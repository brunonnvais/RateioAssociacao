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
 * DA-41 (Bruno, 29/10/2026) imposta pelo código (revisão técnica de 07/11/2026, 2.1): quem aprova cobrança (cadastro,
 * parâmetros, fechamento, emissão) não administra acesso — nem perfis, nem usuários, nem aprova pedidos de acesso. Vale no
 * mesmo perfil e somando os perfis da pessoa (access-admin-service). As aprovações também não se dão a si mesmo.
 */
const BUSINESS_APPROVAL_SEGREGATION = Object.freeze([
  Object.freeze({ module: 'access-profiles', action: 'edit' }),
  Object.freeze({ module: 'users', action: 'edit' }),
  Object.freeze({ module: 'approvals-access', action: 'approve' }),
]);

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
    selfGrantForbidden: true, // revisão técnica de 07/11/2026 (2.1): permissão de aprovação
  }),
  // E1: cadastros por ID (plano 2.2), parâmetros com vigência (2.3) e competência por rateio (2.4).
  clients: Object.freeze({ label: 'Clientes e grupos', feature: 'E1', actions: Object.freeze(['view', 'create', 'edit', 'export']) }),
  'client-contacts': Object.freeze({
    label: 'Contatos de clientes',
    feature: 'E1',
    sensitive: true,
    sensitiveNote: 'Dado pessoal (nome e e-mail de funcionários dos clientes): só quem prepara ou consulta os comunicados.',
    actions: Object.freeze(['view', 'edit']),
  }),
  parameters: Object.freeze({ label: 'Parâmetros com vigência', feature: 'E1', actions: Object.freeze(['view', 'edit']) }),
  competences: Object.freeze({ label: 'Competências (mês)', feature: 'E1', actions: Object.freeze(['view', 'edit']) }),
  adjustments: Object.freeze({ label: 'Ajustes manuais', feature: 'E1', actions: Object.freeze(['view', 'create']) }),
  // E2: estrutura do G3 (linhas do espelho ENEL, categorias de custo, relógios); gravação pela fila (aprovação de cadastro).
  'g3-setup': Object.freeze({
    label: 'Cadastros do G3 (espelho, custos, relógios)',
    feature: 'E2',
    actions: Object.freeze(['view', 'edit']),
  }),
  // E2: entradas do mês do G3 e o cálculo. Lançar e calcular não vão para a fila: a revisão é o fechamento, que é aprovado.
  g3: Object.freeze({ label: 'Energia G3 do mês (entradas e cálculo)', feature: 'E2', actions: Object.freeze(['view', 'edit']) }),
  // E3: categorias do G1+G2 (pela fila, aprovação de cadastro) e o mês do G1+G2 (entradas e cálculo, sem fila).
  'g1g2-setup': Object.freeze({
    label: 'Cadastros do G1+G2 (categorias de custo)',
    feature: 'E3',
    actions: Object.freeze(['view', 'edit']),
  }),
  g1g2: Object.freeze({ label: 'Energia G1+G2 do mês (entradas e cálculo)', feature: 'E3', actions: Object.freeze(['view', 'edit']) }),
  // E4: áreas, % fixos e modelo do comunicado do ABL (pela fila) e os lançamentos do mês (sem fila; a revisão é o fechamento).
  'abl-setup': Object.freeze({ label: 'Cadastros do ABL (áreas e comunicado)', feature: 'E4', actions: Object.freeze(['view', 'edit']) }),
  abl: Object.freeze({ label: 'Rateio por área ABL (lançamentos)', feature: 'E4', actions: Object.freeze(['view', 'edit']) }),
  // E5: gerador e lixo — entradas e cálculo do mês (sem fila; a revisão é o fechamento). Os parâmetros são da E1 (pela fila).
  gerador: Object.freeze({ label: 'Gerador G3 do mês (ocorrências e cálculo)', feature: 'E5', actions: Object.freeze(['view', 'edit']) }),
  lixo: Object.freeze({ label: 'Lixo orgânico do mês (valores e cálculo)', feature: 'E5', actions: Object.freeze(['view', 'edit']) }),
  // E6: demonstrativos — prévia, documentos emitidos e baixar (ver); pedir a emissão e a reemissão (editar; pela fila).
  demonstrativos: Object.freeze({
    label: 'Demonstrativos (prévia, emissão e documentos)',
    feature: 'E6',
    actions: Object.freeze(['view', 'edit']),
  }),
  // NSI-36 (Fase 2, SIGA v39.48): base do módulo PROJETOS (GEP). Sem fila por enquanto (GEP-B6) e sem permissão em nenhum
  // perfil oficial (GEP-B2): quem usa aguarda o Pedro (docs/planos/nsi36-projetos-gep.md).
  projetos: Object.freeze({ label: 'Projetos (GEP)', feature: 'NSI-36', actions: Object.freeze(['view', 'create', 'edit']) }),
  // DA-41: o gestor (APROVADOR) decide cadastro, parâmetros e o fechamento do mês (a reabertura saiu, DA-69).
  'approvals-registry': Object.freeze({
    label: 'Aprovações de cadastro (clientes e grupos)',
    feature: 'E1',
    actions: Object.freeze(['approve']),
    segregatedFrom: BUSINESS_APPROVAL_SEGREGATION,
    selfGrantForbidden: true,
  }),
  'approvals-parameters': Object.freeze({
    label: 'Aprovações de parâmetros',
    feature: 'E1',
    actions: Object.freeze(['approve']),
    segregatedFrom: BUSINESS_APPROVAL_SEGREGATION,
    selfGrantForbidden: true,
  }),
  'approvals-competence': Object.freeze({
    label: 'Aprovações de fechamento do mês',
    feature: 'E1',
    actions: Object.freeze(['approve']),
    segregatedFrom: BUSINESS_APPROVAL_SEGREGATION,
    selfGrantForbidden: true,
  }),
  'approvals-emission': Object.freeze({
    label: 'Aprovações de emissão de demonstrativos',
    feature: 'E6',
    actions: Object.freeze(['approve']),
    segregatedFrom: BUSINESS_APPROVAL_SEGREGATION,
    selfGrantForbidden: true,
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
 * Regra do catálogo (segregatedFrom), nunca por nome de perfil. Desde a E9: as aprovações de cobrança × administrar acesso (DA-41).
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
