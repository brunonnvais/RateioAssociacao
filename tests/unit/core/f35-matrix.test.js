// F35 fase A — matriz de permissões, gravação de uma vez, nome único, último administrador, perfis oficiais (P-63).
// Dados SINTÉTICOS.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PERMISSION_MATRIX } from '../../../src/server/core/access/catalog.js';
import { LAST_ADMIN_MESSAGE, createAccessAdminService } from '../../../src/server/core/access/access-admin-service.js';
import { createApprovalRequiredGate } from '../../../src/server/core/audit/change-gate.js';
import { ChangeNotApprovedError, ConcurrencyError, ValidationError } from '../../../src/server/core/shared/errors.js';
import { createAccessWorld, USERS } from '../../helpers/access-world.js';
import { sequentialIds } from '../../helpers/synthetic.js';

const service = (world, overrides = {}) =>
  createAccessAdminService({
    store: world.store,
    authorizer: world.authorizer,
    gate: world.gate,
    audit: world.audit,
    transaction: world.transaction,
    newId: sequentialIds('p'),
    ...overrides,
  });
/** Consultas da E1 e da E2 que a DIRETORIA já tem (DA-41): repetidas nas matrizes salvas para não serem retiradas. */
const DIRETORIA_E1 = Object.freeze(
  [
    'clients',
    'parameters',
    'competences',
    'adjustments',
    'g3-setup',
    'g3',
    'g1g2-setup',
    'g1g2',
    'abl-setup',
    'abl',
    'gerador',
    'lixo',
    'demonstrativos',
  ].map((module) => Object.freeze({ module, action: 'view' })),
);
const marked = (detail) =>
  detail.matrix.flatMap((entry) => entry.actions.filter((a) => a.granted).map((a) => `${entry.module}:${a.action}`));

test('F35-TC-030 a matriz vem do catálogo do código: 46 caixas (só ações usadas: 9 da E0 + 15 da E1 + 4 da E2 + 4 da E3 + 4 da E4 + 4 da E5 + 3 da E6 + 3 da NSI-36); "aprovar" só nas aprovações; "excluir" não aparece', () => {
  assert.equal(
    PERMISSION_MATRIX.reduce((total, entry) => total + entry.actions.length, 0),
    46,
  );
  assert.ok(PERMISSION_MATRIX.every((entry) => !entry.actions.includes('delete')));
  assert.deepEqual(
    PERMISSION_MATRIX.filter((entry) => entry.actions.includes('approve')).map((entry) => entry.module),
    ['approvals-access', 'approvals-registry', 'approvals-parameters', 'approvals-competence', 'approvals-emission'],
  );
  assert.deepEqual(PERMISSION_MATRIX.find((entry) => entry.module === 'users').actions, ['view', 'create', 'edit']);
  // Só os contatos de clientes (dado pessoal) são sensíveis, com o aviso da tela de perfis.
  assert.deepEqual(
    PERMISSION_MATRIX.filter((entry) => entry.sensitive).map((entry) => entry.module),
    ['client-contacts'],
  );
  assert.ok(PERMISSION_MATRIX.every((entry) => entry.sensitive === (entry.sensitiveNote !== null)));
});

test('F35-TC-031 detalhe: matriz marcada do perfil; ADMIN oficial não pode ser inativado; os demais sem acesso à tela', async () => {
  const world = await createAccessWorld();
  const admin = world.identity('admin');
  const diretoria = await service(world).getProfile(admin, world.profileIds.get('DIRETORIA'));
  assert.deepEqual(marked(diretoria), [
    'audit:view',
    'clients:view',
    'parameters:view',
    'competences:view',
    'adjustments:view',
    'g3-setup:view',
    'g3:view',
    'g1g2-setup:view',
    'g1g2:view',
    'abl-setup:view',
    'abl:view',
    'gerador:view',
    'lixo:view',
    'demonstrativos:view',
  ]);
  assert.deepEqual([diretoria.official, diretoria.canDeactivate, diretoria.canEdit], [true, true, true]);
  const adminProfile = await service(world).getProfile(admin, world.profileIds.get('ADMIN'));
  assert.equal(adminProfile.canDeactivate, false);
  assert.equal(marked(adminProfile).length, 21); // 9 da E0 + consulta de clientes, parâmetros, competências, dos rateios e dos demonstrativos
  assert.ok(
    marked(await service(world).getProfile(admin, world.profileIds.get('OPERADOR'))).every(
      (key) => !key.startsWith('access-') && !key.startsWith('users'),
    ),
  );
  for (const key of ['operador', 'aprovador', 'financeiro', 'diretoria']) {
    await assert.rejects(service(world).getProfile(world.identity(key), world.profileIds.get('DIRETORIA')), { code: 'access-denied' });
  }

  await assert.rejects(service(world).getProfile(admin, 'nao-existe'), { code: 'not-found' });
});

