// E9.0.1 (DA-79): recuperar a senha de um ADMINISTRADOR ATIVO pelo comando do servidor (scripts/lib/bootstrap-users.js).
// Repositórios em memória; usuários de QA fictícios (@exemplo.test).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { parseRecoverArgs, recoverAdminPassword, renewBootstrapPassword } from '../../scripts/lib/bootstrap-users.js';
import { QA_USERS, seedFictitiousUsers } from '../../scripts/lib/fictitious-users.js';
import { createMemoryAccessStore } from '../../src/server/adapters/memory/memory-access-store.js';
import { createMemoryCredentialStore } from '../../src/server/adapters/memory/memory-credential-store.js';
import { createMemoryAuditStore } from '../../src/server/adapters/memory/memory-audit-store.js';
import { createMemoryTransaction } from '../../src/server/adapters/memory/memory-transaction.js';
import { createAuditTrail } from '../../src/server/core/audit/audit-trail.js';
import { createCurrentUserReader } from '../../src/server/core/auth/current-user.js';
import { verifyPassword } from '../../src/server/core/auth/password.js';
import { sequentialIds } from '../helpers/synthetic.js';

const ADMIN = 'qa.admin@exemplo.test';
const ADMIN2 = 'qa.admin2@exemplo.test';
const NOW = new Date('2026-11-17T15:00:00.000Z');

async function setup() {
  const access = createMemoryAccessStore();
  const credentials = createMemoryCredentialStore({ accessStore: access });
  const auditStore = createMemoryAuditStore();
  const password = `Qa-${randomBytes(12).toString('base64url')}`;
  await seedFictitiousUsers({ access, credentials, password, newId: sequentialIds('seed'), users: QA_USERS });
  const secrets = new Map();
  const released = [];
  const idOf = async (login) => (await credentials.findByLogin(login)).userId;
  return {
    access,
    credentials,
    auditStore,
    password,
    secrets,
    released,
    idOf,
    deps: {
      access,
      credentials,
      audit: createAuditTrail({ store: auditStore }),
      transaction: createMemoryTransaction([access, credentials, auditStore]),
      writeSecret: (file, content) => secrets.set(file, content),
      reserveFiles: (files) => ({ release: () => released.push(...files) }),
      newId: sequentialIds('rec'),
      now: () => NOW,
    },
  };
}

const temporaryFrom = (content) => /: (\S+)\n$/.exec(content)[1];

test('REC-001 sem --confirmar só simula: nada gravado, nenhum arquivo, nenhum aviso', async () => {
  const env = await setup();
  const before = await env.credentials.findByLogin(ADMIN);
  const result = await recoverAdminPassword({ ...env.deps, email: ADMIN, file: 'rec.txt' });
  assert.deepEqual(result, { email: ADMIN, file: 'rec.txt', simulated: true, expiresAt: null, notified: 2 });
  assert.deepEqual(await env.credentials.findByLogin(ADMIN), before);
  assert.equal(env.secrets.size, 0);
  assert.equal((await env.auditStore.list({ entityType: 'user' })).filter((e) => e.context?.origin === 'server-recovery').length, 0);
  assert.deepEqual(await env.credentials.pendingRecoveryNotices(await env.idOf(ADMIN2)), []);
});

