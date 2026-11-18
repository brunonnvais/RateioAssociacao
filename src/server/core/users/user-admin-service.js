// Usuários (base: PeopleFlow b5). O ADMIN cria o login (e-mail corporativo) com os perfis; criar e inativar/reativar passam
// pela fila de aprovação (K06): quem pede não aprova. Sem envio de e-mail nesta versão (DA-29), a senha provisória NÃO vai
// por e-mail: depois de aprovado, o usuário nasce SEM senha (não entra) e um ADMIN gera a senha provisória (DA-39), que
// aparece UMA vez na tela de quem gerou para ser entregue à pessoa; vale 24 h e a troca é obrigatória no 1º acesso.
// A senha nunca fica no pedido nem na trilha (a trilha registra só que uma provisória foi gerada, por quem e quando).
import { randomInt as cryptoRandomInt, randomUUID } from 'node:crypto';
import { applyChange } from '../shared/apply-change.js';
import { accessInvariantProblem } from '../access/access-invariants.js';
import { personSegregationMessage, personViolation } from '../access/segregation.js';
import { NotFoundError, ValidationError } from '../shared/errors.js';
import { defineGrid, parseGridQuery, projectRow } from '../grid/grid.js';
import { countMatching, pageOf } from '../grid/in-memory.js';
import { LOGIN_MAX_LENGTH, normalizeLogin } from '../auth/authentication-service.js';
import { hashPassword } from '../auth/password.js';
import {
  PASSWORD_HISTORY_SIZE,
  TEMPORARY_PASSWORD_HOURS,
  TEMPORARY_PASSWORD_WATCH_DAYS,
  generateTemporaryPassword,
} from '../auth/password-policy.js';

