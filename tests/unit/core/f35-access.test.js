// F35 — perfis × módulos × ações, falha segura, união e administração de perfis. Base: PeopleFlow F35, com o catálogo e os
// perfis iniciais do Pulso (ADMIN, OPERADOR, APROVADOR, FINANCEIRO, DIRETORIA).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ACTIONS, MODULES, SEGREGATION_RULES, SELF_GRANT_FORBIDDEN } from '../../../src/server/core/access/catalog.js';
import { INITIAL_GRANTS, INITIAL_PROFILES, SYSTEM_PROFILE_KEYS, applyInitialAccessSeed } from '../../../src/server/core/access/seed.js';
import { createAuthorizer, unionOfActiveProfiles } from '../../../src/server/core/access/authorizer.js';
import { createAccessAdminService } from '../../../src/server/core/access/access-admin-service.js';
import { createApprovalRequiredGate } from '../../../src/server/core/audit/change-gate.js';
import { AccessDeniedError, ChangeNotApprovedError, ConcurrencyError } from '../../../src/server/core/shared/errors.js';
import { createAccessWorld, USERS } from '../../helpers/access-world.js';
import { sequentialIds } from '../../helpers/synthetic.js';

test('F35-TC-001 ações oficiais e perfis iniciais como dados (seed), não enum', async () => {
  assert.deepEqual(Object.keys(ACTIONS), ['view', 'create', 'edit', 'approve', 'delete', 'export']);
  assert.deepEqual(
    INITIAL_PROFILES.map((p) => p.code),
    ['ADMIN', 'OPERADOR', 'APROVADOR', 'FINANCEIRO', 'DIRETORIA'],
  );
  assert.equal(INITIAL_PROFILES.find((p) => p.code === 'OPERADOR').name, 'Operador (Facilities)');
  const world = await createAccessWorld();
  const stored = await world.store.listProfiles();
  assert.equal(stored.length, 5);
  assert.ok(stored.every((profile) => typeof profile.id === 'string' && profile.active === true));
});

test('F35-TC-002 autorizado passa; sem permissão é negado', async () => {
  const { authorizer, identity } = await createAccessWorld();
  assert.equal(await authorizer.can(identity('admin'), 'users', 'create'), true);
  assert.equal(await authorizer.can(identity('diretoria'), 'audit', 'view'), true);
  assert.equal(await authorizer.can(identity('diretoria'), 'users', 'view'), false);
  assert.equal(await authorizer.can(identity('operador'), 'audit', 'view'), false);
  assert.equal(await authorizer.can(identity('admin'), 'users', 'delete'), false); // ação fora do que o módulo usa
  await assert.rejects(authorizer.ensure(identity('aprovador'), 'approvals-access', 'approve'), AccessDeniedError);
  await assert.rejects(authorizer.ensure(identity('financeiro'), 'access-profiles', 'export'), AccessDeniedError);
});

test('F35-TC-003 perfis oficiais têm identidade técnica estável (systemKey), imutável e exclusiva do seed', async () => {
  const world = await createAccessWorld();
  const official = await world.store.listProfiles();
  assert.deepEqual(
    official.map((profile) => profile.systemKey),
    INITIAL_PROFILES.map((profile) => profile.systemKey),
  );

  // Perfil criado pela aplicação nunca recebe systemKey, mesmo que a entrada tente enviar uma.
  const service = adminService(world);
  const custom = await service.createProfile(
    world.identity('admin'),
    { code: 'PORTARIA', name: 'Portaria', systemKey: SYSTEM_PROFILE_KEYS.operador },
    'c',
  );
  assert.equal(custom.systemKey, null);

  // A systemKey não pode ser trocada no repositório (nem para tirar nem para dar a identidade oficial).
  const operador = await world.store.getProfile(world.profileIds.get('OPERADOR'));
  await assert.rejects(world.store.updateProfile({ ...operador, systemKey: null, version: 2 }, 1), /systemKey/);
  await assert.rejects(world.store.updateProfile({ ...custom, systemKey: SYSTEM_PROFILE_KEYS.operador, version: 2 }, 1), /systemKey/);

  // O texto visível do perfil não importa: renomear o OPERADOR oficial mantém a identidade técnica.
  await world.store.updateProfile({ ...operador, name: 'Facilities', code: 'FACILITIES', version: 2 }, 1);
  assert.equal((await world.store.getProfile(world.profileIds.get('OPERADOR'))).systemKey, SYSTEM_PROFILE_KEYS.operador);
});

