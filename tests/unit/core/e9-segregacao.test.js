// E9, item 8 (revisão técnica de 07/11/2026, 2.1): a segregação de funções da DA-41 imposta pelo código. Quem aprova cobrança
// (cadastro, parâmetros, fechamento, emissão) não administra acesso (perfis, usuários, aprovações de acesso) — no mesmo perfil,
// somando perfis e em qualquer caminho (matriz, permissão avulsa, entrar no perfil, reativar o perfil). As aprovações são
// restritas (não se dão a si mesmo); quem está no perfil alterado não decide o pedido; o fechamento mostra quem lançou o mês.
// Usuários fictícios.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createApprovalWorld } from '../../helpers/approval-world.js';
import { USERS } from '../../helpers/access-world.js';
import { createE1World } from '../../helpers/e1-world.js';
import { loadG3Fixture } from '../../helpers/g3-fixture.js';
import { fixtureAceite } from '../../aceite/montar-g3.js';
import { AUTHORS_FIELD } from '../../../src/server/core/competences/competences-service.js';

const segregation = (pattern) => (error) => {
  assert.equal(error.code, 'segregation');
  if (pattern) assert.match(error.message, pattern);
  return true;
};

/** Envia e devolve o id do pedido. */
async function requestId(work) {
  try {
    await work();
  } catch (error) {
    if (error.details?.requestId) return error.details.requestId;
    throw error;
  }

  throw new Error('Esperava o envio para aprovação.');
}

const matrixOf = async (env, code) =>
  (await env.world.store.findGrants([env.world.profileIds.get(code)])).map(({ module, action }) => ({ module, action }));

test('E9-SEG-001 no mesmo perfil: a matriz e a permissão avulsa recusam aprovação de cobrança junto com administrar acesso', async () => {
  const env = await createApprovalWorld();
  const admin = env.as('admin');
  const aprovador = env.world.profileIds.get('APROVADOR');
  const { profile } = await env.access.getProfile(admin, aprovador);
  for (const conflict of [
    { module: 'users', action: 'edit' },
    { module: 'access-profiles', action: 'edit' },
    { module: 'approvals-access', action: 'approve' },
  ]) {
    await assert.rejects(
      env.access.saveMatrix(admin, aprovador, [...(await matrixOf(env, 'APROVADOR')), conflict], profile.version, 'c'),
      segregation(/não podem ficar no mesmo perfil/),
    );
  }
  // A permissão avulsa (grant) antes não passava pela segregação. Num perfil que já administra usuários (dado de teste) e do
  // qual quem pede não faz parte (no próprio perfil, a regra de não dar a si mesmo recusa antes).
  const financeiro = env.world.profileIds.get('FINANCEIRO');
  await env.world.store.addGrant({ profileId: financeiro, module: 'users', action: 'edit' });
  for (const module of ['approvals-registry', 'approvals-parameters', 'approvals-competence', 'approvals-emission']) {
    await assert.rejects(env.access.grant(admin, financeiro, module, 'approve', 'c'), segregation(/no mesmo perfil/));
  }
  await assert.rejects(env.access.grant(admin, env.world.profileIds.get('ADMIN'), 'approvals-emission', 'approve', 'c'), {
    code: 'self-restricted-grant',
  });
});

