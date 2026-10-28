// F37 — trilha de auditoria e portão de alteração (D10: dupla checagem). Base: PeopleFlow F37.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createAuditTrail, MASK } from '../../../src/server/core/audit/audit-trail.js';
import { createApprovalRequiredGate, createProvisionalDirectGate, selectChangeGate } from '../../../src/server/core/audit/change-gate.js';
import { createLogger } from '../../../src/server/logger.js';
import { applyChange } from '../../../src/server/core/shared/apply-change.js';
import { AccessDeniedError, ChangeNotApprovedError } from '../../../src/server/core/shared/errors.js';
import { createMemoryAuditStore } from '../../../src/server/adapters/memory/memory-audit-store.js';
import { createApprovalQueueGate } from '../../../src/server/core/approvals/approval-queue-gate.js';
import { createAuditQueryService } from '../../../src/server/core/audit/audit-query-service.js';
import { createAccessWorld } from '../../helpers/access-world.js';

const fixedClock = () => new Date('2026-10-07T15:30:00-03:00');

function newTrail() {
  const store = createMemoryAuditStore();
  let sequence = 0;
  return { store, audit: createAuditTrail({ store, clock: fixedClock, newId: () => `audit-${(sequence += 1)}` }) };
}

const baseEntry = {
  actorUserId: 'user-admin',
  operation: 'update',
  entityType: 'user',
  entityId: 'u-1',
  correlationId: 'corr-1',
};

test('F37-TC-001 registra ator, instante UTC, operação, entidade, identificador, antes, depois e correlation ID', async () => {
  const { audit } = newTrail();
  const entry = await audit.record({ ...baseEntry, before: { profile: 'Operador' }, after: { profile: 'Financeiro' } });

  assert.equal(entry.actorUserId, 'user-admin');
  assert.equal(entry.occurredAt, '2026-10-07T18:30:00.000Z');
  assert.equal(entry.operation, 'update');
  assert.equal(entry.entityType, 'user');
  assert.equal(entry.entityId, 'u-1');
  assert.deepEqual(entry.before, { profile: 'Operador' });
  assert.deepEqual(entry.after, { profile: 'Financeiro' });
  assert.equal(entry.correlationId, 'corr-1');
});

test('F37-TC-002 correlation ID, ator e operação são obrigatórios', async () => {
  const { audit } = newTrail();
  await assert.rejects(audit.record({ ...baseEntry, correlationId: ' ' }), /correlation ID/);
  await assert.rejects(audit.record({ ...baseEntry, actorUserId: '' }), /ator/);
  await assert.rejects(audit.record({ ...baseEntry, operation: 'drop' }), /desconhecida/);
});

test('F37-TC-003 append-only: a porta não tem update/delete e os registros são imutáveis', async () => {
  const { store, audit } = newTrail();
  const entry = await audit.record({ ...baseEntry, after: { profile: 'Operador' } });

  assert.equal(typeof store.update, 'undefined');
  assert.equal(typeof store.delete, 'undefined');
  assert.throws(() => {
    entry.after.profile = 'adulterado';
  }, TypeError);

  const [stored] = await audit.list({ entityId: 'u-1' });
  assert.throws(() => {
    stored.actorUserId = 'outro';
  }, TypeError);
  assert.equal((await audit.list()).length, 1);
});

test('F37-TC-004 registro CANÔNICO preserva antes/depois reais e classifica os campos sensíveis', async () => {
  const { audit } = newTrail();
  const entry = await audit.record({
    ...baseEntry,
    before: { profile: 'Operador', valor: 4000 },
    after: { profile: 'Operador', valor: 5000 },
    sensitiveFields: ['valor'],
  });

  assert.equal(entry.before.valor, 4000);
  assert.equal(entry.after.valor, 5000);
  assert.deepEqual(entry.sensitiveFields, ['valor']);
  const [stored] = await audit.list();
  assert.equal(stored.after.valor, 5000, 'o valor auditável não é perdido');
});

test('F37-TC-011 projeção de leitura: sem a permissão de valores sensíveis (que nem existe no catálogo do E0), o valor chega mascarado', async () => {
  const world = await createAccessWorld();
  await world.audit.record({ ...baseEntry, before: { valor: 4000 }, after: { valor: 5000, profile: 'U' }, sensitiveFields: ['valor'] });
  const query = createAuditQueryService({ audit: world.audit, authorizer: world.authorizer });

  const [masked] = await query.list(world.identity('diretoria'));
  assert.equal(masked.after.valor, MASK);
  assert.equal(masked.after.profile, 'U');
  assert.ok(!JSON.stringify(masked).includes('5000') && !JSON.stringify(masked).includes('4000'));

  // Falha segura: uma linha de permissão gravada para um módulo fora do catálogo não libera nada.
  await world.store.addGrant({ profileId: world.profileIds.get('DIRETORIA'), module: 'audit-sensitive', action: 'view' });
  const [still] = await query.list(world.identity('diretoria'));
  assert.equal(still.after.valor, MASK);

  // A projeção não altera o registro canônico.
  const [canonical] = await world.audit.list();
  assert.equal(canonical.after.valor, 5000);
});
test('F37-TC-012 log técnico nunca recebe antes/depois: uma escrita completa com valor sensível não aparece no log', async () => {
  const { audit } = newTrail();
  const logLines = [];
  const logger = createLogger({ sink: (line) => logLines.push(line) });
  logger.info('Escrita aplicada.', { entityType: 'user', entityId: 'u-1' });
  await applyChange(
    { gate: createProvisionalDirectGate({ environment: 'test' }), audit },
    { ...baseEntry, module: 'users', sensitiveFields: ['valor'] },
    async () => ({ before: { valor: 4000 }, after: { valor: 5000 } }),
  );
  assert.ok(!logLines.join('\n').includes('5000') && !logLines.join('\n').includes('4000'));
  assert.equal((await audit.list())[0].after.valor, 5000);
});

