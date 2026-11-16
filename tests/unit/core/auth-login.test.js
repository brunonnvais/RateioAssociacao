// Login próprio (F-01): senha com scrypt, falha genérica, limite de tentativas. Senhas geradas no teste (nada no Git).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { assertPasswordPolicy, hashPassword, verifyPassword } from '../../../src/server/core/auth/password.js';
import { createDisabledLimiter, createProgressiveDelay } from '../../../src/server/core/auth/progressive-delay.js';
import {
  AuthenticationError,
  TooManyAttemptsError,
  createAuthenticationService,
} from '../../../src/server/core/auth/authentication-service.js';
import { createMemoryAccessStore } from '../../../src/server/adapters/memory/memory-access-store.js';
import { createMemoryCredentialStore } from '../../../src/server/adapters/memory/memory-credential-store.js';

const newPassword = () => `Senha-${randomBytes(9).toString('base64url')}`;

async function setup({
  accountLimiter = createProgressiveDelay({ freeAttempts: 5 }),
  originLimiter = createProgressiveDelay({ freeAttempts: 30 }),
} = {}) {
  const accessStore = createMemoryAccessStore();
  await accessStore.insertProfile({ id: 'p1', systemKey: null, code: 'OPERADOR', name: 'Operador', active: true, version: 1 });
  await accessStore.saveUser({ id: 'u1', active: true, profileIds: ['p1'] });
  await accessStore.saveUser({ id: 'u2', active: false, profileIds: ['p1'] });
  const credentials = createMemoryCredentialStore({ accessStore });
  const password = newPassword();
  await credentials.setCredentials('u1', 'operador.ficticio', await hashPassword(password));
  await credentials.setCredentials('u2', 'inativo.ficticio', await hashPassword(password));
  return { accessStore, credentials, password, service: createAuthenticationService({ credentials, accountLimiter, originLimiter }) };
}

test('AUTH-TC-001 senha: hash com sal (dois hashes diferentes), confere só a senha certa; política mínima', async () => {
  const password = newPassword();
  const [a, b] = await Promise.all([hashPassword(password), hashPassword(password)]);
  assert.notEqual(a, b);
  assert.ok(a.startsWith('scrypt$32768$8$1$'));
  assert.ok(!a.includes(password));
  assert.equal(await verifyPassword(password, a), true);
  assert.equal(await verifyPassword(`${password}x`, a), false);
  assert.equal(await verifyPassword(password, 'formato-invalido'), false);
  assert.equal(await verifyPassword(undefined, a), false);
  assert.throws(() => assertPasswordPolicy('curta'), { code: 'weak-password' });
  assert.throws(() => assertPasswordPolicy('x'.repeat(201)), { code: 'weak-password' });
});

test('AUTH-TC-002 login certo devolve só a identidade; login é normalizado (espaços e maiúsculas)', async () => {
  const { service, password } = await setup();
  assert.deepEqual(await service.login({ login: '  OPERADOR.Ficticio ', password, clientKey: 'ip1' }), { userId: 'u1', sessionVersion: 0 });
});

test('AUTH-TC-003 falha genérica: senha errada, usuário inexistente e usuário inativo dão o MESMO erro', async () => {
  const { service, password } = await setup();
  for (const attempt of [
    { login: 'operador.ficticio', password: newPassword() },
    { login: 'nao.existe', password },
    { login: 'inativo.ficticio', password },
    { login: '', password },
    { login: 'x'.repeat(101), password },
    { login: 'operador.ficticio', password: 42 },
  ]) {
    await assert.rejects(service.login({ ...attempt, clientKey: `ip-${Math.random()}` }), (error) => {
      assert.ok(error instanceof AuthenticationError);
      assert.equal(error.message, 'Usuário ou senha inválidos.');
      assert.ok(!error.message.includes(String(attempt.password)));
      return true;
    });
  }
});

test('AUTH-TC-004 limite (E9: espera progressiva): depois de 5 falhas, a origem+login espera, inclusive com a senha certa; passada a espera entra e o sucesso zera', async () => {
  let now = new Date('2026-10-08T12:00:00Z');
  const accountLimiter = createProgressiveDelay({ freeAttempts: 5, windowMs: 15 * 60_000, clock: () => now });
  const { service, password } = await setup({ accountLimiter });
  for (let i = 0; i < 5; i += 1) {
    await assert.rejects(service.login({ login: 'operador.ficticio', password: newPassword(), clientKey: 'ip1' }), AuthenticationError);
  }

  await assert.rejects(service.login({ login: 'operador.ficticio', password, clientKey: 'ip1' }), (error) => {
    assert.ok(error instanceof TooManyAttemptsError);
    assert.equal(error.retryAfterSeconds, 1, 'espera de 1 s, não de 15 min');
    assert.equal(error.message, 'Muitas tentativas seguidas. Aguarde 1 segundo e tente novamente.');
    return true;
  });
  // Outra origem não é afetada.
  assert.deepEqual(await service.login({ login: 'operador.ficticio', password, clientKey: 'ip2' }), { userId: 'u1', sessionVersion: 0 });
  // Passada a espera (1 s), a senha certa entra; o sucesso zera as falhas.
  now = new Date(now.getTime() + 1000);
  assert.deepEqual(await service.login({ login: 'operador.ficticio', password, clientKey: 'ip1' }), { userId: 'u1', sessionVersion: 0 });
  await assert.rejects(service.login({ login: 'operador.ficticio', password: newPassword(), clientKey: 'ip1' }), AuthenticationError);
});

