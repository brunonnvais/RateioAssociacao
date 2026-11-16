// E9, item 2 — revisão técnica de 07/11/2026 (1.1): um administrador que gera a senha provisória de outra pessoa vê a senha e
// poderia entrar como ela. Antes, a fila só barrava o sentido "a senha de quem DECIDE foi gerada por quem PEDIU", e só com o
// último emissor. Agora: histórico de emissores; o sentido inverso (a senha de quem PEDIU foi gerada por quem decide), também
// transitivo, numa janela de TEMPORARY_PASSWORD_WATCH_DAYS dias; confirmação da própria senha antes de gerar; avisos.
// Usuários fictícios; valores inventados.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createE1World } from '../../helpers/e1-world.js';
import { createApprovalWorld, SENHA_DE_CONFIRMACAO } from '../../helpers/approval-world.js';
import { USERS } from '../../helpers/access-world.js';
import { createCurrentUserReader } from '../../../src/server/core/auth/current-user.js';
import { TEMPORARY_PASSWORD_WATCH_DAYS } from '../../../src/server/core/auth/password-policy.js';

const ISSUED = '2026-10-15T12:00:00.000Z'; // o relógio das regras de senha dos mundos de teste
const daysAfter = (days) => new Date(new Date(ISSUED).getTime() + days * 86_400_000);
const confirm = { senhaAtual: SENHA_DE_CONFIRMACAO };
const BLOCKED_REVERSE = /Você gerou a senha provisória de quem fez este pedido/;

/**
 * E9, item 8 (segregação, DA-41): quem administra usuários não aprova cobrança, nem somando perfis — o autorizador nega. O
 * cenário que o histórico de emissores ainda cobre é o da TROCA DE FUNÇÃO: a pessoa gerou a senha quando administrava e, dentro
 * da janela, passou a decidir parâmetros (o perfil perde a administração e ganha a aprovação).
 */
async function becomesApprover(env, code = 'ADMIN') {
  const profileId = env.world.profileIds.get(code);
  for (const [module, action] of [
    ['users', 'edit'],
    ['access-profiles', 'edit'],
    ['approvals-access', 'approve'],
  ]) {
    await env.world.store.removeGrant({ profileId, module, action });
  }
  await env.world.store.addGrant({ profileId, module: 'approvals-parameters', action: 'approve' });
}

/** Um pedido de parâmetro feito com o usuário do operador (o que o administrador faria entrando com a senha que viu). */
async function parameterRequest(env) {
  return env.submit(() =>
    env.parameters.proposeValue(
      env.as('operador'),
      { chave: 'g1g2.manutencao_pct_padrao', valor: '15', inicio: '2026-10', justificativa: 'Fictício' },
      'c',
    ),
  );
}

test('E9-SENHA-001 o ADMIN gera a provisória do operador, pede como operador e tenta aprovar como gestor: barrado; outro gestor aprova', async () => {
  let now = daysAfter(0);
  const env = await createE1World({ approvalClock: () => now });
  await env.usersService.issueTemporaryPassword(env.as('admin'), USERS.operador.id, 'c', confirm);
  // O administrador passa a gestor (decide parâmetros) dentro da janela: o cenário da revisão que a segregação não cobre.
  await becomesApprover(env);
  now = daysAfter(1);
  const id = await parameterRequest(env);

  assert.equal((await env.approvals.get(env.as('admin'), id)).canDecide, false);
  assert.ok(!(await env.approvals.listForDecision(env.as('admin'))).some((request) => request.id === id));
  await assert.rejects(env.approvals.approve(env.as('admin'), id, { version: 1, correlationId: 'c' }), (error) => {
    assert.equal(error.code, 'access-denied');
    assert.match(error.message, BLOCKED_REVERSE);
    return true;
  });
  // Outra pessoa, que não viu a senha, decide normalmente.
  assert.equal((await env.approvals.get(env.as('aprovador'), id)).canDecide, true);
  assert.equal((await env.approvals.approve(env.as('aprovador'), id, { version: 1, correlationId: 'c' })).status, 'approved');
});

test(`E9-SENHA-002 a janela: pedido feito ${TEMPORARY_PASSWORD_WATCH_DAYS} dias depois da geração ainda barra; depois disso, não`, async () => {
  let now = daysAfter(TEMPORARY_PASSWORD_WATCH_DAYS);
  const env = await createE1World({ approvalClock: () => now });
  await env.usersService.issueTemporaryPassword(env.as('admin'), USERS.operador.id, 'c', confirm);
  await becomesApprover(env);

  const inside = await parameterRequest(env); // exatamente no limite da janela
  assert.equal((await env.approvals.get(env.as('admin'), inside)).canDecide, false);
  await env.approvals.reject(env.as('aprovador'), inside, { version: 1, reason: 'Teste', correlationId: 'c' });

  now = daysAfter(TEMPORARY_PASSWORD_WATCH_DAYS + 1);
  const outside = await parameterRequest(env);
  assert.equal((await env.approvals.get(env.as('admin'), outside)).canDecide, true);
});

