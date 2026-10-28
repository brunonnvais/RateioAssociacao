// Ambiente de teste com o seed do acesso, usuários FICTÍCIOS (os mesmos de scripts/lib/fictitious-users.js: dois ADMIN e um
// por perfil oficial), portão que aplica direto (só test) e auditoria em memória.
// A identidade fake é só { userId }: perfis e permissões vêm sempre do repositório (como na sessão real).
import { createAuthorizer, unionOfActiveProfiles } from '../../src/server/core/access/authorizer.js';
import { applyInitialAccessSeed } from '../../src/server/core/access/seed.js';
import { createAuditTrail } from '../../src/server/core/audit/audit-trail.js';
import { createProvisionalDirectGate } from '../../src/server/core/audit/change-gate.js';
import { createMemoryAccessStore } from '../../src/server/adapters/memory/memory-access-store.js';
import { createMemoryAuditStore } from '../../src/server/adapters/memory/memory-audit-store.js';
import { createMemoryTransaction } from '../../src/server/adapters/memory/memory-transaction.js';
import { fixedClock, sequentialIds } from './synthetic.js';

/** Login de cada um: `<chave>.ficticio` (admin2 = o segundo ADMIN, que aprova o que o primeiro pede). */
export const USERS = Object.freeze({
  admin: { id: 'u-admin', profile: 'ADMIN' },
  admin2: { id: 'u-admin2', profile: 'ADMIN' },
  operador: { id: 'u-operador', profile: 'OPERADOR' },
  aprovador: { id: 'u-aprovador', profile: 'APROVADOR' },
  financeiro: { id: 'u-financeiro', profile: 'FINANCEIRO' },
  diretoria: { id: 'u-diretoria', profile: 'DIRETORIA' },
});

export async function createAccessWorld() {
  const store = createMemoryAccessStore();
  const profileIds = await applyInitialAccessSeed(store, sequentialIds('profile'));
  for (const user of Object.values(USERS)) {
    await store.saveUser({ id: user.id, active: true, profileIds: [profileIds.get(user.profile)] });
  }

  const auditStore = createMemoryAuditStore();
  const audit = createAuditTrail({ store: auditStore, clock: fixedClock, newId: sequentialIds('audit') });
  const gateRequests = [];
  const gate = createProvisionalDirectGate({ environment: 'test', onRequest: (request) => gateRequests.push(request) });
  // Transação em memória compartilhada: inclui o acesso, a auditoria e cada repositório registrado com track().
  const trackedStores = [store, auditStore];

  return {
    store,
    profileIds,
    authorizer: createAuthorizer({ store, combineProfiles: unionOfActiveProfiles }),
    audit,
    auditStore, // leitura paginada da trilha
    gate,
    gateRequests,
    transaction: createMemoryTransaction(trackedStores),
    /** Registra um repositório na transação do teste e o devolve. */
    track: (repository) => {
      trackedStores.push(repository);
      return repository;
    },
    /** @param {keyof typeof USERS} key */
    identity: (key) => ({ userId: USERS[key].id }),
  };
}