test('E9-SEG-002 somando perfis: entrar num perfil, mudar a matriz de um perfil ou reativá-lo não junta as duas na mesma pessoa', async () => {
  const env = await createApprovalWorld();
  const admin = env.as('admin');
  const diretoria = env.world.profileIds.get('DIRETORIA');

  // Entrar: o ADMIN2 no APROVADOR (aprovações de cobrança) somaria as duas.
  await assert.rejects(
    env.access.setMember(admin, env.world.profileIds.get('APROVADOR'), USERS.admin2.id, true, 'c'),
    segregation(/não podem ficar com a mesma pessoa .*somando os perfis/),
  );

  // A matriz: a DIRETORIA tem um ADMIN como membro; dar a ela uma aprovação de cobrança somaria as duas nele.
  await env.world.store.saveUser({
    ...(await env.world.store.getUser(USERS.admin2.id)),
    profileIds: ['ADMIN', 'DIRETORIA'].map((c) => env.world.profileIds.get(c)),
  });
  const { profile } = await env.access.getProfile(admin, diretoria);
  await assert.rejects(
    env.access.saveMatrix(
      admin,
      diretoria,
      [...(await matrixOf(env, 'DIRETORIA')), { module: 'approvals-emission', action: 'approve' }],
      profile.version,
      'c',
    ),
    segregation(/somando os perfis/),
  );
  await assert.rejects(env.access.grant(admin, diretoria, 'approvals-emission', 'approve', 'c'), segregation(/somando os perfis/));

  // Reativar: um perfil inativo com aprovação de cobrança, do qual um ADMIN faz parte.
  await env.world.store.addGrant({ profileId: diretoria, module: 'approvals-emission', action: 'approve' });
  const current = await env.world.store.getProfile(diretoria);
  await env.world.store.updateProfile({ ...current, active: false, version: current.version + 1 }, current.version);
  await assert.rejects(env.access.setProfileActive(admin, diretoria, true, current.version + 1, 'c'), segregation(/somando os perfis/));
});

test('E9-SEG-003 aprovações são restritas: quem administra perfis não dá aprovação a um perfil do qual faz parte', async () => {
  const env = await createApprovalWorld();
  const diretoria = env.world.profileIds.get('DIRETORIA');
  await env.world.store.saveUser({
    ...(await env.world.store.getUser(USERS.admin.id)),
    profileIds: ['ADMIN', 'DIRETORIA'].map((c) => env.world.profileIds.get(c)),
  });
  await assert.rejects(
    env.access.grant(env.as('admin'), diretoria, 'approvals-access', 'approve', 'c'),
    (error) => error.code === 'self-restricted-grant',
  );
  // Outra pessoa que administra perfis pode pedir para um perfil do qual não faz parte (e o pedido vai à fila; o ADMIN, fora do
  // FINANCEIRO, decide).
  const financeiro = env.world.profileIds.get('FINANCEIRO');
  assert.ok(await requestId(() => env.access.grant(env.as('admin2'), financeiro, 'approvals-access', 'approve', 'c')));
});

test('E9-SEG-007 (revisão independente, achado 1) pedido sobre um perfil sem aprovador de acesso fora dele é recusado já no pedido', async () => {
  const env = await createApprovalWorld();
  const admin = env.as('admin');
  const adminProfile = env.world.profileIds.get('ADMIN');
  // Semente oficial: só o ADMIN aprova acesso. Um pedido sobre o ADMIN não teria quem decidisse e travaria o perfil.
  const { profile } = await env.access.getProfile(admin, adminProfile);
  const desired = (await matrixOf(env, 'ADMIN')).filter((g) => !(g.module === 'access-profiles' && g.action === 'export'));
  const refused = (error) => error.code === 'no-outside-approver' && /Ninguém fora do perfil ADMIN pode aprovar/.test(error.message);
  await assert.rejects(env.access.saveMatrix(admin, adminProfile, desired, profile.version, 'c'), refused);
  await assert.rejects(env.access.grant(admin, adminProfile, 'clients', 'export', 'c'), refused);
  await assert.rejects(env.access.setProfileActive(admin, adminProfile, false, profile.version, 'c'), (error) =>
    ['protected-profile', 'no-outside-approver'].includes(error.code),
  );
  assert.equal(await env.approvalStore.findPendingByLock(`profile:${adminProfile}`), null, 'nada ficou preso na fila');

  // Com um aprovador de acesso fora do ADMIN (a DA-76), o pedido vai à fila e essa pessoa decide.
  await env.world.store.addGrant({ profileId: env.world.profileIds.get('DIRETORIA'), module: 'approvals-access', action: 'approve' });
  const id = await requestId(() => env.access.saveMatrix(admin, adminProfile, desired, profile.version, 'c'));
  assert.equal((await env.approvals.get(env.as('diretoria'), id)).canDecide, true);
  assert.equal((await env.approvals.get(env.as('admin2'), id)).canDecide, false, 'o ADMIN2 está no perfil');
});

