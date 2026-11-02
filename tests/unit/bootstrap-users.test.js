// Comando inicial (scripts/lib/bootstrap-users.js): cria EXATAMENTE as duas primeiras pessoas, ambas no ADMIN (revisão da
// E0, M1: com uma só, ninguém aprovaria o primeiro pedido — quem pede não aprova). Repositórios em memória; e-mails FICTÍCIOS.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bootstrapInitialUsers, parseBootstrapArgs } from '../../scripts/lib/bootstrap-users.js';
import { createMemoryAccessStore } from '../../src/server/adapters/memory/memory-access-store.js';
import { createMemoryCredentialStore } from '../../src/server/adapters/memory/memory-credential-store.js';
import { createMemoryAuditStore } from '../../src/server/adapters/memory/memory-audit-store.js';
import { createMemoryTransaction } from '../../src/server/adapters/memory/memory-transaction.js';
import { createAuditTrail } from '../../src/server/core/audit/audit-trail.js';
import { createAuthorizer, unionOfActiveProfiles } from '../../src/server/core/access/authorizer.js';
import { accessInvariantProblem } from '../../src/server/core/access/access-invariants.js';
import { verifyPassword } from '../../src/server/core/auth/password.js';
import { createProfileHistoryService } from '../../src/server/core/access/profile-history.js';
import { INITIAL_GRANTS, SEED_ACTOR } from '../../src/server/core/access/seed.js';
import { sequentialIds } from '../helpers/synthetic.js';

function setup() {
  const access = createMemoryAccessStore();
  const credentials = createMemoryCredentialStore({ accessStore: access });
  const auditStore = createMemoryAuditStore();
  const secrets = new Map();
  return {
    access,
    credentials,
    auditStore,
    secrets,
    deps: {
      access,
      credentials,
      audit: createAuditTrail({ store: auditStore }),
      transaction: createMemoryTransaction([access, credentials, auditStore]),
      writeSecret: (file, content) => secrets.set(file, content),
      newId: sequentialIds('boot'),
      now: () => new Date('2026-10-28T12:00:00.000Z'),
    },
  };
}

const person = (n, groups = ['ADMIN']) => ({ email: `pessoa${n}@empresa.example`, groups, file: `senha-${n}.txt` });

test('BOOT-TC-001 exatamente duas pessoas: uma ou três são recusadas sem gravar nada', async () => {
  for (const people of [[], [person(1)], [person(1), person(2), person(3)]]) {
    const env = setup();
    await assert.rejects(bootstrapInitialUsers({ ...env.deps, people }), /exatamente 2 pessoas/, String(people.length));
    assert.deepEqual([await env.access.listUsers(), await env.auditStore.list(), env.secrets.size], [[], [], 0]);
  }
});

test('BOOT-TC-002 as duas precisam estar no ADMIN; e-mails e arquivos distintos', async () => {
  const env = setup();
  await assert.rejects(
    bootstrapInitialUsers({ ...env.deps, people: [person(1), person(2, ['DIRETORIA'])] }),
    /As duas pessoas precisam estar no perfil ADMIN/,
  );
  await assert.rejects(
    bootstrapInitialUsers({ ...env.deps, people: [person(1), { ...person(2), email: 'PESSOA1@empresa.example' }] }),
    /E-mails repetidos/,
  );
  await assert.rejects(
    bootstrapInitialUsers({ ...env.deps, people: [person(1), { ...person(2), file: 'senha-1.txt' }] }),
    /próprio arquivo/,
  );
  assert.deepEqual(await env.access.listUsers(), []);
});