test('F35-TC-032 salvar a matriz: concede e retira de uma vez, um item de auditoria por permissão, versão +1', async () => {
  const world = await createAccessWorld();
  const admin = world.identity('admin');
  const diretoria = world.profileIds.get('DIRETORIA');
  const before = (await world.audit.list()).length;
  const result = await service(world).saveMatrix(
    admin,
    diretoria,
    [
      { module: 'users', action: 'view' }, // nova
      { module: 'access-profiles', action: 'view' }, // nova
      ...DIRETORIA_E1,
    ], // "trilha × ver" foi desmarcada → retirada
    1,
    'c1',
  );
  assert.deepEqual([result.unchanged, result.granted, result.revoked, result.profile.version], [false, 2, 1, 2]);
  const entries = (await world.audit.list()).slice(before);
  assert.deepEqual(
    entries.map((entry) => [entry.operation, entry.after?.module ?? entry.before.module, entry.after?.action ?? entry.before.action]),
    [
      ['grant', 'users', 'view'],
      ['grant', 'access-profiles', 'view'],
      ['revoke', 'audit', 'view'],
    ],
  );
  assert.ok(entries.every((entry) => entry.correlationId === 'c1' && entry.entityId === diretoria));
  assert.equal(await world.authorizer.can(world.identity('diretoria'), 'users', 'view'), true); // efeito imediato
  assert.equal(await world.authorizer.can(world.identity('diretoria'), 'audit', 'view'), false);
});

test('F35-TC-033 salvar sem mudança não grava (nem trilha nem versão); versão desatualizada 409 sem gravar nada', async () => {
  const world = await createAccessWorld();
  const admin = world.identity('admin');
  const diretoria = world.profileIds.get('DIRETORIA');
  const before = (await world.audit.list()).length;
  const same = await service(world).saveMatrix(admin, diretoria, [{ module: 'audit', action: 'view' }, ...DIRETORIA_E1], 1, 'c1');
  assert.deepEqual([same.unchanged, same.profile.version], [true, 1]);
  assert.equal((await world.audit.list()).length, before);
  await assert.rejects(service(world).saveMatrix(admin, diretoria, [{ module: 'users', action: 'view' }], 9, 'c2'), ConcurrencyError);
  assert.equal(await world.authorizer.can(world.identity('diretoria'), 'users', 'view'), false);
  await assert.rejects(service(world).saveMatrix(admin, diretoria, [{ module: 'audit', action: 'delete' }], 1, 'c3'), ValidationError);
  await assert.rejects(service(world).saveMatrix(admin, diretoria, 'tudo', 1, 'c4'), { code: 'invalid-matrix' });
});

test('F35-TC-034 matriz: o último administrador não perde "ver" nem "editar" perfis; nada é gravado na recusa', async () => {
  const world = await createAccessWorld();
  const admin = world.identity('admin');
  const adminProfile = world.profileIds.get('ADMIN');
  const keep = [
    { module: 'access-profiles', action: 'view' },
    { module: 'access-profiles', action: 'create' },
    { module: 'access-profiles', action: 'edit' },
    { module: 'users', action: 'view' },
    { module: 'audit', action: 'view' },
  ];
  for (const removed of ['view', 'edit']) {
    await assert.rejects(
      service(world).saveMatrix(
        admin,
        adminProfile,
        keep.filter((g) => !(g.module === 'access-profiles' && g.action === removed)),
        1,
        'c',
      ),
      { code: 'last-administrator', message: LAST_ADMIN_MESSAGE },
    );
  }

  assert.equal(LAST_ADMIN_MESSAGE, 'Pelo menos um perfil ativo precisa administrar os perfis.');
  assert.equal((await world.store.getProfile(adminProfile)).version, 1);
  assert.equal(await world.authorizer.can(admin, 'access-profiles', 'edit'), true);
});

test('F35-TC-035 portão recusando: nada da matriz é gravado (transação desfeita, sem trilha)', async () => {
  const world = await createAccessWorld();
  const admin = world.identity('admin');
  const before = (await world.audit.list()).length;
  await assert.rejects(
    service(world, { gate: createApprovalRequiredGate() }).saveMatrix(
      admin,
      world.profileIds.get('OPERADOR'),
      [{ module: 'audit', action: 'view' }],
      1,
      'c',
    ),
    ChangeNotApprovedError,
  );
  assert.equal((await world.store.getProfile(world.profileIds.get('OPERADOR'))).version, 1);
  assert.equal((await world.audit.list()).length, before);
  assert.equal(await world.authorizer.can(world.identity('operador'), 'audit', 'view'), false);
});