test('E9-SEG-004 quem está no perfil alterado não decide o pedido (matriz, permissão avulsa e situação)', async () => {
  const env = await createApprovalWorld();
  const admin = env.as('admin');
  const diretoria = env.world.profileIds.get('DIRETORIA');
  // A pessoa da DIRETORIA também aprova pedidos de acesso (dado de teste, direto no repositório).
  await env.world.store.addGrant({ profileId: diretoria, module: 'approvals-access', action: 'approve' });
  const { profile } = await env.access.getProfile(admin, diretoria);
  const desired = [...(await matrixOf(env, 'DIRETORIA')), { module: 'clients', action: 'export' }];
  const ids = [
    await requestId(() => env.access.saveMatrix(admin, diretoria, desired, profile.version, 'c')),
    await requestId(() => env.access.grant(admin, env.world.profileIds.get('FINANCEIRO'), 'audit', 'view', 'c')),
  ];
  const [matrix, unrelated] = ids;
  const forDiretoria = await env.approvals.get(env.as('diretoria'), matrix);
  assert.equal(forDiretoria.canDecide, false);
  await assert.rejects(
    env.approvals.approve(env.as('diretoria'), matrix, { version: 1, correlationId: 'c' }),
    /Você está no perfil afetado/,
  );
  assert.equal((await env.approvals.get(env.as('admin2'), matrix)).canDecide, true, 'quem não está no perfil decide');
  assert.equal((await env.approvals.get(env.as('diretoria'), unrelated)).canDecide, true, 'pedido de outro perfil: decide');

  await env.approvals.reject(env.as('admin2'), matrix, { version: 1, reason: 'Teste', correlationId: 'c' });
  const inactivate = await requestId(() => env.access.setProfileActive(admin, diretoria, false, profile.version, 'c'));
  assert.equal((await env.approvals.get(env.as('diretoria'), inactivate)).canDecide, false);
});

test('E9-SEG-005 no autorizador: quem já acumula as duas (dado antigo) perde a aprovação de cobrança, nunca a administração', async () => {
  const env = await createE1World();
  await env.world.store.addGrant({ profileId: env.world.profileIds.get('ADMIN'), module: 'approvals-competence', action: 'approve' });
  assert.equal(await env.world.authorizer.can(env.as('admin'), 'approvals-competence', 'approve'), false);
  assert.equal(await env.world.authorizer.can(env.as('admin'), 'users', 'edit'), true);
  assert.equal(await env.world.authorizer.can(env.as('aprovador'), 'approvals-competence', 'approve'), true);
});

test('E9-SEG-006 o pedido de fechamento mostra quem lançou ou ajustou o mês (sinal; quem decide não deveria ser um deles)', async () => {
  const env = await createE1World();
  const operador = env.as('operador');
  await loadG3Fixture(env, fixtureAceite('2026-09'));
  await env.g3Calc.calculate(operador, '2026-09', 'c');
  await env.competences.sendToReview(operador, '2026-09', 'G3', 'c');
  const id = await requestId(() => env.competences.requestClose(operador, '2026-09', 'G3', 'c'));
  const { after } = (await env.approvalStore.get(id)).payload;
  assert.equal(after[AUTHORS_FIELD], 'operador.ficticio');
});