/** Perfil fictício com "Usuários × ver", para somar com a DIRETORIA ("Trilha × ver"). */
async function withUsersViewer(world) {
  await world.store.insertProfile({ id: 'p-leitor', systemKey: null, code: 'LEITOR', name: 'Leitor', active: true, version: 1 });
  await world.store.addGrant({ profileId: 'p-leitor', module: 'users', action: 'view' });
  await world.store.saveUser({ id: 'u-duplo', active: true, profileIds: [world.profileIds.get('DIRETORIA'), 'p-leitor'] });
  return { userId: 'u-duplo' };
}

test('F35-TC-018 múltiplos perfis: UNIÃO é [ASSUNÇÃO FUNCIONAL TEMPORÁRIA] (P-47), injetada e substituível', async () => {
  const world = await createAccessWorld();
  // Sem estratégia o autorizador não monta: a regra não está na baseline.
  assert.throws(
    () => createAuthorizer({ store: world.store }),
    (error) => error.details.question === 'P-47',
  );

  const duplo = await withUsersViewer(world);
  const union = createAuthorizer({ store: world.store, combineProfiles: unionOfActiveProfiles });
  assert.equal(await union.can(duplo, 'audit', 'view'), true); // vem da DIRETORIA
  assert.equal(await union.can(duplo, 'users', 'view'), true); // vem do LEITOR

  // Outra estratégia (ex.: "perfil principal" = primeiro da lista) entra sem mudar o autorizador.
  const primaryOnly = ({ user, activeProfiles, grants, module, action }) => {
    const primary = activeProfiles.find((profile) => profile.id === user.profileIds[0]);
    return Boolean(primary) && grants.some((g) => g.profileId === primary.id && g.module === module && g.action === action);
  };
  const byPrimary = createAuthorizer({ store: world.store, combineProfiles: primaryOnly });
  assert.equal(await byPrimary.can(duplo, 'audit', 'view'), true);
  assert.equal(await byPrimary.can(duplo, 'users', 'view'), false);
});

test('F35-TC-004 perfil inativo não concede; usuário inativo é negado mesmo com perfil válido', async () => {
  const { authorizer, identity, store, profileIds } = await createAccessWorld();
  const diretoria = await store.getProfile(profileIds.get('DIRETORIA'));
  await store.updateProfile({ ...diretoria, active: false, version: 2 }, 1);
  assert.equal(await authorizer.can(identity('diretoria'), 'audit', 'view'), false);

  const world = await createAccessWorld();
  await world.store.saveUser({ id: USERS.admin.id, active: false, profileIds: [world.profileIds.get('ADMIN')] });
  assert.equal(await world.authorizer.can(world.identity('admin'), 'users', 'view'), false);
  assert.deepEqual(await world.authorizer.permissionsOf(world.identity('admin')), []);
});

test('F35-TC-005 união ([ASSUNÇÃO FUNCIONAL TEMPORÁRIA] P-47): dois perfis ativos somam; perfil inativo sai da soma', async () => {
  const world = await createAccessWorld();
  const duplo = await withUsersViewer(world);
  assert.equal(await world.authorizer.can(duplo, 'audit', 'view'), true);
  assert.equal(await world.authorizer.can(duplo, 'users', 'view'), true);

  const diretoria = await world.store.getProfile(world.profileIds.get('DIRETORIA'));
  await world.store.updateProfile({ ...diretoria, active: false, version: 2 }, 1);
  assert.equal(await world.authorizer.can(duplo, 'audit', 'view'), false);
  assert.equal(await world.authorizer.can(duplo, 'users', 'view'), true);
});

