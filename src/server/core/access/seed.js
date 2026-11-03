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
  // E1 (plano da E1, seção 6; DA-41, proposta): Facilities lança; o gestor aprova; Financeiro e Diretoria consultam.
  ...grants('OPERADOR', 'clients', ['view', 'create', 'edit', 'export'], 'E1 §6 (DA-41, proposta)'),
  ...grants('OPERADOR', 'client-contacts', ['view', 'edit'], 'E1 §6 (DA-41, proposta)'),
  ...grants('OPERADOR', 'parameters', ['view', 'edit'], 'E1 §6 (DA-41, proposta)'),
  ...grants('OPERADOR', 'competences', ['view', 'edit'], 'E1 §6 (DA-41, proposta)'),
  ...grants('OPERADOR', 'adjustments', ['view', 'create'], 'E1 §6 (DA-41, proposta)'),
  // DA-45 (proposta): FINANCEIRO e DIRETORIA só consultam; FINANCEIRO também exporta e vê os contatos (comunicado).
  ...['APROVADOR', 'FINANCEIRO', 'DIRETORIA', 'ADMIN'].flatMap((profile) => [
    ...grants(profile, 'clients', ['view'], 'E1 §6 (DA-41, DA-45, propostas)'),
    ...grants(profile, 'parameters', ['view'], 'E1 §6 (DA-41, DA-45, propostas)'),
    ...grants(profile, 'competences', ['view'], 'E1 §6 (DA-41, DA-45, propostas)'),
  ]),
  ...['APROVADOR', 'FINANCEIRO', 'DIRETORIA'].flatMap((profile) =>
    grants(profile, 'adjustments', ['view'], 'E1 §6 (DA-41, DA-45, propostas)'),
  ),
  ...grants('FINANCEIRO', 'clients', ['export'], 'DA-45 (proposta): Financeiro consulta e exporta'),
  ...grants('FINANCEIRO', 'client-contacts', ['view'], 'DA-45 (proposta): comunicado aos clientes'),
  // E2 (plano da E2, seção 3): Facilities mantém a estrutura do G3; os demais consultam; o gestor aprova (cadastro).
  ...grants('OPERADOR', 'g3-setup', ['view', 'edit'], 'E2 §3 (DA-41)'),
  ...['APROVADOR', 'FINANCEIRO', 'DIRETORIA', 'ADMIN'].flatMap((profile) => grants(profile, 'g3-setup', ['view'], 'E2 §3 (DA-41, DA-45)')),
  ...grants('OPERADOR', 'g3', ['view', 'edit'], 'E2 §4-5'),
  ...['APROVADOR', 'FINANCEIRO', 'DIRETORIA', 'ADMIN'].flatMap((profile) => grants(profile, 'g3', ['view'], 'E2 §4-5 (DA-45)')),
  // E3 (plano da E3, seção 4): como no G3 — Facilities lança e mantém as categorias; os demais consultam (DA-45).
  ...grants('OPERADOR', 'g1g2-setup', ['view', 'edit'], 'E3 §1 (DA-41)'),
  ...grants('OPERADOR', 'g1g2', ['view', 'edit'], 'E3 §2-3'),
  ...['APROVADOR', 'FINANCEIRO', 'DIRETORIA', 'ADMIN'].flatMap((profile) => [
    ...grants(profile, 'g1g2-setup', ['view'], 'E3 §1 (DA-41, DA-45)'),
    ...grants(profile, 'g1g2', ['view'], 'E3 §2-3 (DA-45)'),
  ]),
  // E4 (plano da E4, seção 6): Facilities mantém as áreas e lança; os demais consultam (DA-45).
  ...grants('OPERADOR', 'abl-setup', ['view', 'edit'], 'E4 §2 (DA-41)'),
  ...grants('OPERADOR', 'abl', ['view', 'edit'], 'E4 §3'),
  ...['APROVADOR', 'FINANCEIRO', 'DIRETORIA', 'ADMIN'].flatMap((profile) => [
    ...grants(profile, 'abl-setup', ['view'], 'E4 §2 (DA-41, DA-45)'),
    ...grants(profile, 'abl', ['view'], 'E4 §3 (DA-45)'),
  ]),
  // E5 (plano da E5, seção 3): Facilities lança e calcula o gerador e o lixo; os demais consultam (DA-45).
  ...grants('OPERADOR', 'gerador', ['view', 'edit'], 'E5 §1'),
  ...grants('OPERADOR', 'lixo', ['view', 'edit'], 'E5 §2'),
  ...['APROVADOR', 'FINANCEIRO', 'DIRETORIA', 'ADMIN'].flatMap((profile) => [
    ...grants(profile, 'gerador', ['view'], 'E5 §1 (DA-45)'),
    ...grants(profile, 'lixo', ['view'], 'E5 §2 (DA-45)'),
  ]),
  ...grants('APROVADOR', 'approvals-registry', ['approve'], 'DA-41 (proposta)'),
  ...grants('APROVADOR', 'approvals-parameters', ['approve'], 'DA-41 (proposta)'),
  ...grants('APROVADOR', 'approvals-competence', ['approve'], 'DA-41 (proposta)'),
  // E6 (plano da E6, seção 2): Facilities pede a emissão; o gestor aprova; todos consultam e baixam (FINANCEIRO exporta).
  ...grants('OPERADOR', 'demonstrativos', ['view', 'edit'], 'E6 §2'),
  ...['APROVADOR', 'FINANCEIRO', 'DIRETORIA', 'ADMIN'].flatMap((profile) => grants(profile, 'demonstrativos', ['view'], 'E6 §2 (DA-45)')),
  ...grants('APROVADOR', 'approvals-emission', ['approve'], 'E6 §2 (DA-34: dupla aprovação para emitir)'),
]);