test('E9-SEG-008 (revisão independente, achado 2) criar já com perfis segregados, incluir um inativo e reativar também são recusados', async () => {
  const env = await createApprovalWorld();
  const admin = env.as('admin');
  const [adminProfile, aprovador] = ['ADMIN', 'APROVADOR'].map((code) => env.world.profileIds.get(code));
  await assert.rejects(
    env.usersService.create(admin, { email: 'nova.pessoa@exemplo.com.br', profileIds: [adminProfile, aprovador] }, 'c'),
    segregation(/nova\.pessoa@exemplo\.com\.br ficaria com as duas/),
  );

  // Uma pessoa INATIVA não entra em perfil nenhum (já era assim: "Escolha um usuário ativo"); a porta era a reativação.
  const inactive = { ...(await env.world.store.getUser(USERS.admin2.id)), active: false };
  await env.world.store.saveUser(inactive);
  await assert.rejects(env.access.setMember(admin, aprovador, USERS.admin2.id, true, 'c'), { code: 'invalid-user' });

  // Dado antigo: inativa já com os dois perfis; reativar é recusado.
  await env.world.store.saveUser({ ...inactive, profileIds: [adminProfile, aprovador] });
  await assert.rejects(env.usersService.setActive(admin, USERS.admin2.id, true, 'c'), segregation(/somando os perfis/));
});

test('E9-SEG-009 (revisão independente, achado 4) quem lançou o mês: a mesma função da composição, por rateio e no ABL', async () => {
  const { createMonthAuthors } = await import('../../../src/server/core/competences/month-authors.js');
  const trail = [
    { entityType: 'g3-entrada-custos', entityId: '2026-09', actorUserId: 'u-b' },
    { entityType: 'g3-calculo', entityId: '2026-09', actorUserId: 'u-calc' }, // calcular não é lançar
    { entityType: 'lixo-entrada-valores', entityId: '2026-09', actorUserId: 'u-lixo' },
    { entityType: 'abl-lancamento', entityId: 'lanc-1', actorUserId: 'u-abl' },
    { entityType: 'abl-lancamento', entityId: 'lanc-outro-mes', actorUserId: 'u-fora' },
  ];
  const authors = createMonthAuthors({
    auditReader: {
      list: async ({ entityType, entityId }) =>
        trail.filter((e) => (!entityType || e.entityType === entityType) && e.entityId === entityId),
    },
    ablStore: { listByMonth: async (month) => (month === '2026-09' ? [{ id: 'lanc-1' }] : []) },
    loginOf: async (id) =>
      ({ 'u-b': 'ébano.ficticio', 'u-a': 'abel.ficticio', 'u-lixo': 'lixo.ficticio', 'u-abl': 'abl.ficticio' })[id] ?? null,
  });
  assert.deepEqual(await authors('2026-09', 'G3', ['u-a', 'u-x']), ['(usuário removido)', 'abel.ficticio', 'ébano.ficticio']);
  assert.deepEqual(await authors('2026-09', 'LIXO'), ['lixo.ficticio']);
  assert.deepEqual(await authors('2026-09', 'ABL'), ['abl.ficticio']);
  assert.deepEqual(await authors('2026-10', 'G3'), []);
});

test('E9-SEG-010 (revisão independente, achado 5) quem entra no perfil DEPOIS do pedido também não decide', async () => {
  const env = await createApprovalWorld();
  const [diretoria, financeiro] = ['DIRETORIA', 'FINANCEIRO'].map((code) => env.world.profileIds.get(code));
  await env.world.store.addGrant({ profileId: financeiro, module: 'approvals-access', action: 'approve' }); // aprovador de fora
  const id = await requestId(() => env.access.grant(env.as('admin'), diretoria, 'clients', 'export', 'c'));
  assert.equal((await env.approvals.get(env.as('financeiro'), id)).canDecide, true, 'fora do perfil no pedido: decide');
  const person = await env.world.store.getUser(USERS.financeiro.id);
  await env.world.store.saveUser({ ...person, profileIds: [...person.profileIds, diretoria] }); // entrou depois
  assert.equal((await env.approvals.get(env.as('financeiro'), id)).canDecide, false);
  await assert.rejects(env.approvals.approve(env.as('financeiro'), id, { version: 1, correlationId: 'c' }), /Você está no perfil afetado/);
});