test('E9-SENHA-003 transitivo: o ADMIN gera a senha do ADMIN2, que gera a do operador — os dois ficam barrados nos pedidos do operador', async () => {
  const now = daysAfter(2);
  const env = await createE1World({ approvalClock: () => now });
  await env.usersService.issueTemporaryPassword(env.as('admin'), USERS.admin2.id, 'c', confirm);
  await env.usersService.issueTemporaryPassword(env.as('admin2'), USERS.operador.id, 'c', confirm);
  await becomesApprover(env); // os dois administradores passam a gestores
  const id = await parameterRequest(env);
  for (const who of ['admin', 'admin2']) {
    await assert.rejects(env.approvals.approve(env.as(who), id, { version: 1, correlationId: 'c' }), BLOCKED_REVERSE, who);
  }
  assert.equal((await env.approvals.get(env.as('aprovador'), id)).canDecide, true);
});

test('E9-SENHA-004 pedidos de ACESSO: o ADMIN gera a senha do ADMIN2, pede como ADMIN2 e tenta aprovar como ele mesmo: barrado', async () => {
  const env = await createApprovalWorld({ approvalClock: () => daysAfter(1) });
  await env.usersService.issueTemporaryPassword(env.as('admin'), USERS.admin2.id, 'c', confirm);
  let id;
  try {
    await env.access.setMember(env.as('admin2'), env.world.profileIds.get('DIRETORIA'), USERS.admin.id, true, 'c');
  } catch (error) {
    id = error.details.requestId;
  }
  assert.ok(id, 'o pedido foi para a fila');
  // O ADMIN é a pessoa afetada E viu a senha de quem pediu; a mensagem de afetado vem primeiro. Um pedido que não o afeta:
  let other;
  try {
    await env.access.setMember(env.as('admin2'), env.world.profileIds.get('FINANCEIRO'), USERS.operador.id, true, 'c');
  } catch (error) {
    other = error.details.requestId;
  }
  await assert.rejects(env.approvals.approve(env.as('admin'), other, { version: 1, correlationId: 'c' }), BLOCKED_REVERSE);
});

test('E9-SENHA-005 gerar a provisória exige a senha de quem gera: errada ou vazia, nada muda (nem senha, nem histórico, nem trilha)', async () => {
  const env = await createApprovalWorld();
  const before = await env.credentials.findAccount(USERS.operador.id);
  const trail = (await env.world.audit.list?.({})) ?? null;
  for (const typed of ['outra-senha', '', undefined]) {
    await assert.rejects(
      env.usersService.issueTemporaryPassword(env.as('admin'), USERS.operador.id, 'c', { senhaAtual: typed }),
      (error) => error.code === 'wrong-password' && error.details.field === 'senhaAtual',
    );
  }
  assert.deepEqual(await env.credentials.findAccount(USERS.operador.id), before);
  assert.deepEqual(await env.credentials.issuancesFor(USERS.operador.id), []);
  if (trail) assert.deepEqual(await env.world.audit.list({}), trail);
  const issued = await env.usersService.issueTemporaryPassword(env.as('admin'), USERS.operador.id, 'c', confirm);
  assert.ok(issued.temporaryPassword);
  assert.deepEqual(
    (await env.credentials.issuancesFor(USERS.operador.id)).map((row) => [row.issuedBy, row.issuedAt]),
    [[USERS.admin.id, ISSUED]],
  );
});

test('E9-SENHA-006 avisos: os administradores veem as provisórias dos últimos dias (a própria marcada); a pessoa vê quem gerou a dela', async () => {
  const env = await createApprovalWorld();
  await env.usersService.issueTemporaryPassword(env.as('admin'), USERS.operador.id, 'c', confirm);
  const forAdmin2 = await env.usersService.recentIssuances(env.as('admin2'));
  assert.deepEqual(forAdmin2, [{ usuario: 'operador.ficticio', geradaPor: 'admin.ficticio', em: ISSUED, porVoce: false }]);
  assert.equal((await env.usersService.recentIssuances(env.as('admin')))[0].porVoce, true);
  await assert.rejects(env.usersService.recentIssuances(env.as('operador')), (error) => error.code === 'access-denied');

  const describe = createCurrentUserReader({
    accessStore: env.world.store,
    credentials: env.credentials,
    authorizer: env.world.authorizer,
  });
  assert.deepEqual((await describe(USERS.operador.id)).senhaProvisoria, { geradaPor: 'admin.ficticio', em: ISSUED });
  assert.equal((await describe(USERS.admin2.id)).senhaProvisoria, null, 'sem provisória pendente, sem aviso');
});