/** Autor da trilha para o que a semente grava (não é uma pessoa; o histórico mostra o texto de context.actorLogin). */
export const SEED_ACTOR = Object.freeze({ userId: 'sistema-inicializacao', login: 'semente inicial (comando de inicialização)' });

/**
 * Grava o seed num repositório de acesso vazio. Com `audit` (QA da E0), cada perfil oficial e cada permissão inicial vão para
 * a trilha (cadastro e "permissão concedida", com a origem), e o histórico do perfil deixa de começar vazio.
 * @param {{ listProfiles(): Promise<object[]>, insertProfile(profile: object): Promise<void>, addGrant(grant: object): Promise<void> }} store
 * @param {() => string} newId
 * @param {{ audit?: { record(entry: object): Promise<object> } }} [options]
 */
export async function applyInitialAccessSeed(store, newId, { audit = null } = {}) {
  // Só em repositório vazio: reaplicar criaria um segundo perfil "oficial" com a mesma identidade técnica.
  if ((await store.listProfiles()).length > 0) {
    throw new Error('Seed de acesso só pode ser aplicado em repositório sem perfis.');
  }

  const correlationId = `semente-${newId()}`;
  const record = (entry) =>
    audit?.record({ actorUserId: SEED_ACTOR.userId, correlationId, context: { actorLogin: SEED_ACTOR.login, origin: 'seed' }, ...entry });
  const idsByCode = new Map();
  for (const profile of INITIAL_PROFILES) {
    const id = newId();
    idsByCode.set(profile.code, id);
    await store.insertProfile({ id, systemKey: profile.systemKey, code: profile.code, name: profile.name, active: true, version: 1 });
    await record({
      operation: 'create',
      entityType: 'profile',
      entityId: id,
      before: null,
      after: { code: profile.code, name: profile.name, active: true },
    });
  }

  for (const grant of INITIAL_GRANTS) {
    const profileId = idsByCode.get(grant.profile);
    await store.addGrant({ profileId, module: grant.module, action: grant.action });
    await record({
      operation: 'grant',
      entityType: 'profile',
      entityId: profileId,
      before: null,
      after: { profileId, module: grant.module, action: grant.action, origin: grant.origin },
    });
  }

  return idsByCode;
}
