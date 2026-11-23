// E9.4.1 (DA-83): autoaprovação da homologação. Com PULSO_HOMOLOG_AUTOAPROVACAO=1, quem fez o pedido pode decidi-lo (o
// Pedro testa sozinho); cada decisão assim fica marcada na etapa, no evento e na trilha. Em produção o servidor não sobe com
// ela. As outras regras de segregação não mudam. Dados FICTÍCIOS (backup fictício, usuários <chave>.ficticio).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { loadConfig } from '../../../src/server/config.js';
import { createE1World } from '../../helpers/e1-world.js';
import { createApprovalWorld } from '../../helpers/approval-world.js';
import { USERS } from '../../helpers/access-world.js';
import { PendingApprovalError } from '../../../src/server/core/shared/errors.js';
import { presentEvents, presentSteps } from '../../../src/server/core/approvals/approval-presenter.js';

const BACKUP = JSON.parse(readFileSync(new URL('../../fixtures/siga-backup-ficticio.json', import.meta.url), 'utf8'));
const HOMOLOG = { PULSO_ENV: 'homologacao', PULSO_DB_NAME: 'pulso_homolog', PULSO_PUBLIC_ORIGIN: 'https://10.0.0.1:8543' };

const submitCarga = (env) =>
  env.submit(() =>
    env.cargaSiga.submit(env.as('operador'), { backup: BACKUP, inicio: '2026-10', justificativa: 'Teste sozinho', arquivo: 'b.json' }, 'c'),
  );
const decide = async (env, key, id) => {
  const { version } = await env.approvalStore.get(id);
  return env.approvals.approve(env.as(key), id, { version, correlationId: `corr-${key}` });
};
const decisionsInTrail = async (env, id) =>
  (await env.world.audit.list({})).filter(
    (entry) => entry.entityType === 'approval-request' && entry.entityId === id && entry.operation === 'update',
  );

test('AUTO-001 configuração: 1 liga na homologação (e no computador do TI); vazio/0 desliga; em produção o servidor recusa subir', () => {
  assert.equal(loadConfig(HOMOLOG).selfApproval, false, 'padrão: desligada');
  assert.equal(loadConfig({ ...HOMOLOG, PULSO_HOMOLOG_AUTOAPROVACAO: '0' }).selfApproval, false);
  assert.equal(loadConfig({ ...HOMOLOG, PULSO_HOMOLOG_AUTOAPROVACAO: '' }).selfApproval, false);
  assert.equal(loadConfig({ ...HOMOLOG, PULSO_HOMOLOG_AUTOAPROVACAO: '1' }).selfApproval, true);
  assert.equal(loadConfig({ PULSO_ENV: 'development', PULSO_DB_NAME: 'pulso_dev', PULSO_HOMOLOG_AUTOAPROVACAO: '1' }).selfApproval, true);
  assert.throws(() => loadConfig({ ...HOMOLOG, PULSO_HOMOLOG_AUTOAPROVACAO: 'sim' }), /use 1 \(ligada\) ou 0/);
  const production = { PULSO_ENV: 'production', PULSO_DB_NAME: 'pulso', PULSO_PUBLIC_ORIGIN: 'https://pulso.exemplo' };
  assert.equal(loadConfig(production).selfApproval, false);
  assert.throws(() => loadConfig({ ...production, PULSO_HOMOLOG_AUTOAPROVACAO: '1' }), /não é aceita em produção/);
  assert.equal(loadConfig({ ...production, PULSO_HOMOLOG_AUTOAPROVACAO: '0' }).selfApproval, false);
});

test('AUTO-002 desligada (o padrão e a produção): quem pediu não aprova nem vê o próprio pedido em "Para eu decidir"', async () => {
  const env = await createE1World();
  const id = await submitCarga(env);
  await assert.rejects(decide(env, 'operador', id), /Quem gerou o pedido não pode aprová-lo/);
  assert.deepEqual(await env.approvals.listForDecision(env.as('operador')), []);
  const view = await env.approvals.get(env.as('operador'), id);
  assert.equal(view.canDecide, false);
  assert.equal(view.selfApproval, false);
});

