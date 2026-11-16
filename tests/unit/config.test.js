import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadConfig } from '../../src/server/config.js';

test('lê a configuração do ambiente e aplica a trava de banco', () => {
  const config = loadConfig({
    PULSO_ENV: 'test',
    PULSO_HTTP_PORT: '6000',
    PULSO_DB_NAME: 'pulso_test',
    PULSO_DB_USER: 'u',
    PULSO_DB_PASSWORD: 'x',
  });

  assert.equal(config.environment, 'test');
  assert.equal(config.port, 6000);
  assert.equal(config.database.name, 'pulso_test');
  assert.ok(Object.isFrozen(config) && Object.isFrozen(config.database));
});

test('padrões: app na porta 5190 e MySQL em 127.0.0.1:3320', () => {
  const config = loadConfig({ PULSO_ENV: 'test', PULSO_DB_NAME: 'pulso_test' });
  assert.deepEqual([config.port, config.database.host, config.database.port], [5190, '127.0.0.1', 3320]);
});

test('ambiente inválido ou porta inválida falham cedo', () => {
  assert.throws(() => loadConfig({ PULSO_ENV: 'staging', PULSO_DB_NAME: 'pulso_dev' }), /PULSO_ENV ausente ou inválido/);
  assert.throws(
    () => loadConfig({ PULSO_ENV: 'development', PULSO_HTTP_PORT: '99999', PULSO_DB_NAME: 'pulso_dev' }),
    /PULSO_HTTP_PORT inválida/,
  );
  assert.throws(() => loadConfig({ PULSO_ENV: 'development', PULSO_DB_PORT: '0', PULSO_DB_NAME: 'pulso_dev' }), /PULSO_DB_PORT inválida/);
});

test('teste apontando para o banco de Development é abortado', () => {
  assert.throws(() => loadConfig({ PULSO_ENV: 'test', PULSO_DB_NAME: 'pulso_dev' }), /ABORTADO/);
});

test('a mensagem de erro nunca contém a senha', () => {
  const fakeValue = 'valor-ficticio-que-nao-pode-vazar';
  try {
    loadConfig({ PULSO_ENV: 'test', PULSO_DB_NAME: 'pulso_dev', PULSO_DB_PASSWORD: fakeValue });
    assert.fail('deveria abortar');
  } catch (error) {
    assert.ok(!String(error.message).includes(fakeValue));
  }
});

test('PULSO_JWT_SECRET curto demais é recusado, sem mostrar o valor; ausente fica null (o servidor exige)', () => {
  const short = 'segredo-curto-que-nao-aparece';
  assert.throws(
    () => loadConfig({ PULSO_ENV: 'test', PULSO_DB_NAME: 'pulso_test', PULSO_JWT_SECRET: short }),
    (error) => /pelo menos 32/.test(error.message) && !error.message.includes(short),
  );
  assert.equal(loadConfig({ PULSO_ENV: 'test', PULSO_DB_NAME: 'pulso_test' }).auth.jwtSecret, null);
});

test('PULSO_ENV é obrigatório: sem ele a configuração não carrega (nunca cai em development)', () => {
  assert.throws(() => loadConfig({ PULSO_DB_NAME: 'pulso_dev' }), /PULSO_ENV ausente ou inválido/);
  assert.throws(() => loadConfig({ PULSO_ENV: '', PULSO_DB_NAME: 'pulso_dev' }), /PULSO_ENV ausente ou inválido/);
  assert.throws(() => loadConfig({ PULSO_ENV: 'Development', PULSO_DB_NAME: 'pulso_dev' }), /PULSO_ENV ausente ou inválido/);
});