test('REC-002 com --confirmar: provisória de 24 h no arquivo, troca obrigatória, sessões caem, histórico, trilha e avisos', async () => {
  const env = await setup();
  const id = await env.idOf(ADMIN);
  const before = await env.credentials.findByLogin(ADMIN);
  const sessionBefore = (await env.credentials.getSessionState(id)).sessionVersion;

  const result = await recoverAdminPassword({ ...env.deps, email: ` ${ADMIN.toUpperCase()} `, file: 'rec.txt', confirm: true });
  assert.equal(result.simulated, false);
  assert.equal(result.expiresAt, '2026-11-18T15:00:00.000Z');
  assert.equal(result.notified, 2);

  const after = await env.credentials.findByLogin(ADMIN);
  const temporary = temporaryFrom(env.secrets.get('rec.txt'));
  assert.match(env.secrets.get('rec.txt'), new RegExp(`^Usuário: ${ADMIN.replaceAll('.', '\\.')}\\n`));
  assert.equal(await verifyPassword(temporary, after.passwordHash), true);
  assert.equal(await verifyPassword(env.password, after.passwordHash), false, 'a senha esquecida deixa de valer');
  assert.equal(after.mustChangePassword, true);
  assert.equal(after.temporaryPasswordExpiresAt, '2026-11-18T15:00:00.000Z');
  assert.equal(after.passwordHistory[0], before.passwordHash, 'o hash anterior vai para o histórico');
  assert.equal((await env.credentials.getSessionState(id)).sessionVersion, sessionBefore + 1);

  // ninguém viu a senha: nada no histórico de quem gerou (sem as travas de decisão da E9, 1.1)
  assert.deepEqual(await env.credentials.issuancesFor(id), []);

  const trail = (await env.auditStore.list({ entityType: 'user', entityId: id })).filter((e) => e.context?.origin === 'server-recovery');
  assert.equal(trail.length, 1);
  assert.equal(trail[0].context.exception, 'DA-79');
  assert.equal(trail[0].context.actorLogin, 'comando de recuperação no servidor');
  assert.deepEqual(trail[0].before, { passwordState: 'final' });
  assert.equal(JSON.stringify(trail[0]).includes(temporary), false, 'a senha nunca vai para a trilha');

  // aviso a cada administrador ativo (inclusive o recuperado); os outros perfis não recebem
  for (const login of [ADMIN, ADMIN2]) {
    const notices = await env.credentials.pendingRecoveryNotices(await env.idOf(login));
    assert.deepEqual(
      notices.map(({ recoveredLogin, recoveredAt }) => ({ recoveredLogin, recoveredAt })),
      [{ recoveredLogin: ADMIN, recoveredAt: NOW.toISOString() }],
      login,
    );
  }

  assert.deepEqual(await env.credentials.pendingRecoveryNotices(await env.idOf('qa.operador@exemplo.test')), []);
});

test('REC-003 só administrador ativo: outro perfil, inativo ou inexistente têm a mesma recusa e nada é gravado', async () => {
  const env = await setup();
  const inactive = await env.idOf(ADMIN2);
  const user = await env.access.getUser(inactive);
  await env.access.saveUser({ ...user, active: false });
  for (const email of ['qa.operador@exemplo.test', ADMIN2, 'ninguem@exemplo.test']) {
    for (const confirm of [false, true]) {
      await assert.rejects(
        recoverAdminPassword({ ...env.deps, email, file: 'rec.txt', confirm }),
        /^Error: Este e-mail não é de um administrador ativo: nada foi recuperado\.$/,
        email,
      );
    }
  }

  assert.equal(env.secrets.size, 0);
  assert.deepEqual(env.released, []);
  await assert.rejects(recoverAdminPassword({ ...env.deps, email: 'sem-arroba', file: 'rec.txt' }), /Informe --recuperar/);
});

test('REC-004 arquivo existente é recusado (simulação e de verdade); falha no banco desfaz a reserva do arquivo', async () => {
  const env = await setup();
  for (const confirm of [false, true]) {
    await assert.rejects(
      recoverAdminPassword({ ...env.deps, email: ADMIN, file: 'ja-existe.txt', confirm, fileAvailable: () => false }),
      /O arquivo ja-existe\.txt já existe/,
    );
  }

  const failing = {
    ...env.deps,
    credentials: {
      ...env.credentials,
      recordRecoveryNotice: async () => {
        throw new Error('banco fora');
      },
    },
  };
  await assert.rejects(recoverAdminPassword({ ...failing, email: ADMIN, file: 'rec.txt', confirm: true }), /banco fora/);
  assert.deepEqual(env.released, ['rec.txt']);
  assert.equal(env.secrets.size, 0);
  assert.equal(await verifyPassword(env.password, (await env.credentials.findByLogin(ADMIN)).passwordHash), true, 'nada mudou');
});

