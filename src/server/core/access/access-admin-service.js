// Administração de perfis e permissões (dados, sem código novo). Base: PeopleFlow F35. Toda escrita: autorização + fila de
// aprovação (K06: quem pede não aprova) + trilha, na mesma transação. Usuários (login, senha, perfis): core/users.
import { personSegregationMessage, personViolation } from './segregation.js';
import { randomUUID } from 'node:crypto';
import {
  ACTIONS,
  MODULES,
  PERMISSION_MATRIX,
  SELF_GRANT_FORBIDDEN,
  isKnownAction,
  isKnownModule,
  isMatrixPermission,
  segregationViolation,
} from './catalog.js';
import { SYSTEM_PROFILE_KEYS } from './seed.js';
import { applyChange } from '../shared/apply-change.js';
import { accessInvariantProblem } from './access-invariants.js';
import { ConcurrencyError, NotFoundError, PendingDecisionError, ValidationError } from '../shared/errors.js';
import { normalizeText } from '../shared/values.js';

const MODULE = 'access-profiles';
const PROFILE_CODE = /^[A-Z][A-Z0-9_]{1,29}$/;
const permissionLabel = ({ module, action }) => `${MODULES[module].label} — ${ACTIONS[action].toLocaleLowerCase('pt-BR')}`;
/** Duas permissões que a segregação de funções do catálogo não deixa no mesmo perfil. */
export const segregationMessage = (rule) =>
  `"${permissionLabel(rule)}" e "${permissionLabel(rule.conflict)}" não podem ficar no mesmo perfil (segregação de funções).`;

export { personSegregationMessage } from './segregation.js';

export { LAST_ADMIN_MESSAGE, MIN_APPROVERS_MESSAGE } from './access-invariants.js';
/** Permissões marcadas no catálogo (selfGrantForbidden) que quem administra perfis não dá a um perfil do qual faz parte. */
export const SELF_GRANT_MESSAGE =
  'Você não pode dar esta permissão a um perfil do qual faz parte: peça a outra pessoa que administra os perfis.';

const grantKey = (grant) => `${grant.module}|${grant.action}`;
const isRestrictedGrant = (grant) => SELF_GRANT_FORBIDDEN.has(grantKey(grant));
/** Toda mudança de perfis e de pessoas nos perfis é decidida por quem tem "Aprovações de acesso × aprovar". */
const ACCESS_ROUTING = Object.freeze({ steps: [Object.freeze({ kind: 'access' })] });
const foldName = (name) => String(name).normalize('NFC').toUpperCase();

/**
 * @param {{ store: object, authorizer: ReturnType<typeof import('./authorizer.js').createAuthorizer>,
 *           gate: object, audit: object, transaction?: Function, newId?: () => string,
 *           users?: { loginOf(userId: string): Promise<string|null> } }} deps
 *   users: login de cada usuário (pessoas do perfil); sem ele, a tela mostra só a quantidade.
 */