test('BOOT-TC-003 cria os dois ADMIN ativos com provisória (troca obrigatória, 24 h) só no arquivo; o sistema fica administrável e decidível', async () => {
  const env = setup();
  const created = await bootstrapInitialUsers({ ...env.deps, people: [person(1), person(2, ['ADMIN', 'DIRETORIA'])] });
  assert.deepEqual(
    created.map((item) => [item.email, item.groups]),
    [
      ['pessoa1@empresa.example', ['ADMIN']],
      ['pessoa2@empresa.example', ['ADMIN', 'DIRETORIA']],
    ],
  );
  const authorizer = createAuthorizer({ store: env.access, combineProfiles: unionOfActiveProfiles });
  for (const n of [1, 2]) {
    const account = await env.credentials.findByLogin(`pessoa${n}@empresa.example`);
    assert.deepEqual(
      [account.active, account.mustChangePassword, account.temporaryPasswordExpiresAt],
      [true, true, '2026-10-29T12:00:00.000Z'],
    );
    const temporary = /Senha provisória .*: (\S+)\n$/.exec(env.secrets.get(`senha-${n}.txt`))[1];
    assert.ok(await verifyPassword(temporary, account.passwordHash));
    assert.equal(await authorizer.can({ userId: account.userId }, 'approvals-access', 'approve'), true);
    assert.equal(account.passwordIssuedBy, null); // ninguém da aplicação viu a senha (A1 não bloqueia ninguém)
  }

  // As duas pessoas satisfazem a invariante do acesso (M1): um administrador e dois aprovadores.
  const [users, profiles, grants] = await Promise.all([env.access.listUsers(), env.access.listProfiles(), env.access.listGrants()]);
  assert.equal(accessInvariantProblem({ users, profiles, grants }), null);
  // Trilha sem a senha.
  const trail = await env.auditStore.list();
  assert.equal(trail.filter((entry) => entry.entityType === 'user').length, 2);
  assert.ok(!JSON.stringify(trail).includes('Senha'));
  // Já há administrador ativo: o comando não roda de novo.
  await assert.rejects(bootstrapInitialUsers({ ...env.deps, people: [person(3), person(4)] }), /Já existe administrador ativo/);
});

test('BOOT-TC-004 argumentos: trios --email/--perfis/--arquivo; --perfis ausente = ADMIN só na primeira pessoa', () => {
  assert.deepEqual(
    parseBootstrapArgs([
      '--email',
      'a@empresa.example',
      '--arquivo',
      'a.txt',
      '--email',
      'b@empresa.example',
      '--perfis',
      'ADMIN',
      '--arquivo',
      'b.txt',
    ]),
    [
      { email: 'a@empresa.example', groups: ['ADMIN'], file: 'a.txt' },
      { email: 'b@empresa.example', groups: ['ADMIN'], file: 'b.txt' },
    ],
  );
  assert.throws(() => parseBootstrapArgs(['--perfis', 'ADMIN', '--email', 'a@empresa.example']), /depois do --email/);
  assert.throws(() => parseBootstrapArgs(['--email']), /Falta o valor/);
});

test('BOOT-TC-005 QA da E0: o histórico do perfil ADMIN começa com o cadastro e as permissões da semente (autor: semente inicial)', async () => {
  const env = setup();
  await bootstrapInitialUsers({ ...env.deps, people: [person(1), person(2)] });
  const authorizer = createAuthorizer({ store: env.access, combineProfiles: unionOfActiveProfiles });
  const history = createProfileHistoryService({ audit: env.auditStore, store: env.access, authorizer, currentLoginOf: async () => null });
  const admin = (await env.access.listProfiles()).find((profile) => profile.code === 'ADMIN');
  const viewer = { userId: (await env.credentials.findByLogin('pessoa1@empresa.example')).userId };
  // Paginado (20 por página): com as permissões da E5 o ADMIN passa de 20 itens e o cadastro (o mais antigo) vai para o fim.
  const first = await history.history(viewer, admin.id);
  const { total } = first;
  const itens = [...first.itens];
  for (let page = 2; itens.length < total; page += 1) itens.push(...(await history.history(viewer, admin.id, page)).itens);
  const grantsOfAdmin = INITIAL_GRANTS.filter((grant) => grant.profile === 'ADMIN').length;
  assert.equal(total, 1 + grantsOfAdmin);
  const operations = itens.map((item) => item.operacao);
  assert.ok(operations.includes('Cadastro'));
  assert.ok(operations.includes('Permissão concedida'));
  const creation = itens.find((item) => item.operacao === 'Cadastro');
  assert.deepEqual(
    creation.mudancas.map((change) => [change.campo, change.depois]),
    [
      ['Código', 'ADMIN'],
      ['Nome', 'Administrador'],
      ['Situação', 'Ativo'],
    ],
  );
  assert.ok(itens.every((item) => JSON.stringify(item).includes(SEED_ACTOR.login)));
  // Marcadas como carga inicial do sistema (não "aplicada direto"): a tela mostra o aviso próprio.
  assert.ok(itens.every((item) => item.cargaDoSistema === true));
});