test('F35-TC-006 falha segura: identidade ausente, usuário inexistente, módulo/ação desconhecidos, sem perfil', async () => {
  const { authorizer, identity, store } = await createAccessWorld();
  for (const bad of [undefined, null, {}, { userId: '' }, { userId: 42 }, { userId: 'u-inexistente' }]) {
    assert.equal(await authorizer.can(bad, 'users', 'view'), false, JSON.stringify(bad));
  }

  assert.equal(await authorizer.can(identity('admin'), 'modulo-inexistente', 'view'), false);
  assert.equal(await authorizer.can(identity('admin'), 'users', 'apagar-tudo'), false);
  assert.equal(await authorizer.can(identity('admin'), 'constructor', 'view'), false);
  assert.equal(await authorizer.can(identity('admin'), 'users', 'toString'), false);
  // Módulos do PeopleFlow que não existem no Pulso.
  for (const module of ['collaborators', 'salary', 'imports', 'lgpd', 'esocial']) {
    assert.equal(await authorizer.can(identity('admin'), module, 'view'), false, module);
  }

  await store.saveUser({ id: 'u-sem-perfil', active: true, profileIds: [] });
  assert.equal(await authorizer.can({ userId: 'u-sem-perfil' }, 'users', 'view'), false);
});

test('F35-TC-007 falha no repositório vira erro, nunca permissão', async () => {
  const failing = createAuthorizer({
    combineProfiles: unionOfActiveProfiles,
    store: {
      getUser: async () => ({ id: 'u', active: true, profileIds: ['p'] }),
      getProfiles: async () => {
        throw new Error('banco indisponível');
      },
      findGrants: async () => [],
    },
  });
  await assert.rejects(failing.ensure({ userId: 'u' }, 'users', 'view'), /indisponível/);
});

test('F35-TC-008 a identidade não carrega permissões: perfis enviados pelo cliente são ignorados', async () => {
  const { authorizer, identity } = await createAccessWorld();
  const forged = {
    ...identity('diretoria'),
    profileIds: ['qualquer'],
    profiles: ['ADMIN'],
    permissions: [{ module: 'users', action: 'create' }],
  };
  assert.equal(await authorizer.can(forged, 'users', 'create'), false);
});

test('F35-TC-009 sem cache: permissão removida deixa de valer na verificação seguinte', async () => {
  const { authorizer, identity, store, profileIds } = await createAccessWorld();
  assert.equal(await authorizer.can(identity('admin'), 'users', 'create'), true);
  await store.removeGrant({ profileId: profileIds.get('ADMIN'), module: 'users', action: 'create' });
  assert.equal(await authorizer.can(identity('admin'), 'users', 'create'), false);
});

function adminService(world, overrides = {}) {
  return createAccessAdminService({
    store: world.store,
    authorizer: world.authorizer,
    gate: world.gate,
    audit: world.audit,
    transaction: world.transaction,
    newId: sequentialIds('new-profile'),
    ...overrides,
  });
}

test('F35-TC-016 administração de perfis não monta sem transação (proteção do último administrador sob concorrência)', async () => {
  const world = await createAccessWorld();
  assert.throws(() => adminService(world, { transaction: undefined }), { code: 'transaction-required' });
});