export function createAccessAdminService({ store, authorizer, gate, audit, transaction, newId = randomUUID, users = null }) {
  const loginOf = async (userId) => (users ? users.loginOf(userId) : null);
  // F35-RN-007 só se sustenta sob concorrência com transação serializável (T-04): sem ela, o caso de uso não monta.
  if (typeof transaction !== 'function') {
    throw new PendingDecisionError('transaction-required', 'A administração de perfis exige transação (mecanismo de dados, T-04).', 'T-04');
  }

  const write = (identity, change, persist) =>
    applyChange(
      { gate, audit, transaction },
      { actorUserId: identity.userId, actorLogin: identity.login, module: MODULE, ...change },
      persist,
    );

  /**
   * [DECISÃO TÉCNICA DE SEGURANÇA] depois da mudança simulada, o acesso continua administrável e a fila decidível
   * (access-invariants.js: um administrador e dois aprovadores ativos). Vale para inativar perfil, retirar permissão e tirar
   * pessoa de perfil.
   * @param {{ profileOverride?: { id: string, active: boolean }, removedGrants?: object[] }} change
   */
  async function assertAdministratorRemains({ profileOverride, removedGrants = [], userOverride }) {
    const [storedUsers, profiles, grants] = await Promise.all([store.listUsers(), store.listProfiles(), store.listGrants()]);
    const allUsers = storedUsers.map((user) => (userOverride && user.id === userOverride.id ? { ...user, ...userOverride } : user));
    const removed = new Set(removedGrants.map((grant) => `${grant.profileId}|${grantKey(grant)}`));
    const simulatedProfiles = profiles.map((profile) =>
      profileOverride && profile.id === profileOverride.id ? { ...profile, active: profileOverride.active } : profile,
    );
    const kept = grants.filter((grant) => !removed.has(`${grant.profileId}|${grantKey(grant)}`));
    const problem = accessInvariantProblem({ users: allUsers, profiles: simulatedProfiles, grants: kept });
    if (problem) throw new ValidationError(problem.code, problem.message);
  }

  async function requireProfile(profileId) {
    const profile = typeof profileId === 'string' ? await store.getProfile(profileId) : null;
    if (!profile) {
      throw new NotFoundError();
    }

    return profile;
  }

  function requireCatalogEntry(module, action) {
    if (!isKnownModule(module) || !isKnownAction(action)) {
      throw new ValidationError('unknown-permission', 'Módulo ou ação inexistente no catálogo.', { field: 'permissão' });
    }
  }

  /** Proposta de uma permissão avulsa (concedida ou retirada). */
  function singleGrantProposal(profile, grant, granting) {
    const key = grantKey(grant);
    return {
      label: `Permissões do perfil ${profile.code}`,
      lockKey: `profile:${profile.id}`,
      before: { permissions: granting ? [] : [key] },
      after: { permissions: granting ? [key] : [] },
      routing: ACCESS_ROUTING,
      replay: { action: granting ? 'grant' : 'revoke', args: { profileId: profile.id, module: grant.module, action: grant.action } },
    };
  }

  /** Quem gera o pedido não dá uma permissão restrita (selfGrantForbidden) a um perfil do qual faz parte. */
  async function assertNotSelfRestrictedGrant(identity, profileId, newGrants) {
    if (!newGrants.some(isRestrictedGrant)) return;
    const actor = await store.getUser(identity.userId);
    if (actor?.profileIds?.includes(profileId)) {
      throw new ValidationError('self-restricted-grant', SELF_GRANT_MESSAGE, { field: 'permissoes' });
    }
  }

  /** Quem está no perfil (ids): os membros são afetados por mudanças nas permissões ou na situação dele. */
  async function memberIdsOf(profileId) {
    return (await store.listUsers()).filter((user) => user.profileIds.includes(profileId)).map((user) => user.id);
  }

  /**
   * Revisão técnica de 07/11/2026 (2.1): a segregação de funções vale para a PESSOA, somando os perfis ativos dela — não só
   * dentro de um perfil. `change` é o que o pedido faria no perfil: as permissões novas (grants), a situação (active) ou a
   * entrada de uma pessoa (addUserId, conferida só ela).
   */
  async function assertPeopleSegregated(profileId, { grants = null, active = null, addUserId = null } = {}) {
    // Revisão independente da E9 (2): ao incluir, a pessoa conta mesmo inativa (reativada depois, somaria as duas).
    const people = (await store.listUsers()).filter((user) =>
      addUserId ? user.id === addUserId : user.active !== false && user.profileIds.includes(profileId),
    );
    for (const user of people) {
      const violation = await personViolation(store, [...user.profileIds, profileId], { profileId, grants, active });
      if (violation) {
        const who = (await loginOf(user.id)) ?? 'uma pessoa do perfil';
        throw new ValidationError('segregation', personSegregationMessage(violation, who), { field: 'permissoes' });
      }
    }
  }

  /**
   * Revisão independente da E9 (1): quem está no perfil não decide pedidos sobre ele. Sem nenhum aprovador de acesso ATIVO fora
   * do perfil (e diferente de quem pede), o pedido ficaria pendente para sempre e travaria o perfil (a trava profile:<id>):
   * recusa já no pedido. Hoje é o caso do perfil ADMIN enquanto só ele aprova acesso (DA-76).
   */
  async function assertSomeoneOutsideCanDecide(identity, profile) {
    if (gate.kind !== 'approval-queue') return; // sem fila (portões de teste e o provisório), a mudança vale na hora
    for (const user of await store.listUsers()) {
      if (user.active === false || user.id === identity.userId || user.profileIds.includes(profile.id)) continue;
      if (await authorizer.can({ userId: user.id }, 'approvals-access', 'approve')) return;
    }

    throw new ValidationError(
      'no-outside-approver',
      `Ninguém fora do perfil ${profile.code} pode aprovar este pedido (quem está no perfil não decide pedidos sobre ele). Antes, dê "Aprovações de acesso" a alguém que não esteja nele (DA-76).`,
      { field: 'perfil' },
    );
  }

  /** Permissões do perfil que estão na matriz (as demais, se existirem, não são mexidas pela tela). */
  async function matrixGrantsOf(profileId) {
    return (await store.findGrants([profileId])).filter((grant) => isMatrixPermission(grant.module, grant.action));
  }

  return Object.freeze({
    async listProfiles(identity) {
      await authorizer.ensure(identity, MODULE, 'view');
      return store.listProfiles();
    },

    /** Perfil com a matriz (módulos, ações possíveis e marcadas) para a tela. */
    async getProfile(identity, profileId) {
      await authorizer.ensure(identity, MODULE, 'view');
      const profile = await requireProfile(profileId);
      const granted = new Set((await matrixGrantsOf(profileId)).map(grantKey));
      const matrix = PERMISSION_MATRIX.map((entry) => ({
        module: entry.module,
        label: entry.label,
        sensitive: entry.sensitive,
        sensitiveNote: entry.sensitiveNote,
        actions: entry.actions.map((action) => ({ action, granted: granted.has(`${entry.module}|${action}`) })),
      }));
      return {
        profile,
        matrix,
        official: profile.systemKey !== null && profile.systemKey !== undefined,
        // P-63 [DECISÃO PROVISÓRIA]: o ADMIN oficial não pode ser inativado (pela identidade técnica, nunca pelo texto).
        canDeactivate: profile.systemKey !== SYSTEM_PROFILE_KEYS.admin,
        canEdit: await authorizer.can(identity, MODULE, 'edit'),
      };
    },

    /** Novo perfil como dado (F35-RN-001). Código e nome únicos (nome sem diferenciar maiúsculas). Todos os erros juntos. */
    async createProfile(identity, { code, name }, correlationId, { approval } = {}) {
      await authorizer.ensure(identity, MODULE, 'create');
      const errors = [];
      const normalizedCode = String(normalizeText(typeof code === 'string' ? code : '')).toUpperCase();
      if (normalizedCode === '') {
        errors.push({ field: 'código', code: 'required', message: 'Informe o código do perfil.' });
      } else if (!PROFILE_CODE.test(normalizedCode)) {
        errors.push({
          field: 'código',
          code: 'invalid-code',
          message: 'O código usa letras maiúsculas, números e "_", começa por letra e tem de 2 a 30 caracteres.',
        });
      }

      const normalizedName = String(normalizeText(typeof name === 'string' ? name : ''));
      if (normalizedName === '') {
        errors.push({ field: 'nome', code: 'required', message: 'Informe o nome do perfil.' });
      } else if (normalizedName.length > 200) {
        errors.push({ field: 'nome', code: 'too-long', message: 'O nome pode ter no máximo 200 caracteres.' });
      }

      if (errors.length === 0) {
        const existing = await store.listProfiles();
        if (existing.some((profile) => profile.code === normalizedCode)) {
          errors.push({ field: 'código', code: 'duplicate-code', message: 'Já existe um perfil com este código.' });
        }

        if (existing.some((profile) => foldName(profile.name) === foldName(normalizedName))) {
          errors.push({ field: 'nome', code: 'duplicate-name', message: 'Já existe um perfil com este nome.' });
        }
      }

      if (errors.length > 0) {
        throw new ValidationError(errors[0].code, errors[0].message, { field: errors[0].field, errors });
      }

      // Perfil criado pela aplicação nunca recebe systemKey (identidade técnica só dos perfis oficiais do seed).
      const profile = { id: newId(), systemKey: null, code: normalizedCode, name: normalizedName, active: true, version: 1 };
      const proposal = {
        label: `Novo perfil ${normalizedCode} (${normalizedName})`,
        lockKey: `profile-code:${normalizedCode}`,
        before: null,
        after: { code: profile.code, name: profile.name, active: true },
        routing: ACCESS_ROUTING,
        replay: { action: 'createProfile', args: { code, name } },
      };
      return write(
        identity,
        { operation: 'create', entityType: 'profile', entityId: profile.id, correlationId, proposal, approval },
        async () => {
          await store.insertProfile(profile);
          return { before: null, after: profile, result: profile };
        },
      );
    },

    /** Ativar/inativar. Sem mudança → não grava (como no F39). ADMIN oficial não é inativado (P-63). */
    async setProfileActive(identity, profileId, active, expectedVersion, correlationId, { approval } = {}) {
      await authorizer.ensure(identity, MODULE, 'edit');
      const before = await requireProfile(profileId);
      if (before.version !== expectedVersion) {
        throw new ConcurrencyError();
      }

      if (before.active === (active === true)) {
        return before;
      }

      if (active !== true && before.systemKey === SYSTEM_PROFILE_KEYS.admin) {
        throw new ValidationError('protected-profile', 'O perfil Administrador oficial não pode ser inativado.');
      }

      if (active !== true) {
        await assertAdministratorRemains({ profileOverride: { id: profileId, active: false } });
      }

      if (active === true) await assertPeopleSegregated(profileId, { active: true }); // reativar soma as permissões dele
      if (!approval) await assertSomeoneOutsideCanDecide(identity, before);

      // reativar um perfil com permissão restrita dá a permissão a quem está nele
      const reactivatesRestricted = active === true && (await store.findGrants([profileId])).some(isRestrictedGrant);
      if (reactivatesRestricted) await assertNotSelfRestrictedGrant(identity, profileId, await store.findGrants([profileId]));

      const after = { ...before, active: active === true, version: before.version + 1 };
      const proposal = {
        label: `${active === true ? 'Ativar' : 'Inativar'} o perfil ${before.code}`,
        lockKey: `profile:${profileId}`,
        before: { code: before.code, name: before.name, active: before.active },
        after: { code: after.code, name: after.name, active: after.active },
        routing: ACCESS_ROUTING,
        replay: { action: 'setProfileActive', args: { profileId, active: active === true, expectedVersion } },
        affectedUserIds: await memberIdsOf(profileId),
        affectedProfileId: profileId, // revisão técnica (2.1): quem está no perfil não decide
      };
      return write(
        identity,
        { operation: 'update', entityType: 'profile', entityId: profileId, correlationId, proposal, approval },
        async () => {
          // Refeita dentro da transação: duas inativações simultâneas não podem remover juntos os últimos administradores.
          if (active !== true) {
            await assertAdministratorRemains({ profileOverride: { id: profileId, active: false } });
          }

          if (reactivatesRestricted) await assertNotSelfRestrictedGrant(identity, profileId, await store.findGrants([profileId]));
          await store.updateProfile(after, expectedVersion);
          return { before, after, result: after };
        },
      );
    },

    /**
     * Grava a matriz de uma vez (F35, revisão de 09/10/2026): `desired` = permissões marcadas na tela. Numa transação só,
     * com controle de versão do perfil (409 se outra pessoa alterou) e UM item de auditoria por permissão concedida ou
     * retirada. Sem diferença → não grava nada. A regra do administrador vale para o conjunto.
     * @param {Array<{ module: string, action: string }>} desired
     * @returns {Promise<{ profile: object, unchanged: boolean, granted: number, revoked: number }>}
     */
    async saveMatrix(identity, profileId, desired, expectedVersion, correlationId, { approval } = {}) {
      await authorizer.ensure(identity, MODULE, 'edit');
      const before = await requireProfile(profileId);
      if (before.version !== expectedVersion) {
        throw new ConcurrencyError();
      }

      if (!Array.isArray(desired)) {
        throw new ValidationError('invalid-matrix', 'Permissões inválidas.', { field: 'permissoes' });
      }

      const wanted = new Map();
      for (const item of desired) {
        if (!item || !isMatrixPermission(item.module, item.action)) {
          throw new ValidationError('unknown-permission', 'Permissão fora da matriz.', { field: 'permissoes' });
        }

        wanted.set(grantKey(item), { profileId, module: item.module, action: item.action });
      }

      // Segregação de funções (catálogo): o mesmo perfil não fica com as duas permissões.
      const violation = segregationViolation([...wanted.values()].map((grant) => `${grant.module}:${grant.action}`));
      if (violation) {
        throw new ValidationError('segregation', segregationMessage(violation), { field: 'permissoes' });
      }

      // Revisão técnica de 07/11/2026 (2.1): e somando os outros perfis de cada pessoa do perfil.
      if (before.active !== false) await assertPeopleSegregated(profileId, { grants: [...wanted.values()] });

      const current = new Map((await matrixGrantsOf(profileId)).map((grant) => [grantKey(grant), grant]));
      const toGrant = [...wanted.keys()].filter((key) => !current.has(key)).map((key) => wanted.get(key));
      const toRevoke = [...current.keys()].filter((key) => !wanted.has(key)).map((key) => current.get(key));
      if (toGrant.length === 0 && toRevoke.length === 0) {
        return { profile: before, unchanged: true, granted: 0, revoked: 0 };
      }

      await assertNotSelfRestrictedGrant(identity, profileId, toGrant);

      if (toRevoke.length > 0) {
        await assertAdministratorRemains({ removedGrants: toRevoke });
      }

      if (!approval) await assertSomeoneOutsideCanDecide(identity, before); // depois das regras do administrador (mensagem mais útil)

      // b1: a matriz inteira é UM pedido (um só "de → para"). Aprovado, cada permissão vira um item da trilha, como antes.
      if (!approval) {
        await gate.ensureCanApplyNow({
          actorUserId: identity.userId,
          actorLogin: identity.login,
          module: MODULE,
          entityType: 'profile',
          entityId: profileId,
          operation: 'update',
          correlationId,
          proposal: {
            label: `Permissões do perfil ${before.code}`,
            lockKey: `profile:${profileId}`,
            before: { permissions: [...current.keys()].sort() },
            after: { permissions: [...wanted.keys()].sort() },
            routing: ACCESS_ROUTING,
            replay: { action: 'saveMatrix', args: { profileId, desired, expectedVersion } },
            affectedUserIds: await memberIdsOf(profileId),
            affectedProfileId: profileId, // revisão técnica (2.1): quem está no perfil não decide
          },
        });
      }

      const after = { ...before, version: before.version + 1 };
      await transaction(async () => {
        if (toRevoke.length > 0) {
          await assertAdministratorRemains({ removedGrants: toRevoke }); // refeita dentro da transação (concorrência)
        }

        await assertNotSelfRestrictedGrant(identity, profileId, toGrant); // refeita na transação (duas aprovações juntas)
        // A versão do perfil sobe primeiro: se outra pessoa salvou no meio, 409 e nada é gravado.
        await store.updateProfile(after, expectedVersion);
        for (const grant of toGrant) {
          await write(identity, { operation: 'grant', entityType: 'profile', entityId: profileId, correlationId, approval }, async () => {
            await store.addGrant(grant);
            return { before: null, after: grant };
          });
        }

        for (const grant of toRevoke) {
          await write(identity, { operation: 'revoke', entityType: 'profile', entityId: profileId, correlationId, approval }, async () => {
            await store.removeGrant(grant);
            return { before: grant, after: null };
          });
        }
      });

      return { profile: after, unchanged: false, granted: toGrant.length, revoked: toRevoke.length };
    },

    /**
     * Pessoas do perfil: usuários com o perfil e os que podem entrar nele. O cadastro de usuários é de core/users.
     * @returns {Promise<{ members: { userId: string, login: string|null }[], candidates: { userId: string, login: string|null }[] }>}
     */
    async listMembers(identity, profileId) {
      await authorizer.ensure(identity, MODULE, 'view');
      await requireProfile(profileId);
      const all = (await store.listUsers()).filter((user) => user.active === true);
      const withLogin = async (user) => ({ userId: user.id, login: await loginOf(user.id) });
      const members = await Promise.all(all.filter((user) => user.profileIds.includes(profileId)).map(withLogin));
      const candidates = await Promise.all(all.filter((user) => !user.profileIds.includes(profileId)).map(withLogin));
      const byLogin = (a, b) => String(a.login ?? '').localeCompare(String(b.login ?? ''), 'pt-BR');
      return { members: members.sort(byLogin), candidates: candidates.sort(byLogin) };
    },

    /**
     * Incluir (member = true) ou tirar (false) uma pessoa do perfil. Sem mudança → não grava. Tirar não pode deixar o
     * sistema sem administrador (F35-RN-007). A trilha fica no perfil ("Pessoa incluída/retirada").
     */
    async setMember(identity, profileId, userId, member, correlationId, { approval } = {}) {
      await authorizer.ensure(identity, MODULE, 'edit');
      const profile = await requireProfile(profileId);
      const user = typeof userId === 'string' ? await store.getUser(userId) : null;
      if (!user || user.active !== true) {
        throw new ValidationError('invalid-user', 'Escolha um usuário ativo.', { field: 'usuario' });
      }

      const has = user.profileIds.includes(profileId);
      if (has === (member === true)) return { unchanged: true };
      // incluir a si mesmo num perfil com permissão restrita também é dar a permissão a si mesmo
      if (member === true && userId === identity.userId && (await store.findGrants([profileId])).some(isRestrictedGrant)) {
        throw new ValidationError('self-restricted-grant', SELF_GRANT_MESSAGE, { field: 'usuario' });
      }

      // Revisão técnica de 07/11/2026 (2.1): entrar no perfil não pode juntar, na pessoa, permissões segregadas.
      if (member === true && profile.active !== false) await assertPeopleSegregated(profileId, { addUserId: userId });

      const profileIds = member === true ? [...user.profileIds, profileId] : user.profileIds.filter((id) => id !== profileId);
      if (member !== true) {
        if (profileIds.length === 0) {
          throw new ValidationError('last-group', 'A pessoa precisa ficar em pelo menos um perfil.', { field: 'usuario' });
        }

        await assertAdministratorRemains({ userOverride: { id: userId, profileIds } });
      }

      const login = await loginOf(userId);
      const person = { userId, login };
      const proposal = {
        label: `${member === true ? 'Incluir' : 'Tirar'} ${login ?? 'pessoa'} ${member === true ? 'no' : 'do'} perfil ${profile.code}`,
        lockKey: `membership:${profileId}:${userId}`,
        before: member === true ? null : person,
        after: member === true ? person : null,
        routing: ACCESS_ROUTING,
        replay: { action: 'setMember', args: { profileId, userId, member: member === true } },
        affectedUserId: userId, // quem entra ou sai do perfil não decide o pedido (revisão da E0, B1)
      };
      const operation = member === true ? 'add-member' : 'remove-member';
      return write(identity, { operation, entityType: 'profile', entityId: profileId, correlationId, proposal, approval }, async () => {
        if (member !== true) await assertAdministratorRemains({ userOverride: { id: userId, profileIds } }); // concorrência
        if (member === true && userId === identity.userId && (await store.findGrants([profileId])).some(isRestrictedGrant)) {
          throw new ValidationError('self-restricted-grant', SELF_GRANT_MESSAGE, { field: 'usuario' }); // refeita na transação
        }
        await store.saveUser({ ...user, profileIds });
        return { before: proposal.before, after: proposal.after, result: { profileId, userId, member: member === true } };
      });
    },

    async grant(identity, profileId, module, action, correlationId, { approval } = {}) {
      await authorizer.ensure(identity, MODULE, 'edit');
      requireCatalogEntry(module, action);
      const profile = await requireProfile(profileId);
      const grant = { profileId, module, action };
      await assertNotSelfRestrictedGrant(identity, profileId, [grant]);
      // Revisão técnica de 07/11/2026 (2.1): a permissão avulsa também passa pela segregação (no perfil e somando perfis).
      const withGrant = [...(await store.findGrants([profileId])), grant];
      const violation = segregationViolation(withGrant.map((g) => `${g.module}:${g.action}`));
      if (violation) throw new ValidationError('segregation', segregationMessage(violation), { field: 'permissoes' });
      if (profile.active !== false) await assertPeopleSegregated(profileId, { grants: withGrant });
      if (!approval) await assertSomeoneOutsideCanDecide(identity, profile);
      const proposal = {
        ...singleGrantProposal(profile, grant, true),
        affectedUserIds: await memberIdsOf(profileId),
        affectedProfileId: profileId,
      };
      return write(
        identity,
        { operation: 'grant', entityType: 'profile', entityId: profileId, correlationId, proposal, approval },
        async () => {
          await assertNotSelfRestrictedGrant(identity, profileId, [grant]); // refeita na transação
          await store.addGrant(grant);
          return { before: null, after: grant, result: grant };
        },
      );
    },

    async revoke(identity, profileId, module, action, correlationId, { approval } = {}) {
      await authorizer.ensure(identity, MODULE, 'edit');
      requireCatalogEntry(module, action);
      const profile = await requireProfile(profileId);
      const grant = { profileId, module, action };
      await assertAdministratorRemains({ removedGrants: [grant] });
      const proposal = singleGrantProposal(profile, grant, false);
      return write(
        identity,
        { operation: 'revoke', entityType: 'profile', entityId: profileId, correlationId, proposal, approval },
        async () => {
          await assertAdministratorRemains({ removedGrants: [grant] }); // refeita dentro da transação (concorrência)
          await store.removeGrant(grant);
          return { before: grant, after: null, result: grant };
        },
      );
    },
  });
}

