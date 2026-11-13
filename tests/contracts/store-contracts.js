// Contratos das portas de persistência do núcleo. A MESMA suíte roda com os repositórios em memória (testes rápidos)
// e com os adaptadores Prisma em MySQL real (integração), para que trocar o adaptador não mude o comportamento.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ConcurrencyError, PendingChangeExistsError } from '../../src/server/core/shared/errors.js';

/**
 * @param {string} label
 * @param {() => Promise<{ access, audit, approvals, cleanup?: () => Promise<void> }>} createStores
 */
export function defineStoreContracts(label, createStores) {
  const withStores = (name, run) =>
    test(`[${label}] ${name}`, async () => {
      const stores = await createStores();
      try {
        await run(stores);
      } finally {
        await stores.cleanup?.();
      }
    });

  withStores('acesso: usuário com perfis, perfis, permissões; systemKey única e imutável; versão', async ({ access }) => {
    await access.insertProfile({ id: 'p1', systemKey: 'system:operador', code: 'OPERADOR', name: 'Operador', active: true, version: 1 });
    await access.insertProfile({ id: 'p2', systemKey: null, code: 'PORTARIA', name: 'Portaria', active: true, version: 1 });
    await assert.rejects(
      access.insertProfile({ id: 'p3', systemKey: 'system:operador', code: 'X', name: 'X', active: true, version: 1 }),
      /systemKey/,
    );

    // Nome do perfil único SEM diferenciar maiúsculas (índice do banco com collation as_ci).
    await assert.rejects(
      access.insertProfile({ id: 'p9', systemKey: null, code: 'PORTARIA2', name: 'PORTARIA', active: true, version: 1 }),
      { code: 'duplicate-name', message: 'Já existe um perfil com este nome.' },
    );
    await access.saveUser({ id: 'u1', active: true, profileIds: ['p2', 'p1'] });
    // A ordem dos perfis do usuário não tem significado ("perfil principal" exigiria campo próprio — P-47).
    const user = await access.getUser('u1');
    assert.deepEqual({ ...user, profileIds: [...user.profileIds].sort() }, { id: 'u1', active: true, profileIds: ['p1', 'p2'] });
    assert.equal(await access.getUser('nao-existe'), null);
    await access.saveUser({ id: 'u1', active: false, profileIds: ['p1'] });
    assert.deepEqual(await access.getUser('u1'), { id: 'u1', active: false, profileIds: ['p1'] });
    assert.deepEqual(
      (await access.listUsers()).map((item) => item.id),
      ['u1'],
    );

    const p1 = await access.getProfile('p1');
    await access.updateProfile({ ...p1, name: 'Operador renomeado', version: 2 }, 1);
    await assert.rejects(access.updateProfile({ ...p1, version: 3 }, 1), ConcurrencyError);
    await assert.rejects(access.updateProfile({ ...p1, systemKey: null, version: 3 }, 2), /systemKey/);
    assert.equal((await access.getProfile('p1')).systemKey, 'system:operador');

    await access.addGrant({ profileId: 'p1', module: 'users', action: 'view' });
    await access.addGrant({ profileId: 'p1', module: 'users', action: 'view' });
    await access.addGrant({ profileId: 'p2', module: 'audit', action: 'view' });
    assert.equal((await access.findGrants(['p1'])).length, 1);
    await access.removeGrant({ profileId: 'p1', module: 'users', action: 'view' });
    assert.deepEqual(await access.findGrants(['p1']), []);
    assert.equal((await access.listGrants()).length, 1);
    assert.equal((await access.getProfiles(['p1', 'p2', 'x'])).length, 2);
  });

  withStores('auditoria: append e list na ordem, filtros, registros imutáveis, sem update/delete', async ({ audit }) => {
    const entry = (n, extra = {}) => ({
      id: `a-${n}`,
      occurredAt: `2026-10-08T12:00:0${n}.000Z`,
      actorUserId: 'u1',
      operation: 'update',
      entityType: 'user',
      entityId: 'u9',
      before: { active: true, login: 'antes@empresa.example' },
      after: { active: false, login: 'depois@empresa.example' },
      sensitiveFields: ['login'],
      correlationId: 'corr-1',
      context: { gate: 'approval-queue', actorLogin: 'admin.ficticio' },
      ...extra,
    });
    await audit.append(entry(1));
    await audit.append(entry(2, { entityId: 'u8', before: null, correlationId: 'corr-2' }));
    const all = await audit.list();
    assert.deepEqual(
      all.map((e) => e.id),
      ['a-1', 'a-2'],
    );
    assert.deepEqual(all[0], entry(1));
    assert.equal(all[1].before, null);
    assert.deepEqual(
      (await audit.list({ entityId: 'u8' })).map((e) => e.id),
      ['a-2'],
    );
    assert.deepEqual(
      (await audit.list({ correlationId: 'corr-1' })).map((e) => e.id),
      ['a-1'],
    );
    assert.throws(() => {
      all[0].after.active = true;
    }, TypeError);
    // Página da trilha de UM registro, mais recente primeiro, com o total.
    await audit.append(entry(3));
    await audit.append(entry(4));
    const first = await audit.listPage({ entityType: 'user', entityId: 'u9', offset: 0, limit: 2 });
    assert.deepEqual([first.total, first.entries.map((e) => e.id)], [3, ['a-4', 'a-3']]);
    const second = await audit.listPage({ entityType: 'user', entityId: 'u9', offset: 2, limit: 2 });
    assert.deepEqual(
      second.entries.map((e) => e.id),
      ['a-1'],
    );
    assert.deepEqual(await audit.listPage({ entityType: 'user', entityId: 'nao-existe', offset: 0, limit: 20 }), {
      total: 0,
      entries: [],
    });
    assert.equal(typeof audit.update, 'undefined');
    assert.equal(typeof audit.delete, 'undefined');
  });

  withStores(
    'fila de aprovação: UMA pendência por trava; versão; decidido libera a trava; listas mais recentes primeiro',
    async ({ approvals }) => {
      const request = (id, extra = {}) => ({
        id,
        module: 'users',
        entityType: 'user',
        entityId: null,
        operation: 'create',
        lockKey: 'user-login:nova@empresa.example',
        pendingLock: 'user-login:nova@empresa.example',
        label: 'Novo usuário nova@empresa.example',
        status: 'pending',
        requestedBy: 'u-admin',
        requestedByLogin: 'admin.ficticio',
        requestedAt: '2026-10-08T12:00:00.000Z',
        decidedAt: null,
        reason: null,
        correlationId: `corr-${id}`,
        version: 1,
        payload: {
          before: null,
          after: { login: 'nova@empresa.example', profiles: ['OPERADOR'] },
          steps: [{ kind: 'access' }],
          events: [],
        },
        ...extra,
      });
      await approvals.insert(request('r1'));
      assert.deepEqual(await approvals.get('r1'), request('r1'));
      assert.equal(await approvals.get('nao-existe'), null);
      await assert.rejects(
        approvals.insert(request('r2')),
        (error) => error instanceof PendingChangeExistsError && error.details.requestId === 'r1',
      );
      assert.equal((await approvals.findPendingByLock('user-login:nova@empresa.example')).id, 'r1');

      const approved = request('r1', { status: 'approved', pendingLock: null, decidedAt: '2026-10-08T12:05:00.000Z', version: 2 });
      await assert.rejects(approvals.update({ ...approved, version: 3 }, 2), ConcurrencyError);
      await approvals.update(approved, 1);
      assert.deepEqual(await approvals.get('r1'), approved);
      assert.equal(await approvals.findPendingByLock('user-login:nova@empresa.example'), null);
      // Decidido o primeiro, a trava fica livre para um pedido novo do mesmo registro.
      await approvals.insert(request('r2', { requestedAt: '2026-10-08T13:00:00.000Z', requestedBy: 'u-admin2' }));
      assert.deepEqual(
        (await approvals.list()).map((item) => item.id),
        ['r2', 'r1'],
      );
      assert.deepEqual(
        (await approvals.list({ status: 'pending' })).map((item) => item.id),
        ['r2'],
      );
      assert.deepEqual(
        (await approvals.list({ requestedBy: 'u-admin' })).map((item) => item.id),
        ['r1'],
      );
    },
  );
}

