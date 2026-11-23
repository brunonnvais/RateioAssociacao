// Ambiente de teste da fila de aprovação: seed do acesso, usuários FICTÍCIOS (<chave>.ficticio), repositórios em memória
// e o portão da FILA (não o que aplica direto). Os casos de uso registram os executores como na composição.
import { createAccessWorld, USERS } from './access-world.js';
import { createApprovalService } from '../../src/server/core/approvals/approval-service.js';
import { createApprovalQueueGate } from '../../src/server/core/approvals/approval-queue-gate.js';
import { accessAdminExecutor, createAccessAdminService } from '../../src/server/core/access/access-admin-service.js';
import { createMemoryApprovalStore } from '../../src/server/adapters/memory/memory-approval-store.js';
import { createMemoryCredentialStore } from '../../src/server/adapters/memory/memory-credential-store.js';
import { createUserAdminService, userAdminExecutor } from '../../src/server/core/users/user-admin-service.js';
import { sequentialIds } from './synthetic.js';
import { ValidationError } from '../../src/server/core/shared/errors.js';

/** E9 (1.1): o que o teste digita como a própria senha ao gerar uma provisória nesta fila (os fictícios não têm senha). */
export const SENHA_DE_CONFIRMACAO = 'confirmo-a-minha-senha';

/**
 * @param {{ now?: () => Date, approvalClock?: () => Date, randomInt?: (max: number) => number }} [options]
 *   now: relógio das regras de senha (validade da provisória). approvalClock: relógio da fila.
 */
export async function createApprovalWorld({
  now = () => new Date('2026-10-15T12:00:00.000Z'),
  approvalClock = undefined,
  randomInt = undefined,
  selfApproval = false, // E9.4.1 (DA-83): a autoaprovação da homologação
} = {}) {
  const world = await createAccessWorld();
  const approvalStore = world.track(createMemoryApprovalStore());
  const credentials = world.track(createMemoryCredentialStore({ accessStore: world.store, clock: now }));
  // Os usuários fictícios já têm login (sem senha: a fila não precisa dela). Os criados pelo teste ganham o próprio.
  for (const [key, user] of Object.entries(USERS)) {
    await credentials.setCredentials(user.id, `${key}.ficticio`, null);
  }

  const users = {
    loginOf: async (userId) => credentials.findLoginByUserId(userId),
    isActive: async (userId) => (await world.store.getUser(userId))?.active === true,
    // revisão da E0 (A1): quem gerou a senha provisória (como o user-directory da composição)
    passwordIssuedBy: async (userId) => (await credentials.findAccount(userId))?.passwordIssuedBy ?? null,
    issuancesFor: async (userId) => credentials.issuancesFor(userId), // E9 (1.1): o histórico, como o user-directory
    profileIdsOf: async (userId) => (await world.store.getUser(userId))?.profileIds ?? [], // E9 (revisão independente, 5)
  };
  const approvals = createApprovalService({
    store: approvalStore,
    users,
    authorizer: world.authorizer,
    audit: world.audit,
    transaction: world.transaction,
    newId: sequentialIds('pedido'),
    selfApproval,
    ...(approvalClock ? { clock: approvalClock } : {}),
  });
  const gate = createApprovalQueueGate({ approvals });
  const deps = { authorizer: world.authorizer, gate, audit: world.audit, transaction: world.transaction };
  const access = createAccessAdminService({ ...deps, store: world.store, users });
  approvals.registerExecutor('access-profiles', accessAdminExecutor(access));
  const usersService = createUserAdminService({
    ...deps,
    accessStore: world.store,
    credentials,
    clock: now,
    newId: sequentialIds('usuario'),
    ...(randomInt ? { randomInt } : {}),
    // E9 (1.1): os fictícios desta fila não têm senha; a confirmação de quem gera é o valor de teste SENHA_DE_CONFIRMACAO.
    confirmPassword: async (_identity, typed) => {
      if (typed !== SENHA_DE_CONFIRMACAO) throw new ValidationError('wrong-password', 'A sua senha não confere.', { field: 'senhaAtual' });
    },
  });
  approvals.registerExecutor('users', userAdminExecutor(usersService));

  /** Identidade com o login (como a sessão real). */
  const as = (key) => ({ userId: USERS[key].id, login: `${key}.ficticio` });
  return { world, approvals, approvalStore, access, gate, users, as, credentials, usersService };
}