test('F35-TC-017 duas revogações simultâneas não removem juntas os dois últimos administradores', async () => {
  const world = await createAccessWorld();
  const service = adminService(world);
  const admin = world.identity('admin');
  // O admin2 passa para um perfil reserva que também administra: dois perfis administradores, um usuário em cada.
  const backup = await service.createProfile(admin, { code: 'ADMIN_RESERVA', name: 'Administrador reserva' }, 'c1');
  // Administrar perfis = ver E editar perfis.
  await service.grant(admin, backup.id, 'access-profiles', 'view', 'c2a');
  await service.grant(admin, backup.id, 'access-profiles', 'edit', 'c2');
  // O reserva também aprova pedidos de acesso: a fila continua com dois aprovadores (M1); a disputa é só pelo administrador.
  await world.store.addGrant({ profileId: backup.id, module: 'approvals-access', action: 'approve' });
  await world.store.saveUser({ id: USERS.admin2.id, active: true, profileIds: [backup.id] });

  const results = await Promise.allSettled([
    service.revoke(admin, world.profileIds.get('ADMIN'), 'access-profiles', 'edit', 'c3'),
    service.revoke(world.identity('admin2'), backup.id, 'access-profiles', 'edit', 'c4'),
  ]);
  assert.deepEqual(
    results.map((result) => result.status),
    ['fulfilled', 'rejected'],
  );
  assert.equal(results[1].reason.code, 'last-administrator');
  const adminGrants = (await world.store.listGrants()).filter((g) => g.module === 'access-profiles' && g.action === 'edit');
  assert.equal(adminGrants.length, 1);
});

test('F35-TC-010 perfil novo criado como dado, com permissão concedida, passa pelo portão e é auditado', async () => {
  const world = await createAccessWorld();
  const service = adminService(world);
  const profile = await service.createProfile(world.identity('admin'), { code: 'auditor', name: 'Auditoria interna' }, 'corr-1');
  assert.equal(profile.code, 'AUDITOR');
  await service.grant(world.identity('admin'), profile.id, 'audit', 'view', 'corr-2');
  await world.store.saveUser({ id: 'u-auditor', active: true, profileIds: [profile.id] });
  assert.equal(await world.authorizer.can({ userId: 'u-auditor' }, 'audit', 'view'), true);

  assert.equal(world.gateRequests.length, 2);
  const trail = await world.audit.list();
  assert.deepEqual(
    trail.map((entry) => [entry.operation, entry.correlationId]),
    [
      ['create', 'corr-1'],
      ['grant', 'corr-2'],
    ],
  );
  assert.equal(trail[0].actorUserId, USERS.admin.id);
});

test('F35-TC-011 administração de perfis exige permissão; código duplicado, inválido e permissão fora do catálogo são recusados', async () => {
  const world = await createAccessWorld();
  const service = adminService(world);
  await assert.rejects(service.createProfile(world.identity('operador'), { code: 'X1', name: 'X' }, 'c'), AccessDeniedError);
  await assert.rejects(service.createProfile(world.identity('diretoria'), { code: 'X1', name: 'X' }, 'c'), AccessDeniedError);
  await assert.rejects(service.createProfile(world.identity('admin'), { code: 'operador', name: 'Outro operador' }, 'c'), {
    code: 'duplicate-code',
    message: 'Já existe um perfil com este código.',
  });
  await assert.rejects(service.createProfile(world.identity('admin'), { code: '1abc', name: 'X' }, 'c'), { code: 'invalid-code' });
  await assert.rejects(service.grant(world.identity('admin'), world.profileIds.get('OPERADOR'), 'tudo', 'view', 'c'), {
    code: 'unknown-permission',
  });
  assert.equal((await world.audit.list()).length, 0);
});