test('E9-LOGIN-001 espera progressiva: 1 s, 2 s, 4 s… dobrando até o teto de 1 min; nunca o bloqueio de 15 min', async () => {
  let now = new Date('2026-11-13T12:00:00Z');
  const accountLimiter = createProgressiveDelay({ freeAttempts: 5, clock: () => now });
  const { service } = await setup({ accountLimiter });
  const wrong = () => service.login({ login: 'operador.ficticio', password: newPassword(), clientKey: 'ip1' });
  for (let i = 0; i < 5; i += 1) await assert.rejects(wrong(), AuthenticationError);

  const waits = [];
  for (let i = 0; i < 9; i += 1) {
    // pedida antes da hora: recusada na hora (429), com a espera que falta
    await assert.rejects(wrong(), (error) => error instanceof TooManyAttemptsError && waits.push(error.retryAfterSeconds) > 0);
    now = new Date(now.getTime() + waits.at(-1) * 1000);
    await assert.rejects(wrong(), AuthenticationError); // esperou: a tentativa é avaliada
  }

  assert.deepEqual(waits, [1, 2, 4, 8, 16, 32, 60, 60, 60]);
  // A espera conta da última tentativa: chegar 1 s antes ainda é recusado, com 1 s de espera.
  now = new Date(now.getTime() + 59_000);
  await assert.rejects(wrong(), (error) => error instanceof TooManyAttemptsError && error.retryAfterSeconds === 1);
  // 15 min sem tentativas: volta ao começo (5 livres).
  now = new Date(now.getTime() + 15 * 60_000);
  for (let i = 0; i < 5; i += 1) await assert.rejects(wrong(), AuthenticationError);
  await assert.rejects(wrong(), TooManyAttemptsError);
});

test('E9-LOGIN-002 todos com o mesmo IP (Docker Desktop): 30 falhas de terceiros fazem esperar segundos, não trancam todos por 15 min', async () => {
  let now = new Date('2026-11-13T12:00:00Z');
  const clock = () => now;
  const { service, password } = await setup({
    accountLimiter: createProgressiveDelay({ freeAttempts: 5, clock }),
    originLimiter: createProgressiveDelay({ freeAttempts: 30, clock }),
  });
  const shared = '192.168.65.1';
  for (let n = 0; n < 30; n += 1) {
    await assert.rejects(service.login({ login: `outro${n}.ficticio`, password: newPassword(), clientKey: shared }), AuthenticationError);
  }

  await assert.rejects(service.login({ login: 'operador.ficticio', password, clientKey: shared }), (error) => {
    assert.ok(error instanceof TooManyAttemptsError);
    assert.equal(error.retryAfterSeconds, 1);
    return true;
  });
  now = new Date(now.getTime() + 1000);
  assert.deepEqual(await service.login({ login: 'operador.ficticio', password, clientKey: shared }), { userId: 'u1', sessionVersion: 0 });
});

test('E9-LOGIN-003 limite por IP desligado (PULSO_LOGIN_LIMITE_POR_IP=0): o IP não conta; o limite por usuário vale de qualquer IP', async () => {
  let now = new Date('2026-11-13T12:00:00Z');
  const accountLimiter = createProgressiveDelay({ freeAttempts: 5, clock: () => now });
  const { service, password } = await setup({ accountLimiter, originLimiter: createDisabledLimiter() });
  // 40 falhas (mais que o padrão de 30) em logins diferentes pelo mesmo IP: ninguém espera por causa do IP.
  for (let n = 0; n < 40; n += 1) {
    await assert.rejects(
      service.login({ login: `outro${n}.ficticio`, password: newPassword(), clientKey: 'ip-unico' }),
      AuthenticationError,
    );
  }

  assert.deepEqual(await service.login({ login: 'operador.ficticio', password, clientKey: 'ip-unico' }), {
    userId: 'u1',
    sessionVersion: 0,
  });
  // Sem IP confiável, a chave da conta é só o login: trocar de IP não escapa da espera.
  for (let n = 0; n < 5; n += 1) {
    await assert.rejects(service.login({ login: 'operador.ficticio', password: newPassword(), clientKey: `ip-${n}` }), AuthenticationError);
  }

  await assert.rejects(service.login({ login: 'operador.ficticio', password, clientKey: 'ip-outro' }), TooManyAttemptsError);
  now = new Date(now.getTime() + 1000);
  assert.deepEqual(await service.login({ login: 'operador.ficticio', password, clientKey: 'ip-outro' }), {
    userId: 'u1',
    sessionVersion: 0,
  });
});

