// Dados iniciais (seed) do acesso. Perfis e permissões são DADOS: podem ser alterados pela tela (com aprovação), sem mudar
// código. Cada permissão cita a origem. Os perfis vêm do plano (seção 4; matriz [PROPOSTA] até a DA-33).

/**
 * Identidade técnica ESTÁVEL dos perfis oficiais. Não é o texto visível do perfil: é gravada só pelo seed, é imutável e
 * nenhum perfil criado pela aplicação a recebe. Não é enum: perfis continuam dinâmicos; a systemKey só identifica o ADMIN
 * oficial (não pode ser inativado).
 */
export const SYSTEM_PROFILE_KEYS = Object.freeze({
  admin: 'system:admin',
  operador: 'system:operador',
  aprovador: 'system:aprovador',
  financeiro: 'system:financeiro',
  diretoria: 'system:diretoria',
});

/** Perfis iniciais (prompt do projeto, seção 2; plano, seção 4). */
export const INITIAL_PROFILES = Object.freeze([
  { systemKey: SYSTEM_PROFILE_KEYS.admin, code: 'ADMIN', name: 'Administrador' },
  { systemKey: SYSTEM_PROFILE_KEYS.operador, code: 'OPERADOR', name: 'Operador (Facilities)' },
  { systemKey: SYSTEM_PROFILE_KEYS.aprovador, code: 'APROVADOR', name: 'Aprovador (gestor)' },
  { systemKey: SYSTEM_PROFILE_KEYS.financeiro, code: 'FINANCEIRO', name: 'Financeiro (consulta e exporta)' },
  { systemKey: SYSTEM_PROFILE_KEYS.diretoria, code: 'DIRETORIA', name: 'Diretoria (consulta)' },
]);

const grants = (profile, module, actions, origin) => actions.map((action) => ({ profile, module, action, origin }));

/** Permissões iniciais com origem. As dos rateios entram com as entregas que criam os módulos. */
export const INITIAL_GRANTS = Object.freeze([
  // O ADMIN mantém usuários e perfis; outra pessoa com "Aprovações de acesso × aprovar" decide (K06).
  ...grants('ADMIN', 'access-profiles', ['view', 'create', 'edit', 'export'], 'plano §4 (DA-33, proposta)'),
  ...grants('ADMIN', 'users', ['view', 'create', 'edit'], 'plano §4 (DA-33, proposta)'),
  ...grants('ADMIN', 'approvals-access', ['approve'], 'K06; plano §4 (DA-33, proposta)'),
  // Trilha: ADMIN e DIRETORIA ("consulta tudo, inclusive a trilha").
  ...grants('ADMIN', 'audit', ['view'], 'plano §4 (DA-33, proposta)'),
  ...grants('DIRETORIA', 'audit', ['view'], 'plano §4 (DA-33, proposta)'),
]);

/**
 * Grava o seed num repositório de acesso vazio.
 * @param {{ listProfiles(): Promise<object[]>, insertProfile(profile: object): Promise<void>, addGrant(grant: object): Promise<void> }} store
 * @param {() => string} newId
 */
export async function applyInitialAccessSeed(store, newId) {
  // Só em repositório vazio: reaplicar criaria um segundo perfil "oficial" com a mesma identidade técnica.
  if ((await store.listProfiles()).length > 0) {
    throw new Error('Seed de acesso só pode ser aplicado em repositório sem perfis.');
  }

  const idsByCode = new Map();
  for (const profile of INITIAL_PROFILES) {
    const id = newId();
    idsByCode.set(profile.code, id);
    await store.insertProfile({ id, systemKey: profile.systemKey, code: profile.code, name: profile.name, active: true, version: 1 });
  }

  for (const grant of INITIAL_GRANTS) {
    await store.addGrant({ profileId: idsByCode.get(grant.profile), module: grant.module, action: grant.action });
  }

  return idsByCode;
}