test('homologação: exige PULSO_PUBLIC_ORIGIN https e o banco pulso_homolog; versão só com caracteres de tag', () => {
  const base = { PULSO_ENV: 'homologacao', PULSO_DB_NAME: 'pulso_homolog', PULSO_PUBLIC_ORIGIN: 'https://pulso-homolog.interno:8443' };
  const config = loadConfig({ ...base, PULSO_VERSION: 'checkpoint/e0-homologacao-approved' });
  assert.deepEqual(
    [config.environment, config.auth.publicOrigin, config.version],
    ['homologacao', 'https://pulso-homolog.interno:8443', 'checkpoint/e0-homologacao-approved'],
  );
  assert.throws(() => loadConfig({ ...base, PULSO_PUBLIC_ORIGIN: undefined }), /exige PULSO_PUBLIC_ORIGIN com https/);
  assert.throws(() => loadConfig({ ...base, PULSO_PUBLIC_ORIGIN: 'http://maquina:8080' }), /exige PULSO_PUBLIC_ORIGIN com https/);
  assert.throws(() => loadConfig({ ...base, PULSO_PUBLIC_ORIGIN: 'https://rateio.interno/caminho' }), /sem caminho/);
  assert.equal(loadConfig({ ...base, PULSO_VERSION: '<script>' }).version, null);
  for (const name of ['pulso_dev', 'pulso_test_x', 'rateio']) {
    assert.throws(() => loadConfig({ ...base, PULSO_DB_NAME: name }), /ABORTADO/, name);
  }

  assert.throws(() => loadConfig({ PULSO_ENV: 'development', PULSO_DB_NAME: 'pulso_homolog' }), /não pode usar o banco da homologação/);
  assert.throws(() => loadConfig({ PULSO_ENV: 'production', PULSO_DB_NAME: 'pulso_homolog' }), /não pode usar o banco da homologação/);
});

test('PULSO_BIND_HOST: padrão só a própria máquina; 0.0.0.0 no pacote Docker; nome ou lixo recusados', () => {
  const base = { PULSO_ENV: 'test', PULSO_DB_NAME: 'pulso_test' };
  assert.equal(loadConfig(base).bindHost, '127.0.0.1');
  assert.equal(loadConfig({ ...base, PULSO_BIND_HOST: '0.0.0.0' }).bindHost, '0.0.0.0');
  for (const value of ['localhost', '0.0.0.0; rm', '::']) {
    assert.throws(() => loadConfig({ ...base, PULSO_BIND_HOST: value }), /PULSO_BIND_HOST/);
  }
});

test('revisão da E0 (B5): produção também exige PULSO_PUBLIC_ORIGIN com https (a proteção de origem compara com ela)', () => {
  const base = { PULSO_ENV: 'production', PULSO_DB_NAME: 'rateio' };
  assert.throws(() => loadConfig(base), /Produção exige PULSO_PUBLIC_ORIGIN com https/);
  assert.throws(
    () => loadConfig({ ...base, PULSO_PUBLIC_ORIGIN: 'http://rateio.interno' }),
    /Produção exige PULSO_PUBLIC_ORIGIN com https/,
  );
  assert.equal(loadConfig({ ...base, PULSO_PUBLIC_ORIGIN: 'https://rateio.interno' }).auth.publicOrigin, 'https://rateio.interno');
  // Desenvolvimento e teste continuam sem exigir (comparam com o Host).
  assert.equal(loadConfig({ PULSO_ENV: 'development', PULSO_DB_NAME: 'pulso_dev' }).auth.publicOrigin, null);
});

test('E9-LOGIN-CFG-001 PULSO_LOGIN_LIMITE_POR_IP: padrão 30; 0 desliga; valor inválido falha cedo', () => {
  const base = { PULSO_ENV: 'test', PULSO_DB_NAME: 'pulso_test' };
  assert.equal(loadConfig(base).auth.loginLimitPerIp, 30);
  assert.equal(loadConfig({ ...base, PULSO_LOGIN_LIMITE_POR_IP: '' }).auth.loginLimitPerIp, 30);
  assert.equal(loadConfig({ ...base, PULSO_LOGIN_LIMITE_POR_IP: '0' }).auth.loginLimitPerIp, 0);
  assert.equal(loadConfig({ ...base, PULSO_LOGIN_LIMITE_POR_IP: ' 50 ' }).auth.loginLimitPerIp, 50);
  for (const value of ['-1', '2.5', 'desligado', '10001']) {
    assert.throws(() => loadConfig({ ...base, PULSO_LOGIN_LIMITE_POR_IP: value }), /PULSO_LOGIN_LIMITE_POR_IP inválido/);
  }
});