/** Regressões (comparação exata, atomicidade). */
export function defineStoreContractRegressions(label, createStores) {
  const withStores = (name, run) =>
    test(`[${label}] ${name}`, async () => {
      const stores = await createStores();
      try {
        await run(stores);
      } finally {
        await stores.cleanup?.();
      }
    });

  withStores('código do perfil comparado EXATAMENTE (maiúsculas contam)', async ({ access }) => {
    await access.insertProfile({ id: 'p1', systemKey: null, code: 'OP', name: 'OP', active: true, version: 1 });
    await access.insertProfile({ id: 'p2', systemKey: null, code: 'Op', name: 'Outro', active: true, version: 1 });
    await assert.rejects(access.insertProfile({ id: 'p3', systemKey: null, code: 'OP', name: 'Repetido', active: true, version: 1 }), {
      code: 'duplicate-code',
      message: 'Já existe um perfil com este código.',
    });
  });

  withStores('saveUser com perfil inexistente é recusado sem tocar nos vínculos atuais', async ({ access }) => {
    await access.insertProfile({ id: 'p1', systemKey: null, code: 'A', name: 'A', active: true, version: 1 });
    await access.saveUser({ id: 'u1', active: true, profileIds: ['p1'] });
    await assert.rejects(access.saveUser({ id: 'u1', active: true, profileIds: ['p1', 'nao-existe'] }), /Perfil inexistente/);
    assert.deepEqual((await access.getUser('u1')).profileIds, ['p1']);
  });
}