test('AUTH-TC-005 credenciais: login único entre usuários; redefinir troca o login do próprio usuário', async () => {
  const { credentials } = await setup();
  await assert.rejects(credentials.setCredentials('u2', 'operador.ficticio', 'h'), { code: 'duplicate-login' });
  await credentials.setCredentials('u1', 'dp.novo', 'h2');
  assert.equal(await credentials.findByLogin('operador.ficticio'), null);
  assert.equal((await credentials.findByLogin('dp.novo')).userId, 'u1');
  assert.equal(await credentials.findLoginByUserId('u1'), 'dp.novo');
  await assert.rejects(credentials.setCredentials('nao-existe', 'x', 'h'), /inexistente/);
});

test('AUTH-TC-006 tentativas simultâneas não escapam do limite (contadas antes da verificação)', async () => {
  const { service, password } = await setup();
  const attempts = Array.from({ length: 30 }, (_, index) =>
    service.login({ login: 'operador.ficticio', password: index === 29 ? password : newPassword(), clientKey: 'ip-paralelo' }),
  );
  const results = await Promise.allSettled(attempts);
  const evaluated = results.filter((r) => r.status === 'fulfilled' || r.reason instanceof AuthenticationError).length;
  assert.equal(evaluated, 5, 'só 5 tentativas chegam a ser avaliadas');
  assert.equal(results.filter((r) => r.status === 'rejected' && r.reason instanceof TooManyAttemptsError).length, 25);
});

test('AUTH-TC-007 limite por origem cobre muitos logins diferentes; outra origem não bloqueia a conta de ninguém', async () => {
  const { service, password } = await setup({ originLimiter: createProgressiveDelay({ freeAttempts: 10 }) });
  for (let i = 0; i < 10; i += 1) {
    await assert.rejects(
      service.login({ login: `usuario${i}.ficticio`, password: newPassword(), clientKey: 'ip-atacante' }),
      AuthenticationError,
    );
  }

  await assert.rejects(service.login({ login: 'operador.ficticio', password, clientKey: 'ip-atacante' }), TooManyAttemptsError);
  // Um atacante esgotando tentativas contra operador.ficticio a partir da SUA origem não bloqueia o dono da conta em outra origem.
  for (let i = 0; i < 5; i += 1) {
    await assert.rejects(
      service.login({ login: 'operador.ficticio', password: newPassword(), clientKey: 'ip-outro-atacante' }),
      AuthenticationError,
    );
  }

  assert.deepEqual(await service.login({ login: 'operador.ficticio', password, clientKey: 'ip-dono' }), {
    userId: 'u1',
    sessionVersion: 0,
  });
});

test('AUTH-TC-008 memória limitada: login longo não vira chave; acima do teto, as chaves mais antigas saem', async () => {
  const accountLimiter = createProgressiveDelay({ freeAttempts: 5, maxKeys: 50 });
  const { service } = await setup({ accountLimiter, originLimiter: createProgressiveDelay({ freeAttempts: 10_000 }) });
  for (let i = 0; i < 200; i += 1) {
    // Todos os logins longos caem na MESMA chave da origem: depois de 5, ficam bloqueados (429).
    await assert.rejects(
      service.login({ login: `${'x'.repeat(5000)}${i}`, password: 'a', clientKey: 'ip-longo' }),
      (error) => error instanceof AuthenticationError || error instanceof TooManyAttemptsError,
    );
  }

  assert.equal(accountLimiter.size, 1, 'logins longos demais não geram chaves diferentes');
  for (let i = 0; i < 200; i += 1) {
    accountLimiter.tryAcquire(`chave-${i}`);
  }

  assert.ok(accountLimiter.size <= 50);
});

test('AUTH-TC-009 A11-Q1 (Bruno, 22/10): por origem contam só as tentativas que falharam — muitas pessoas atrás do mesmo endereço (Docker Desktop) entrando certo não bloqueiam ninguém', async () => {
  const { service, password } = await setup();
  const shared = '172.17.0.1'; // todo acesso chega com o endereço do Docker Desktop
  for (let n = 0; n < 60; n += 1) {
    await service.login({ login: 'operador.ficticio', password, clientKey: shared }); // 60 logins certos: não consomem o limite
  }

  for (let n = 0; n < 30; n += 1) {
    await assert.rejects(service.login({ login: `outro${n}.ficticio`, password: newPassword(), clientKey: shared }), AuthenticationError);
  }

  // 30 falhas no endereço: aí sim o endereço espera (o limite por conta, 5 falhas, continua à parte — AUTH-TC-004)
  await assert.rejects(service.login({ login: 'operador.ficticio', password, clientKey: shared }), TooManyAttemptsError);
});
