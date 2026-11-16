// Contratos das portas com os adaptadores Prisma em MySQL 8.4 real (banco descartável pulso_test_*, migrations aplicadas).
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { defineCredentialContracts, defineStoreContractRegressions, defineStoreContracts } from '../contracts/store-contracts.js';
import { createPrismaCredentialStore } from '../../src/server/adapters/prisma/prisma-credential-store.js';
import { ConcurrencyError, PendingChangeExistsError } from '../../src/server/core/shared/errors.js';
import { createTestDatabase } from '../helpers/test-database.js';
import { createPrismaContext } from '../../src/server/adapters/prisma/prisma-context.js';
import { createPrismaAccessStore } from '../../src/server/adapters/prisma/prisma-access-store.js';
import { createPrismaAuditStore } from '../../src/server/adapters/prisma/prisma-audit-store.js';
import { createPrismaApprovalStore } from '../../src/server/adapters/prisma/prisma-approval-store.js';

let database;
before(async () => {
  database = await createTestDatabase();
});
after(async () => {
  await database?.drop();
});

const TABLES = ['user_profiles', 'profile_grants', 'users', 'profiles', 'approval_requests'];

/** Cada contrato começa com tabelas vazias (a trilha de auditoria não pode ser apagada: recria-se o banco só para ela). */
async function clean() {
  for (const table of TABLES) {
    await database.prisma.$executeRawUnsafe(`DELETE FROM \`${table}\``);
  }
}

const prismaStores = async () => {
  await clean();
  const context = createPrismaContext(database.prisma);
  let audit = createPrismaAuditStore(context);
  // A trilha é append-only (trigger): para o contrato da auditoria, um banco novo isolado.
  let auditDatabase = null;
  return {
    access: createPrismaAccessStore(context),
    approvals: createPrismaApprovalStore(context),
    get audit() {
      return {
        async append(entry) {
          auditDatabase ??= await createTestDatabase();
          audit = createPrismaAuditStore(createPrismaContext(auditDatabase.prisma));
          return audit.append(entry);
        },
        list: (filter) => audit.list(filter),
        listPage: (filter) => audit.listPage(filter),
      };
    },
    cleanup: async () => auditDatabase?.drop(),
  };
};

defineStoreContracts('prisma/mysql', prismaStores);
defineStoreContractRegressions('prisma/mysql', prismaStores);
defineCredentialContracts('prisma/mysql', async () => {
  await clean();
  const context = createPrismaContext(database.prisma);
  return { access: createPrismaAccessStore(context), credentials: createPrismaCredentialStore(context) };
});

test('[prisma/mysql] E9: histórico de senhas provisórias append-only NO BANCO — UPDATE e DELETE por SQL direto são recusados', async () => {
  const credentials = createPrismaCredentialStore(createPrismaContext(database.prisma));
  const id = `e9-sql-${Math.random().toString(36).slice(2, 10)}`;
  await credentials.recordIssuance({ id, userId: 'u-sql', issuedBy: 'u-admin', issuedAt: '2026-11-13T12:00:00.000Z' });
  const sql = await database.sql();
  try {
    await assert.rejects(sql.query('UPDATE password_issuances SET issued_by = ? WHERE id = ?', ['outro', id]), /append-only/);
    await assert.rejects(sql.query('DELETE FROM password_issuances WHERE id = ?', [id]), /append-only/);
  } finally {
    await sql.end();
  }
});

test('[prisma/mysql] trilha append-only NO BANCO: UPDATE e DELETE por SQL direto são recusados', async () => {
  const store = createPrismaAuditStore(createPrismaContext(database.prisma));
  await store.append({
    id: 'a-sql',
    occurredAt: '2026-10-08T12:00:00.000Z',
    actorUserId: 'u1',
    operation: 'update',
    entityType: 'user',
    entityId: 'u-sql',
    before: null,
    after: { active: false },
    sensitiveFields: [],
    correlationId: 'corr',
    context: {},
  });
  const sql = await database.sql();
  try {
    await assert.rejects(sql.query("UPDATE audit_entries SET actor_user_id = 'outro' WHERE id = 'a-sql'"), /append-only/);
    await assert.rejects(sql.query("DELETE FROM audit_entries WHERE id = 'a-sql'"), /append-only/);
  } finally {
    await sql.end();
  }

  assert.equal((await store.list({ entityId: 'u-sql' }))[0].actorUserId, 'u1');
});