test('AUTO-003 ligada: o OPERADOR (sem permissão de aprovar) decide as duas etapas da própria carga; cada decisão dele marcada', async () => {
  const env = await createE1World({ selfApproval: true });
  const id = await submitCarga(env);
  const operador = env.as('operador');
  assert.deepEqual(
    (await env.approvals.listForDecision(operador)).map((r) => r.id),
    [id],
    'o próprio pedido aparece em "Para eu decidir"',
  );
  const view = await env.approvals.get(operador, id);
  assert.equal(view.canDecide, true);
  assert.equal(view.selfApproval, true);

  // Uma etapa por outra pessoa (sem marca) e a outra pelo próprio solicitante (marcada): as etapas continuam separadas.
  await decide(env, 'aprovador', id);
  assert.equal((await env.approvalStore.get(id)).status, 'pending', 'cada etapa é uma decisão (DA-41)');
  await decide(env, 'operador', id);
  const done = await env.approvalStore.get(id);
  assert.equal(done.status, 'approved');
  assert.ok((await env.registryStore.listGroups()).length > 0, 'a carga foi aplicada');

  const request = { ...done, ...done.payload };
  assert.deepEqual(
    request.steps.map((s) => s.selfApproval === true),
    [false, true],
  );
  assert.deepEqual(
    presentSteps(request).map((s) => s.autoaprovacao),
    [false, true],
  );
  assert.deepEqual(
    presentEvents(request).map((e) => e.autoaprovacao),
    [false, true],
  );

  const trail = await decisionsInTrail(env, id);
  assert.equal(trail.length, 2);
  const marks = trail.map((entry) => entry.context?.selfApproval === true);
  assert.deepEqual(marks.sort(), [false, true], 'a trilha marca a decisão do próprio solicitante, e só ela');
  const selfEntry = trail.find((entry) => entry.context?.selfApproval === true);
  assert.equal(selfEntry.actorUserId, USERS.operador.id);
  assert.equal(selfEntry.after.steps[1].selfApproval, true);
});

test('AUTO-004 ligada: nada mais muda — quem não pediu e não tem a permissão continua sem ver nem decidir; o pedido segue com duas etapas', async () => {
  const env = await createE1World({ selfApproval: true });
  const id = await submitCarga(env);
  await assert.rejects(decide(env, 'financeiro', id));
  assert.deepEqual(await env.approvals.listForDecision(env.as('financeiro')), []);
  await assert.rejects(env.approvals.get(env.as('financeiro'), id), /não encontrado|NotFound/i);
  assert.equal((await env.approvalStore.get(id)).payload.steps.length, 2);
  // O próprio solicitante decide as duas, uma de cada vez (duas decisões marcadas).
  await decide(env, 'operador', id);
  assert.equal((await env.approvalStore.get(id)).status, 'pending');
  await decide(env, 'operador', id);
  assert.equal((await env.approvalStore.get(id)).status, 'approved');
  assert.deepEqual(
    (await decisionsInTrail(env, id)).map((entry) => entry.context?.selfApproval),
    [true, true],
  );
});

test('AUTO-005 ligada: a pessoa afetada pelo pedido continua sem decidir (o bloqueio da E0 não muda)', async () => {
  const env = await createApprovalWorld({ selfApproval: true });
  const perfil = env.world.profileIds.get('DIRETORIA');
  let id;
  try {
    await env.access.setMember(env.as('admin'), perfil, USERS.admin.id, true, 'corr');
  } catch (error) {
    if (!(error instanceof PendingApprovalError)) throw error;
    id = error.details.requestId;
  }

  assert.ok(id, 'virou pedido');
  const { version } = await env.approvalStore.get(id);
  await assert.rejects(env.approvals.approve(env.as('admin'), id, { version, correlationId: 'c' }), /pessoa afetada/);
  assert.equal((await env.approvalStore.get(id)).status, 'pending');
});

test('AUTO-006 sem a chave (ex.: a produção vinda de uma cópia), pedido com etapa autoaprovada não fecha: só reprovar (revisão, M1)', async () => {
  const env = await createE1World();
  const id = await submitCarga(env);
  await decide(env, 'aprovador', id);
  // Simula a etapa 1 decidida pelo próprio solicitante na homologação (o pedido veio numa cópia da base).
  const stored = await env.approvalStore.get(id);
  const steps = stored.payload.steps.map((step, index) => (index === 0 ? { ...step, selfApproval: true } : step));
  await env.approvalStore.update({ ...stored, payload: { ...stored.payload, steps }, version: stored.version + 1 }, stored.version);
  await assert.rejects(decide(env, 'aprovador', id), /aprovada pelo próprio solicitante/);
  assert.equal((await env.approvalStore.get(id)).status, 'pending');
  const { version } = await env.approvalStore.get(id);
  await env.approvals.reject(env.as('aprovador'), id, { version, reason: 'Autoaprovado na homologação', correlationId: 'c' });
  assert.equal((await env.approvalStore.get(id)).status, 'rejected');
});