const MODULE = 'users';
const ACCESS_ROUTING = Object.freeze({ steps: [Object.freeze({ kind: 'access' })] });
/** Login = e-mail corporativo (identifica a pessoa; o sistema não envia e-mail). Sem espaço nem ( ) , ; : " < >. */
export const LOGIN_FORMAT = /^[^\s@()<>,;:"]+@[^\s@()<>,;:"]+\.[^\s@()<>,;:"]+$/;

export const USER_GRID = defineGrid({
  id: 'usuarios',
  columns: [
    { key: 'email', label: 'E-mail', type: 'text', field: 'login', filter: true, searchable: true, principal: true },
    { key: 'perfis', label: 'Perfis', type: 'text', field: 'profiles', filter: true, searchable: true },
    {
      key: 'senha',
      label: 'Senha',
      type: 'list',
      field: 'password',
      filter: true,
      options: [
        { value: 'definitiva', stored: 'final', label: 'Definitiva' },
        { value: 'provisoria', stored: 'temporary', label: 'Provisória (1º acesso pendente)' },
        { value: 'sem-senha', stored: 'none', label: 'Sem senha (gerar a provisória)' },
      ],
    },
    {
      key: 'situacao',
      label: 'Situação',
      type: 'list',
      field: 'status',
      filter: true,
      options: [
        { value: 'ativo', stored: 'active', label: 'Ativo' },
        { value: 'inativo', stored: 'inactive', label: 'Inativo' },
      ],
    },
  ],
  defaultSort: { key: 'email', direction: 'asc' },
});

const passwordState = (account) => (!account.passwordHash ? 'none' : account.mustChangePassword ? 'temporary' : 'final');

/**
 * @param {{ accessStore: object, credentials: object, authorizer: object, gate: object, audit: object, transaction?: Function,
 *           clock?: () => Date, newId?: () => string, randomInt?: (max: number) => number,
 *           confirmPassword: (identity: object, password: string) => Promise<void> }} deps
 *   clock — relógio das regras de senha (validade da provisória); a trilha usa o relógio real.
 *   confirmPassword — confere a senha de quem gera a provisória (E9, revisão de 07/11/2026, 1.1).
 */
export function createUserAdminService({
  accessStore,
  credentials,
  authorizer,
  gate,
  audit,
  transaction = (work) => work(),
  clock = () => new Date(),
  newId = randomUUID,
  randomInt = cryptoRandomInt,
  confirmPassword,
}) {
  if (typeof confirmPassword !== 'function') throw new TypeError('createUserAdminService exige confirmPassword (E9, 1.1).');
  const write = (identity, change, persist) =>
    applyChange(
      { gate, audit, transaction },
      { actorUserId: identity.userId, actorLogin: identity.login, module: MODULE, entityType: 'user', ...change },
      persist,
    );

  async function profilesOf(profileIds) {
    const profiles = await accessStore.getProfiles(profileIds);
    return profiles.sort((a, b) => a.code.localeCompare(b.code));
  }

  async function snapshotOf(user, account) {
    return {
      login: account?.login ?? null,
      profiles: (await profilesOf(user.profileIds)).map((profile) => profile.code),
      active: user.active === true,
    };
  }

  /** Inativar um usuário não pode deixar o acesso sem administrador nem a fila sem dois aprovadores (access-invariants.js). */
  async function assertAdministratorRemains(userId) {
    const [users, profiles, grants] = await Promise.all([accessStore.listUsers(), accessStore.listProfiles(), accessStore.listGrants()]);
    const simulated = users.map((user) => (user.id === userId ? { ...user, active: false } : user));
    const problem = accessInvariantProblem({ users: simulated, profiles, grants });
    if (problem) throw new ValidationError(problem.code, problem.message);
  }

  async function requireUser(userId) {
    const user = typeof userId === 'string' ? await accessStore.getUser(userId) : null;
    if (!user) throw new NotFoundError();
    return user;
  }

  return Object.freeze({
    /** Lista no grid padrão, em memória (poucos usuários). */
    async list(identity, entries) {
      await authorizer.ensure(identity, MODULE, 'view');
      const rows = [];
      for (const user of await accessStore.listUsers()) {
        const account = await credentials.findAccount(user.id);
        if (!account) continue;
        rows.push({
          id: user.id,
          login: account.login,
          profiles: (await profilesOf(user.profileIds)).map((profile) => profile.code).join(', '),
          password: passwordState(account),
          status: user.active ? 'active' : 'inactive',
        });
      }

      const columns = USER_GRID.columns;
      const query = parseGridQuery(entries, columns, { defaultSort: USER_GRID.defaultSort });
      return {
        columns,
        rows: pageOf(rows, { ...query, fields: columns.map((column) => column.field) }).map((row) => projectRow(row, columns)),
        page: query.page,
        pageSize: query.pageSize,
        total: countMatching(rows, query),
        sort: { key: query.sort.key, direction: query.sort.direction },
        canCreate: await authorizer.can(identity, MODULE, 'create'),
      };
    },

    async get(identity, userId) {
      await authorizer.ensure(identity, MODULE, 'view');
      const user = await requireUser(userId);
      const account = await credentials.findAccount(userId);
      if (!account) throw new NotFoundError();
      const canEdit = await authorizer.can(identity, MODULE, 'edit');
      return {
        user,
        login: account.login,
        profiles: await profilesOf(user.profileIds),
        password: passwordState(account),
        canEdit,
        // DA-39: gerar a provisória — quem edita usuários, para usuário ativo que não é ele mesmo
        canIssuePassword: canEdit && user.active === true && userId !== identity.userId,
      };
    },

    /** Perfis ativos que podem ser escolhidos ao criar o usuário. */
    async profileOptions(identity) {
      await authorizer.ensure(identity, MODULE, 'create');
      return (await accessStore.listProfiles()).filter((profile) => profile.active === true).sort((a, b) => a.code.localeCompare(b.code));
    },

    /** Criar usuário: vira pedido; aprovado, nasce sem senha (DA-39: a provisória é gerada depois, por um ADMIN). */
    async create(identity, { email, profileIds }, correlationId, { approval } = {}) {
      await authorizer.ensure(identity, MODULE, 'create');
      const login = normalizeLogin(email);
      const errors = [];
      if (login === '') errors.push({ field: 'email', code: 'required', message: 'Informe o e-mail corporativo.' });
      else if (login.length > LOGIN_MAX_LENGTH || !LOGIN_FORMAT.test(login)) {
        errors.push({
          field: 'email',
          code: 'invalid-email',
          message: 'Informe um e-mail válido (ex.: nome@empresa.com.br), sem espaço nem os caracteres ( ) , ; : " < >',
        });
      } else if (await credentials.isLoginTaken(login)) {
        errors.push({ field: 'email', code: 'duplicate-login', message: 'Já existe um usuário com este e-mail.' });
      }

      const ids = Array.isArray(profileIds) ? [...new Set(profileIds.filter((id) => typeof id === 'string'))] : [];
      const profiles = ids.length > 0 ? (await accessStore.getProfiles(ids)).filter((profile) => profile.active === true) : [];
      if (ids.length === 0 || profiles.length !== ids.length) {
        errors.push({ field: 'perfis', code: 'invalid-profiles', message: 'Escolha pelo menos um perfil ativo.' });
      }

      if (errors.length > 0) throw new ValidationError(errors[0].code, errors[0].message, { field: errors[0].field, errors });
      // Revisão independente da E9 (2): criar já com perfis que somam permissões segregadas (DA-41) é recusado.
      const createViolation = await personViolation(accessStore, ids);
      if (createViolation) {
        throw new ValidationError('segregation', personSegregationMessage(createViolation, login), { field: 'perfis' });
      }

      const after = { login, profiles: profiles.map((profile) => profile.code).sort(), active: true };
      const id = newId();
      return write(
        identity,
        {
          operation: 'create',
          entityId: approval ? id : null,
          correlationId,
          approval,
          proposal: {
            label: `Novo usuário ${login}`,
            lockKey: `user-login:${login}`,
            before: null,
            after,
            routing: ACCESS_ROUTING,
            replay: { action: 'create', args: { email: login, profileIds: ids } },
          },
        },
        async () => {
          await accessStore.saveUser({ id, active: true, profileIds: ids });
          await credentials.setCredentials(id, login, null);
          return { before: null, after, result: { id } };
        },
      );
    },

    /** Inativar/reativar. Inativar derruba a sessão na próxima requisição; nunca deixa o sistema sem administrador. */
    async setActive(identity, userId, active, correlationId, { approval } = {}) {
      await authorizer.ensure(identity, MODULE, 'edit');
      const user = await requireUser(userId);
      if (user.active === (active === true)) return { unchanged: true };
      if (active !== true) {
        if (userId === identity.userId) throw new ValidationError('self-deactivate', 'Você não pode inativar o seu próprio usuário.');
        await assertAdministratorRemains(userId);
      }

      const account = await credentials.findAccount(userId);
      // Revisão independente da E9 (2): reativar não devolve a alguém a soma de permissões segregadas (DA-41).
      const reactivation = active === true ? await personViolation(accessStore, user.profileIds) : null;
      if (reactivation) {
        throw new ValidationError('segregation', personSegregationMessage(reactivation, account?.login ?? 'a pessoa'), {
          field: 'perfis',
        });
      }
      const before = await snapshotOf(user, account);
      const after = { ...before, active: active === true };
      return write(
        identity,
        {
          operation: 'update',
          entityId: userId,
          correlationId,
          approval,
          proposal: {
            label: `${active === true ? 'Reativar' : 'Inativar'} o usuário ${account?.login ?? ''}`.trim(),
            lockKey: `user:${userId}`,
            before,
            after,
            routing: ACCESS_ROUTING,
            replay: { action: 'setActive', args: { userId, active: active === true } },
            affectedUserId: userId, // quem é inativado ou reativado não decide o próprio pedido (revisão da E0, B1)
          },
        },
        async () => {
          if (active !== true) await assertAdministratorRemains(userId); // refeita na transação (concorrência)
          await accessStore.saveUser({ ...user, active: active === true });
          await credentials.bumpSessionVersion(userId); // inativo: a sessão cai na próxima requisição
          return { before, after, result: { id: userId } };
        },
      );
    },

    /**
     * DA-39: gera uma senha provisória NOVA (a anterior deixa de valer) e a devolve UMA vez para quem gerou entregar à pessoa.
     * Direto, sem a fila: entrega de credencial a um usuário cujo acesso já foi aprovado (como o reenvio de acesso do
     * PeopleFlow, U-1). Ninguém gera para si mesmo. Senha, sessão e trilha (nunca a senha) na mesma transação.
     * E9 (revisão de 07/11/2026, 1.1): quem gera confirma a PRÓPRIA senha antes (senhaAtual), e a geração entra no histórico
     * (password_issuances), que a fila de aprovação usa para barrar quem viu a senha de decidir os pedidos da pessoa.
     * @returns {Promise<{ id: string, login: string, temporaryPassword: string, expiresAt: string }>}
     */
    async issueTemporaryPassword(identity, userId, correlationId, { senhaAtual } = {}) {
      await authorizer.ensure(identity, MODULE, 'edit');
      if (userId === identity.userId) {
        throw new ValidationError(
          'self-issue',
          'Você não pode gerar senha provisória para o seu próprio usuário: peça a outro administrador.',
        );
      }

      await confirmPassword(identity, senhaAtual);
      const issuedAt = clock();
      const temporary = generateTemporaryPassword(randomInt);
      const expiresAt = new Date(issuedAt.getTime() + TEMPORARY_PASSWORD_HOURS * 3_600_000).toISOString();
      const passwordHash = await hashPassword(temporary);
      const login = await transaction(async () => {
        const user = await requireUser(userId);
        const account = await credentials.findAccount(userId);
        if (!account) throw new NotFoundError();
        if (user.active !== true) throw new ValidationError('inactive-user', 'O usuário está inativo: reative-o antes de gerar a senha.');
        await credentials.setPassword(userId, {
          passwordHash,
          passwordHistory: account.passwordHash
            ? [account.passwordHash, ...(account.passwordHistory ?? [])].slice(0, PASSWORD_HISTORY_SIZE - 1)
            : [],
          passwordChangedAt: null,
          mustChangePassword: true,
          temporaryPasswordExpiresAt: expiresAt,
          // Revisão da E0 (A1): quem gerou viu a senha. Este usuário nunca decide pedidos de quem gerou (approval-service).
          passwordIssuedBy: identity.userId,
        });
        await credentials.recordIssuance({ id: newId(), userId, issuedBy: identity.userId, issuedAt: issuedAt.toISOString() });
        await credentials.bumpSessionVersion(userId); // sessão aberta com a senha anterior cai
        await audit.record({
          actorUserId: identity.userId,
          operation: 'update',
          entityType: 'user',
          entityId: userId,
          before: { passwordState: passwordState(account) },
          after: { passwordState: 'temporary', temporaryPasswordExpiresAt: expiresAt, passwordIssuedBy: identity.userId },
          correlationId,
          context: { actorLogin: identity.login, origin: 'issue-temporary-password', exception: 'DA-39' },
        });
        return account.login;
      });
      return { id: userId, login, temporaryPassword: temporary, expiresAt };
    },

    /**
     * E9 (revisão de 07/11/2026, 1.1): aviso aos administradores — as senhas provisórias geradas nos últimos
     * TEMPORARY_PASSWORD_WATCH_DAYS dias, com quem gerou (as do próprio administrador vêm marcadas).
     * @returns {Promise<Array<{ usuario: string, geradaPor: string, em: string, porVoce: boolean }>>}
     */
    async recentIssuances(identity) {
      await authorizer.ensure(identity, MODULE, 'edit');
      const since = new Date(clock().getTime() - TEMPORARY_PASSWORD_WATCH_DAYS * 86_400_000).toISOString();
      const out = [];
      for (const row of await credentials.issuancesSince(since)) {
        out.push({
          usuario: (await credentials.findLoginByUserId(row.userId)) ?? '(usuário removido)',
          geradaPor: (await credentials.findLoginByUserId(row.issuedBy)) ?? '(usuário removido)',
          em: row.issuedAt,
          porVoce: row.issuedBy === identity.userId,
        });
      }

      return out;
    },
  });
}

/** Executor da fila: reaplica a ação aprovada como quem gerou. */
export const userAdminExecutor = (service) => (request, approval) => {
  const identity = { userId: request.requestedBy, login: request.requestedByLogin };
  const { action, args } = request.replay;
  const options = { approval };
  if (action === 'create') return service.create(identity, args, request.correlationId, options);
  if (action === 'setActive') return service.setActive(identity, args.userId, args.active, request.correlationId, options);
  throw new TypeError(`Ação desconhecida na fila: ${action}`);
};