test('F35-TC-036 novo perfil: todos os erros de uma vez; nome único sem diferenciar maiúsculas nem espaços', async () => {
  const world = await createAccessWorld();
  const admin = world.identity('admin');
  await assert.rejects(service(world).createProfile(admin, { code: '', name: '' }, 'c'), (error) => {
    assert.deepEqual(
      error.details.errors.map((item) => item.message),
      ['Informe o código do perfil.', 'Informe o nome do perfil.'],
    );
    return true;
  });
  await assert.rejects(service(world).createProfile(admin, { code: 'OUTRO', name: '  operador   (FACILITIES) ' }, 'c'), {
    code: 'duplicate-name',
    message: 'Já existe um perfil com este nome.',
  });
  await assert.rejects(service(world).createProfile(admin, { code: 'diretoria', name: 'Outro nome' }, 'c'), { code: 'duplicate-code' });
  await assert.rejects(service(world).createProfile(admin, { code: 'X', name: 'Curto' }, 'c'), { code: 'invalid-code' });
  await assert.rejects(service(world).createProfile(admin, { code: 'LONGO', name: 'n'.repeat(201) }, 'c'), { code: 'too-long' });
  const created = await service(world).createProfile(admin, { code: 'auditoria_int', name: '  Auditoria   interna ' }, 'c');
  assert.deepEqual([created.code, created.name, created.systemKey], ['AUDITORIA_INT', 'Auditoria interna', null]);
});

test('F35-TC-037 ativar/inativar sem mudança não grava; perfil inativo perde o acesso na próxima verificação', async () => {
  const world = await createAccessWorld();
  const admin = world.identity('admin');
  const diretoria = world.profileIds.get('DIRETORIA');
  const before = (await world.audit.list()).length;
  assert.equal((await service(world).setProfileActive(admin, diretoria, true, 1, 'c')).version, 1); // já ativo
  assert.equal((await world.audit.list()).length, before);
  await service(world).setProfileActive(admin, diretoria, false, 1, 'c2');
  assert.equal(await world.authorizer.can(world.identity('diretoria'), 'audit', 'view'), false);
});

test('F35-TC-038 pessoas do perfil: incluir e tirar; ninguém fica sem perfil; não tira o último administrador; toda mudança vai à etapa "access"', async () => {
  const world = await createAccessWorld();
  const admin = world.identity('admin');
  // E9 (segregação, DA-41): o perfil "outro" é a DIRETORIA — os ADMIN entram nele mais abaixo, e no APROVADOR não podem
  // (administrar acesso × aprovar cobrança, somando perfis). A DIRETORIA também aprova pedidos de acesso: tirar um ADMIN não
  // derruba a fila abaixo de dois aprovadores (M1).
  const aprovador = world.profileIds.get('DIRETORIA');
  await world.store.addGrant({ profileId: aprovador, module: 'approvals-access', action: 'approve' });
  const members = await service(world, { users: { loginOf: async (id) => `${id}@login` } }).listMembers(admin, aprovador);
  assert.deepEqual(
    members.members.map((item) => item.userId),
    [USERS.diretoria.id],
  );
  assert.equal(members.candidates.length, 5);

  await service(world).setMember(admin, aprovador, USERS.operador.id, true, 'c1');
  assert.ok((await world.store.getUser(USERS.operador.id)).profileIds.includes(aprovador));
  assert.deepEqual(await service(world).setMember(admin, aprovador, USERS.operador.id, true, 'c2'), { unchanged: true });
  await assert.rejects(service(world).setMember(admin, aprovador, USERS.diretoria.id, false, 'c3'), { code: 'last-group' });
  await assert.rejects(service(world).setMember(admin, aprovador, 'nao-existe', true, 'c4'), { code: 'invalid-user' });
  // Tirar os dois ADMIN do perfil ADMIN: o segundo é recusado (ninguém mais administra).
  const adminProfile = world.profileIds.get('ADMIN');
  await service(world).setMember(admin, aprovador, USERS.admin2.id, true, 'c5');
  // Incluir a si mesmo num perfil com aprovação de acesso (restrita desde a E9) é recusado: quem inclui é o ADMIN2.
  await assert.rejects(service(world).setMember(admin, aprovador, USERS.admin.id, true, 'c7'), { code: 'self-restricted-grant' });
  await service(world).setMember(world.identity('admin2'), aprovador, USERS.admin.id, true, 'c7');
  await service(world).setMember(admin, adminProfile, USERS.admin2.id, false, 'c6');
  await assert.rejects(service(world).setMember(admin, adminProfile, USERS.admin.id, false, 'c8'), { code: 'last-administrator' });

  const trail = await world.audit.list({ entityType: 'profile', entityId: aprovador });
  assert.deepEqual(
    trail.map((entry) => entry.operation),
    ['add-member', 'add-member', 'add-member'],
  );
  assert.ok(world.gateRequests.every((request) => JSON.stringify(request.proposal.routing.steps) === '[{"kind":"access"}]'));
});