test('F35-TC-012 nunca fica sem administrador (ver + editar perfis); o ADMIN oficial não é inativado (P-63)', async () => {
  const world = await createAccessWorld();
  const service = adminService(world);
  const admin = world.identity('admin');
  const adminProfileId = world.profileIds.get('ADMIN');
  await assert.rejects(service.setProfileActive(admin, adminProfileId, false, 1, 'c'), { code: 'protected-profile' });
  for (const action of ['edit', 'view']) {
    // O próprio ADMIN tirando de si "editar" ou "ver" perfis, sendo o único perfil que administra: recusado.
    await assert.rejects(service.revoke(admin, adminProfileId, 'access-profiles', action, 'c'), {
      code: 'last-administrator',
      message: 'Pelo menos um perfil ativo precisa administrar os perfis.',
    });
  }

  // Com um segundo administrador ativo em outro perfil, retirar do ADMIN é permitido.
  const backup = await service.createProfile(admin, { code: 'ADMIN_RESERVA', name: 'Administrador reserva' }, 'c1');
  await service.grant(admin, backup.id, 'access-profiles', 'view', 'c2a');
  await service.grant(admin, backup.id, 'access-profiles', 'edit', 'c2');
  await world.store.saveUser({ id: 'u-admin-3', active: true, profileIds: [backup.id] });
  await service.revoke(admin, adminProfileId, 'access-profiles', 'edit', 'c3');
  // Agora o reserva é o último administrador: inativá-lo é recusado.
  await assert.rejects(service.setProfileActive({ userId: 'u-admin-3' }, backup.id, false, 1, 'c4'), { code: 'last-administrator' });
});

test('F35-TC-013 concorrência: versão desatualizada é recusada', async () => {
  const world = await createAccessWorld();
  const service = adminService(world);
  await assert.rejects(
    service.setProfileActive(world.identity('admin'), world.profileIds.get('OPERADOR'), false, 7, 'c'),
    ConcurrencyError,
  );
});

test('F35-TC-014 portão recusando: perfil não é criado nem auditado', async () => {
  const world = await createAccessWorld();
  const service = adminService(world, { gate: createApprovalRequiredGate() });
  await assert.rejects(service.createProfile(world.identity('admin'), { code: 'NOVO', name: 'Novo' }, 'c'), ChangeNotApprovedError);
  assert.equal((await world.store.listProfiles()).length, 5);
  assert.equal((await world.audit.list()).length, 0);
});

test('F35-TC-015 catálogo: E0 (perfis, usuários, trilha, aprovações de acesso) + E1 (cadastros, parâmetros, competência, ajustes e as três aprovações) + E2 (cadastros do G3); segregação da DA-41 e aprovações restritas (E9)', () => {
  const byFeature = (feature) => Object.keys(MODULES).filter((key) => MODULES[key].feature === feature);
  assert.deepEqual(byFeature('E0'), ['access-profiles', 'users', 'audit', 'approvals-access']);
  assert.deepEqual(byFeature('E1'), [
    'clients',
    'client-contacts',
    'parameters',
    'competences',
    'adjustments',
    'approvals-registry',
    'approvals-parameters',
    'approvals-competence',
  ]);
  assert.deepEqual(byFeature('E2'), ['g3-setup', 'g3']);
  assert.deepEqual(byFeature('E3'), ['g1g2-setup', 'g1g2']);
  assert.deepEqual(byFeature('E4'), ['abl-setup', 'abl']);
  assert.deepEqual(byFeature('E5'), ['gerador', 'lixo']);
  assert.deepEqual(byFeature('E6'), ['demonstrativos', 'approvals-emission']);
  assert.deepEqual(byFeature('NSI-36'), ['projetos']); // base do PROJETOS (GEP), sem permissão em perfil oficial
  assert.equal(Object.keys(MODULES).length, 23, 'nenhum módulo sem entrega');

  // E9, item 8 (revisão técnica de 07/11/2026, 2.1; DA-41): as quatro aprovações de cobrança × administrar acesso.
  const business = ['approvals-registry', 'approvals-parameters', 'approvals-competence', 'approvals-emission'];
  assert.deepEqual(
    SEGREGATION_RULES.map((rule) => `${rule.module}:${rule.action} × ${rule.conflict.module}:${rule.conflict.action}`).sort(),
    business
      .flatMap((module) => ['access-profiles:edit', 'users:edit', 'approvals-access:approve'].map((c) => `${module}:approve × ${c}`))
      .sort(),
  );
  assert.deepEqual([...SELF_GRANT_FORBIDDEN].sort(), ['approvals-access|approve', ...business.map((m) => `${m}|approve`)].sort());
  // Toda permissão inicial está na matriz do catálogo.
  for (const grant of INITIAL_GRANTS) {
    assert.ok(MODULES[grant.module].actions.includes(grant.action), `${grant.profile} × ${grant.module} × ${grant.action}`);
  }
});