test('REC-005 argumentos: --recuperar <e-mail> --arquivo <arquivo> [--confirmar]', () => {
  assert.equal(parseRecoverArgs(['--renovar', ADMIN, '--arquivo', 'a.txt']), null);
  assert.deepEqual(parseRecoverArgs(['--recuperar', ADMIN, '--arquivo', 'a.txt']), { email: ADMIN, file: 'a.txt', confirm: false });
  assert.deepEqual(parseRecoverArgs(['--recuperar', ADMIN, '--arquivo', 'a.txt', '--confirmar']), {
    email: ADMIN,
    file: 'a.txt',
    confirm: true,
  });
  for (const argv of [
    ['--recuperar'],
    ['--recuperar', ADMIN],
    ['--recuperar', ADMIN, '--arquivo'],
    ['--recuperar', '--arquivo', 'a.txt'],
    ['--recuperar', ADMIN, '--arquivo', 'a.txt', '--confirma'],
    ['--recuperar', ADMIN, '--arquivo', 'a.txt', '--confirmar', 'x'],
  ]) {
    assert.throws(() => parseRecoverArgs(argv), /Uso da recuperação/, argv.join(' '));
  }
});

test('REC-006 --renovar para quem já tem senha definitiva indica os caminhos que existem (sem "Esqueci a senha")', async () => {
  const env = await setup();
  const id = await env.idOf(ADMIN);
  // o --renovar só aceita as pessoas criadas pelo comando inicial: marca a criação na trilha
  await env.deps.audit.record({
    actorUserId: 'sistema-inicializacao',
    operation: 'create',
    entityType: 'user',
    entityId: id,
    after: { login: ADMIN, bootstrap: true },
    correlationId: 'boot-1',
    context: { actorLogin: 'comando de inicialização no servidor', origin: 'bootstrap' },
  });
  await assert.rejects(renewBootstrapPassword({ ...env.deps, email: ADMIN, file: 'r.txt' }), (error) => {
    assert.match(error.message, /use --recuperar/);
    assert.match(error.message, /tela Usuários/);
    assert.doesNotMatch(error.message, /Esqueci a senha/);
    return true;
  });
});

test('REC-007 /api/usuarios/me traz o aviso até a pessoa confirmar; cada um confirma só o seu, uma vez', async () => {
  const env = await setup();
  await recoverAdminPassword({ ...env.deps, email: ADMIN, file: 'rec.txt', confirm: true });
  const describe = createCurrentUserReader({
    accessStore: env.access,
    credentials: env.credentials,
    authorizer: { permissionsOf: async () => [] },
  });
  const admin2 = await env.idOf(ADMIN2);
  const admin = await env.idOf(ADMIN);
  const [notice] = (await describe(admin2)).avisos;
  assert.deepEqual(notice, { id: notice.id, tipo: 'senha-recuperada', login: ADMIN, em: NOW.toISOString() });
  const [ownNotice] = (await describe(admin)).avisos;

  assert.equal(await env.credentials.markRecoveryNoticeSeen(ownNotice.id, admin2, NOW.toISOString()), false, 'aviso de outra pessoa');
  assert.equal(await env.credentials.markRecoveryNoticeSeen(notice.id, admin2, NOW.toISOString()), true);
  assert.equal(await env.credentials.markRecoveryNoticeSeen(notice.id, admin2, NOW.toISOString()), false, 'só uma vez');
  assert.deepEqual((await describe(admin2)).avisos, []);
  assert.equal((await describe(admin)).avisos.length, 1, 'o aviso do outro administrador continua');
  assert.deepEqual((await describe(await env.idOf('qa.diretoria@exemplo.test'))).avisos, []);
});

test('REC-008 (revisão, M1) o banco gravou mas o arquivo falhou: a mensagem diz que a senha anterior já não vale', async () => {
  const env = await setup();
  const failing = {
    ...env.deps,
    writeSecret: () => {
      throw Object.assign(new Error('sem espaço'), { code: 'ENOSPC' });
    },
  };
  await assert.rejects(recoverAdminPassword({ ...failing, email: ADMIN, file: 'rec.txt', confirm: true }), (error) => {
    assert.match(error.message, /O BANCO JÁ FOI ALTERADO/);
    assert.match(error.message, /ENOSPC/);
    assert.match(error.message, /OUTRO nome de arquivo/);
    return true;
  });
  assert.equal((await env.credentials.findByLogin(ADMIN)).mustChangePassword, true, 'o banco foi alterado');
});