/** Credenciais do login próprio (F-01): login único e exato, situação do usuário, troca de login. */
export function defineCredentialContracts(label, createStores) {
  test(`[${label}] credenciais: login único e exato; usuário inativo; troca de login; usuário inexistente`, async () => {
    const { access, credentials, cleanup } = await createStores();
    try {
      await access.insertProfile({ id: 'p1', systemKey: null, code: 'A', name: 'A', active: true, version: 1 });
      await access.saveUser({ id: 'u1', active: true, profileIds: ['p1'] });
      await access.saveUser({ id: 'u2', active: false, profileIds: ['p1'] });
      assert.equal(await credentials.findByLogin('operador.ficticio'), null);
      assert.equal(await credentials.findLoginByUserId('u1'), null);

      await credentials.setCredentials('u1', 'operador.ficticio', 'hash-1');
      await credentials.setCredentials('u2', 'inativo.ficticio', 'hash-2');
      const pick = ({ userId, login, passwordHash, active, sessionVersion, mustChangePassword }) => ({
        userId,
        login,
        passwordHash,
        active,
        sessionVersion,
        mustChangePassword,
      });
      assert.deepEqual(pick(await credentials.findByLogin('operador.ficticio')), {
        userId: 'u1',
        login: 'operador.ficticio',
        passwordHash: 'hash-1',
        active: true,
        sessionVersion: 0,
        mustChangePassword: false, // senha definida pelo seed é definitiva
      });
      assert.ok((await credentials.findByLogin('operador.ficticio')).passwordChangedAt); // a contagem dos 90 dias começa
      // Versão de sessão: "Sair" incrementa e invalida os tokens anteriores do usuário.
      const session = async (id) =>
        (({ active, sessionVersion, login }) => ({ active, sessionVersion, login }))(await credentials.getSessionState(id));
      assert.deepEqual(await session('u1'), { active: true, sessionVersion: 0, login: 'operador.ficticio' });
      await credentials.bumpSessionVersion('u1');
      assert.deepEqual(await session('u1'), { active: true, sessionVersion: 1, login: 'operador.ficticio' });
      assert.equal((await credentials.findByLogin('operador.ficticio')).sessionVersion, 1);
      assert.equal(await credentials.getSessionState('nao-existe'), null);
      assert.equal((await credentials.findByLogin('inativo.ficticio')).active, false);
      assert.equal(await credentials.findByLogin('OPERADOR.Ficticio'), null);
      assert.equal(await credentials.findByLogin('operador.ficticio '), null);

      await assert.rejects(credentials.setCredentials('u2', 'operador.ficticio', 'h'), { code: 'duplicate-login' });
      await credentials.setCredentials('u1', 'operador.novo', 'hash-3');
      assert.equal(await credentials.findByLogin('operador.ficticio'), null);
      assert.equal(await credentials.findLoginByUserId('u1'), 'operador.novo');
      await assert.rejects(credentials.setCredentials('nao-existe', 'x', 'h'), /inexistente/);
    } finally {
      await cleanup?.();
    }
  });

  // E9 (revisão técnica de 07/11/2026, 1.1): o histórico de quem gerou cada senha provisória. Ids únicos por execução: o histórico
  // é append-only no MySQL (a limpeza entre os testes não o apaga).
  test(`[${label}] credenciais (E9): histórico de quem gerou as senhas provisórias, por usuário e desde uma data`, async () => {
    const { credentials, cleanup } = await createStores();
    const run = Math.random().toString(36).slice(2, 10);
    const [ana, bia, caio] = ['ana', 'bia', 'caio'].map((name) => `e9-${name}-${run}`);
    try {
      await credentials.recordIssuance({ id: `i1-${run}`, userId: ana, issuedBy: bia, issuedAt: '2026-10-01T10:00:00.000Z' });
      await credentials.recordIssuance({ id: `i2-${run}`, userId: ana, issuedBy: caio, issuedAt: '2026-10-20T10:00:00.000Z' });
      await credentials.recordIssuance({ id: `i3-${run}`, userId: bia, issuedBy: caio, issuedAt: '2026-10-10T10:00:00.000Z' });
      assert.deepEqual(await credentials.issuancesFor(ana), [
        { userId: ana, issuedBy: bia, issuedAt: '2026-10-01T10:00:00.000Z' },
        { userId: ana, issuedBy: caio, issuedAt: '2026-10-20T10:00:00.000Z' },
      ]);
      assert.deepEqual(await credentials.issuancesFor(`e9-ninguem-${run}`), []);
      const since = (await credentials.issuancesSince('2026-10-10T10:00:00.000Z')).filter((row) => row.userId.endsWith(run));
      assert.deepEqual(
        since.map((row) => [row.userId, row.issuedBy, row.issuedAt]),
        [
          [ana, caio, '2026-10-20T10:00:00.000Z'],
          [bia, caio, '2026-10-10T10:00:00.000Z'],
        ],
      );
    } finally {
      await cleanup?.();
    }
  });

  test(`[${label}] credenciais (DA-39): usuário sem senha tem login ocupado mas não entra; senha provisória, histórico e data da troca`, async () => {
    const { access, credentials, cleanup } = await createStores();
    try {
      await access.insertProfile({ id: 'p1', systemKey: null, code: 'A', name: 'A', active: true, version: 1 });
      await access.saveUser({ id: 'u1', active: true, profileIds: ['p1'] });
      await access.saveUser({ id: 'u2', active: true, profileIds: ['p1'] });
      // Aprovado o cadastro, o usuário nasce SEM senha: o login fica ocupado, mas não há como entrar.
      assert.equal(await credentials.isLoginTaken('nova@empresa.example'), false);
      await credentials.setCredentials('u1', 'nova@empresa.example', null);
      assert.equal(await credentials.isLoginTaken('nova@empresa.example'), true);
      assert.equal(await credentials.findByLogin('nova@empresa.example'), null);
      const withoutPassword = await credentials.findAccount('u1');
      assert.deepEqual([withoutPassword.login, withoutPassword.passwordHash], ['nova@empresa.example', null]);
      assert.equal(await credentials.findAccount('u2'), null); // sem login
      await assert.rejects(credentials.setCredentials('u2', 'nova@empresa.example', 'h'), { code: 'duplicate-login' });

      await credentials.setPassword('u1', {
        passwordHash: 'hash-provisorio',
        passwordHistory: [],
        passwordChangedAt: null,
        mustChangePassword: true,
        temporaryPasswordExpiresAt: '2026-10-16T12:00:00.000Z',
        passwordIssuedBy: 'u2', // revisão da E0 (A1): quem gerou a provisória
      });
      assert.equal((await credentials.findAccount('u1')).passwordIssuedBy, 'u2');
      const provisional = await credentials.findByLogin('nova@empresa.example');
      assert.deepEqual(
        [provisional.passwordHash, provisional.mustChangePassword, provisional.passwordChangedAt, provisional.temporaryPasswordExpiresAt],
        ['hash-provisorio', true, null, '2026-10-16T12:00:00.000Z'],
      );
      assert.equal((await credentials.getSessionState('u1')).mustChangePassword, true);

      await credentials.setPassword('u1', {
        passwordHash: 'hash-novo',
        passwordHistory: ['hash-provisorio'],
        passwordChangedAt: '2026-10-15T12:00:00.000Z',
        mustChangePassword: false,
        temporaryPasswordExpiresAt: null,
      });
      const changed = await credentials.findByLogin('nova@empresa.example');
      assert.deepEqual(
        [
          changed.passwordHash,
          changed.passwordHistory,
          changed.passwordChangedAt,
          changed.mustChangePassword,
          changed.temporaryPasswordExpiresAt,
        ],
        ['hash-novo', ['hash-provisorio'], '2026-10-15T12:00:00.000Z', false, null],
      );
      // A troca pela própria pessoa (sem passwordIssuedBy) não apaga quem gerou a provisória; null explícito apaga.
      assert.equal(changed.passwordIssuedBy, 'u2');
      await credentials.setPassword('u1', {
        passwordHash: 'hash-3',
        passwordHistory: [],
        mustChangePassword: false,
        passwordIssuedBy: null,
      });
      assert.equal((await credentials.findAccount('u1')).passwordIssuedBy, null);
      await assert.rejects(
        credentials.setPassword('nao-existe', { passwordHash: 'h', passwordHistory: [], mustChangePassword: false }),
        /sem login/i,
      );
    } finally {
      await cleanup?.();
    }
  });
}