test('F37-TC-013 portão que aplica direto não pode ser montado fora de development/test; a composição falha fechada', async () => {
  for (const environment of ['production', 'homologacao', 'staging', undefined, '', 'Development']) {
    assert.throws(() => createProvisionalDirectGate({ environment }), /development ou test/, String(environment));
  }

  for (const environment of ['production', 'homologacao', undefined]) {
    const gate = selectChangeGate({ environment });
    assert.equal(gate.kind, 'approval-required', String(environment));
    await assert.rejects(gate.ensureCanApplyNow({ ...baseEntry, module: 'users' }), ChangeNotApprovedError);
  }

  assert.equal(selectChangeGate({ environment: 'development' }).kind, 'provisional-direct');
  assert.equal(selectChangeGate({ environment: 'test' }).kind, 'provisional-direct');
});

test('F37-TC-005 a trilha é separada do log técnico (gravar na trilha não escreve na saída)', async () => {
  const { audit } = newTrail();
  const logLines = [];
  const originalWrite = process.stdout.write;
  process.stdout.write = (line) => logLines.push(String(line)) && true;
  try {
    await audit.record({ ...baseEntry, after: { profile: 'Operador' } });
  } finally {
    process.stdout.write = originalWrite;
  }

  assert.deepEqual(logLines, []);
});

test('F37-TC-006 portão obrigatório: escrita aprovada grava e audita, com o tipo de portão no contexto', async () => {
  const { audit } = newTrail();
  const requests = [];
  const gate = createProvisionalDirectGate({ environment: 'test', onRequest: (request) => requests.push(request) });
  let persisted = false;

  await applyChange({ gate, audit }, { ...baseEntry, module: 'users', batchId: 'lote-1' }, async () => {
    persisted = true;
    return { before: null, after: { profile: 'Operador' } };
  });

  assert.equal(persisted, true);
  assert.equal(requests.length, 1);
  assert.equal(requests[0].batchId, 'lote-1');
  const [entry] = await audit.list();
  assert.equal(entry.context.gate, 'provisional-direct');
  assert.equal(entry.context.batchId, 'lote-1');
});

test('F37-TC-007 portão recusa: nada é gravado nem auditado', async () => {
  const { audit } = newTrail();
  let persisted = false;

  await assert.rejects(
    applyChange({ gate: createApprovalRequiredGate(), audit }, { ...baseEntry, module: 'users' }, async () => {
      persisted = true;
      return { before: null, after: {} };
    }),
    ChangeNotApprovedError,
  );

  assert.equal(persisted, false);
  assert.equal((await audit.list()).length, 0);
});

test('F37-TC-008 os portões provisórios não declaram cumprir D10; só o da fila de aprovação (o da composição) cumpre', () => {
  assert.equal(createProvisionalDirectGate({ environment: 'development' }).d10Compliant, false);
  assert.equal(createApprovalRequiredGate().d10Compliant, false);
  const queue = createApprovalQueueGate({ approvals: { isExecuting: () => false, submit: async () => 'x' } });
  assert.deepEqual([queue.kind, queue.d10Compliant], ['approval-queue', true]);
});

test('F37-TC-009 consulta da trilha só com a permissão "auditoria × ver" (seed: ADMIN e DIRETORIA)', async () => {
  const world = await createAccessWorld();
  const query = createAuditQueryService({ audit: world.audit, authorizer: world.authorizer });
  for (const key of ['operador', 'aprovador', 'financeiro']) {
    await assert.rejects(query.list(world.identity(key)), AccessDeniedError);
  }

  for (const key of ['admin', 'admin2', 'diretoria']) {
    assert.deepEqual(await query.list(world.identity(key)), []);
  }

  await world.store.addGrant({ profileId: world.profileIds.get('FINANCEIRO'), module: 'audit', action: 'view' });
  assert.deepEqual(await query.list(world.identity('financeiro')), []);
});
test('F37-TC-010 transação: falha depois de gravar desfaz a gravação e o registro de auditoria', async () => {
  const world = await createAccessWorld();
  await assert.rejects(
    applyChange(
      { gate: world.gate, audit: world.audit, transaction: world.transaction },
      { ...baseEntry, module: 'access-profiles' },
      async () => {
        await world.store.insertProfile({ id: 'p-tx', systemKey: null, code: 'TX', name: 'Transação', active: true, version: 1 });
        await world.audit.record({ ...baseEntry, after: { code: 'TX' } });
        throw new Error('falha simulada depois de gravar');
      },
    ),
    /falha simulada/,
  );
  assert.equal(await world.store.getProfile('p-tx'), null);
  assert.equal((await world.audit.list()).length, 0);
});