test('[prisma/mysql] system_key imutável NO BANCO: UPDATE por SQL direto é recusado', async () => {
  await clean();
  const access = createPrismaAccessStore(createPrismaContext(database.prisma));
  await access.insertProfile({ id: 'p-op', systemKey: 'system:operador', code: 'OPERADOR', name: 'Operador', active: true, version: 1 });
  await access.insertProfile({ id: 'p-x', systemKey: null, code: 'X', name: 'X', active: true, version: 1 });
  const sql = await database.sql();
  try {
    await assert.rejects(sql.query("UPDATE profiles SET system_key = NULL WHERE id = 'p-op'"), /imutavel/);
    await assert.rejects(sql.query("UPDATE profiles SET system_key = 'system:operador2' WHERE id = 'p-x'"), /imutavel/);
    await sql.query("UPDATE profiles SET name = 'Operador renomeado' WHERE id = 'p-op'");
  } finally {
    await sql.end();
  }
});

test('[prisma/mysql] uma pendência por registro NO BANCO: índice único em pending_lock (dois envios simultâneos, um só passa)', async () => {
  await clean();
  const approvals = createPrismaApprovalStore(createPrismaContext(database.prisma));
  const request = (id) => ({
    id,
    module: 'access-profiles',
    entityType: 'profile',
    entityId: 'p1',
    operation: 'update',
    lockKey: 'profile:p1',
    pendingLock: 'profile:p1',
    label: 'Permissões do perfil X',
    status: 'pending',
    requestedBy: 'u1',
    requestedByLogin: 'admin.ficticio',
    requestedAt: '2026-10-08T12:00:00.000Z',
    decidedAt: null,
    reason: null,
    correlationId: `c-${id}`,
    version: 1,
    payload: { steps: [] },
  });
  const results = await Promise.allSettled([approvals.insert(request('r1')), approvals.insert(request('r2'))]);
  assert.deepEqual(results.map((result) => result.status).sort(), ['fulfilled', 'rejected']);
  const rejected = results.find((result) => result.status === 'rejected').reason;
  assert.ok(rejected instanceof PendingChangeExistsError);
  assert.equal((await approvals.list()).length, 1);
});

test('[prisma/mysql] dois contextos sobre o mesmo cliente enxergam a MESMA transação (rollback desfaz as duas escritas)', async () => {
  await clean();
  const first = createPrismaContext(database.prisma);
  const second = createPrismaContext(database.prisma);
  assert.equal(first, second);
  const access = createPrismaAccessStore(second);
  await assert.rejects(
    first.transaction(async () => {
      await access.insertProfile({ id: 'p-tx', systemKey: null, code: 'TX', name: 'Transação', active: true, version: 1 });
      throw new Error('falha depois de gravar');
    }),
    /falha depois de gravar/,
  );
  assert.equal(await access.getProfile('p-tx'), null);
});

test('[prisma/mysql] erro comum com "1205"/"deadlock" no texto NÃO vira conflito de concorrência', async () => {
  const context = createPrismaContext(database.prisma);
  await assert.rejects(
    context.transaction(async () => {
      throw new Error('Linha 1205: valor inválido (deadlock no texto do usuário)');
    }),
    (error) => !(error instanceof ConcurrencyError) && /Linha 1205/.test(error.message),
  );
});

test('[prisma/mysql] triggers append-only instalados; TRUNCATE/DROP TRIGGER só são barrados por usuário de menor privilégio (limite documentado)', async () => {
  const sql = await database.sql();
  try {
    const [[{ triggers }]] = await sql.query(
      "SELECT COUNT(*) AS triggers FROM information_schema.TRIGGERS WHERE TRIGGER_SCHEMA = DATABASE() AND EVENT_OBJECT_TABLE = 'audit_entries'",
    );
    assert.equal(Number(triggers), 2);
  } finally {
    await sql.end();
  }
});