/** Executor da fila (b1): reaplica a mudança aprovada como quem gerou, com as mesmas validações. */
export const accessAdminExecutor = (service) => (request, approval) => {
  const identity = { userId: request.requestedBy, login: request.requestedByLogin };
  const { action, args } = request.replay;
  const options = { approval };
  if (action === 'createProfile') return service.createProfile(identity, args, request.correlationId, options);
  if (action === 'setProfileActive') {
    return service.setProfileActive(identity, args.profileId, args.active, args.expectedVersion, request.correlationId, options);
  }

  if (action === 'saveMatrix')
    return service.saveMatrix(identity, args.profileId, args.desired, args.expectedVersion, request.correlationId, options);
  if (action === 'grant') return service.grant(identity, args.profileId, args.module, args.action, request.correlationId, options);
  if (action === 'revoke') return service.revoke(identity, args.profileId, args.module, args.action, request.correlationId, options);
  if (action === 'setMember') return service.setMember(identity, args.profileId, args.userId, args.member, request.correlationId, options);
  throw new TypeError(`Ação desconhecida na fila: ${action}`);
};

/** Rótulo do módulo para telas e histórico ("Cadastro de colaboradores"); desconhecido → o próprio código. */
export const moduleLabel = (module) => MODULES[module]?.label ?? module;