test('F35-TC-019 seed só em repositório vazio; identidade técnica (systemKey) é única no repositório', async () => {
  const world = await createAccessWorld();
  await assert.rejects(applyInitialAccessSeed(world.store, sequentialIds('again')), /repositório sem perfis/);
  await assert.rejects(
    world.store.insertProfile({ id: 'p-x', systemKey: SYSTEM_PROFILE_KEYS.operador, code: 'X', name: 'X', active: true, version: 1 }),
    /systemKey/,
  );
  const official = (await world.store.listProfiles()).filter((profile) => profile.systemKey === SYSTEM_PROFILE_KEYS.operador);
  assert.equal(official.length, 1);
});

test('F35-TC-020 permissões iniciais (DA-33, DA-41 e DA-45, propostas): ADMIN mantém acesso; OPERADOR lança; APROVADOR decide; FINANCEIRO e DIRETORIA consultam', async () => {
  const { authorizer, identity } = await createAccessWorld();
  const consult = [
    'clients:view',
    'parameters:view',
    'competences:view',
    'g3-setup:view',
    'g3:view',
    'g1g2-setup:view',
    'g1g2:view',
    'abl-setup:view',
    'abl:view',
    'gerador:view',
    'lixo:view',
    'demonstrativos:view',
  ];
  const adminPermissions = [
    'access-profiles:view',
    'access-profiles:create',
    'access-profiles:edit',
    'access-profiles:export',
    'users:view',
    'users:create',
    'users:edit',
    'audit:view',
    'approvals-access:approve',
    ...consult,
  ];
  const sorted = async (key) => [...(await authorizer.permissionsOf(identity(key)))].sort();
  assert.deepEqual(await sorted('admin'), [...adminPermissions].sort());
  assert.deepEqual(await sorted('admin2'), [...adminPermissions].sort());
  assert.deepEqual(
    await sorted('operador'),
    [
      'clients:view',
      'clients:create',
      'clients:edit',
      'clients:export',
      'client-contacts:view',
      'client-contacts:edit',
      'parameters:view',
      'parameters:edit',
      'competences:view',
      'competences:edit',
      'adjustments:view',
      'adjustments:create',
      'g3-setup:view',
      'g3-setup:edit',
      'g3:view',
      'g3:edit',
      'g1g2-setup:view',
      'g1g2-setup:edit',
      'g1g2:view',
      'g1g2:edit',
      'abl-setup:view',
      'abl-setup:edit',
      'abl:view',
      'abl:edit',
      'gerador:view',
      'gerador:edit',
      'lixo:view',
      'lixo:edit',
      'demonstrativos:view',
      'demonstrativos:edit',
    ].sort(),
  );
  assert.deepEqual(
    await sorted('aprovador'),
    [
      ...consult,
      'adjustments:view',
      'approvals-registry:approve',
      'approvals-parameters:approve',
      'approvals-competence:approve',
      'approvals-emission:approve',
    ].sort(),
  );
  // DA-45: o FINANCEIRO também exporta (CSV de clientes) e vê os contatos para o comunicado.
  assert.deepEqual(await sorted('financeiro'), [...consult, 'adjustments:view', 'clients:export', 'client-contacts:view'].sort());
  assert.deepEqual(await sorted('diretoria'), [...consult, 'adjustments:view', 'audit:view'].sort());
});
