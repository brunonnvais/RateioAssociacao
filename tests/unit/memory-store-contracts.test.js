// Contratos das portas com os repositórios em memória (os mesmos rodam com Prisma em tests/integration).
import { defineCredentialContracts, defineStoreContractRegressions, defineStoreContracts } from '../contracts/store-contracts.js';
import { createMemoryCredentialStore } from '../../src/server/adapters/memory/memory-credential-store.js';
import { createMemoryAccessStore } from '../../src/server/adapters/memory/memory-access-store.js';
import { createMemoryAuditStore } from '../../src/server/adapters/memory/memory-audit-store.js';
import { createMemoryApprovalStore } from '../../src/server/adapters/memory/memory-approval-store.js';

const memoryStores = async () => ({
  access: createMemoryAccessStore(),
  audit: createMemoryAuditStore(),
  approvals: createMemoryApprovalStore(),
});

defineStoreContracts('memória', memoryStores);
defineStoreContractRegressions('memória', memoryStores);
defineCredentialContracts('memória', async () => {
  const access = createMemoryAccessStore();
  return { access, credentials: createMemoryCredentialStore({ accessStore: access }) };
});
