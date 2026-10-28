import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadConfig } from '../../src/server/config.js';

test('lê a configuração do ambiente e aplica a trava de banco', () => {
  const config = loadConfig({ RA_ENV: 'test', RA_HTTP_PORT: '6000', RA_DB_NAME: 'rateio_test', RA_DB_USER: 'u', RA_DB_PASSWORD: 'x' });

  assert.equal(config.environment, 'test');
  assert.equal(config.port, 6000);
  assert.equal(config.database.name, 'rateio_test');
  assert.ok(Object.isFrozen(config) && Object.isFrozen(config.database));
});

test('padrões: app na porta 5190 e MySQL em 127.0.0.1:3320', () => {
  const config = loadConfig({ RA_ENV: 'test', RA_DB_NAME: 'rateio_test' });
  assert.deepEqual([config.port, config.database.host, config.database.port], [5190, '127.0.0.1', 3320]);
});

test('ambiente inválido ou porta inválida falham cedo', () => {
  assert.throws(() => loadConfig({ RA_ENV: 'staging', RA_DB_NAME: 'rateio_dev' }), /RA_ENV ausente ou inválido/);
  assert.throws(() => loadConfig({ RA_ENV: 'development', RA_HTTP_PORT: '99999', RA_DB_NAME: 'rateio_dev' }), /RA_HTTP_PORT inválida/);
  assert.throws(() => loadConfig({ RA_ENV: 'development', RA_DB_PORT: '0', RA_DB_NAME: 'rateio_dev' }), /RA_DB_PORT inválida/);
});

test('teste apontando para o banco de Development é abortado', () => {
  assert.throws(() => loadConfig({ RA_ENV: 'test', RA_DB_NAME: 'rateio_dev' }), /ABORTADO/);
});

test('a mensagem de erro nunca contém a senha', () => {
  const fakeValue = 'valor-ficticio-que-nao-pode-vazar';
  try {
    loadConfig({ RA_ENV: 'test', RA_DB_NAME: 'rateio_dev', RA_DB_PASSWORD: fakeValue });
    assert.fail('deveria abortar');
  } catch (error) {
    assert.ok(!String(error.message).includes(fakeValue));
  }
});

test('RA_JWT_SECRET curto demais é recusado, sem mostrar o valor; ausente fica null (o servidor exige)', () => {
  const short = 'segredo-curto-que-nao-aparece';
  assert.throws(
    () => loadConfig({ RA_ENV: 'test', RA_DB_NAME: 'rateio_test', RA_JWT_SECRET: short }),
    (error) => /pelo menos 32/.test(error.message) && !error.message.includes(short),
  );
  assert.equal(loadConfig({ RA_ENV: 'test', RA_DB_NAME: 'rateio_test' }).auth.jwtSecret, null);
});

test('RA_ENV é obrigatório: sem ele a configuração não carrega (nunca cai em development)', () => {
  assert.throws(() => loadConfig({ RA_DB_NAME: 'rateio_dev' }), /RA_ENV ausente ou inválido/);
  assert.throws(() => loadConfig({ RA_ENV: '', RA_DB_NAME: 'rateio_dev' }), /RA_ENV ausente ou inválido/);
  assert.throws(() => loadConfig({ RA_ENV: 'Development', RA_DB_NAME: 'rateio_dev' }), /RA_ENV ausente ou inválido/);
});

test('homologação: exige RA_PUBLIC_ORIGIN https e o banco ra_homolog; versão só com caracteres de tag', () => {
  const base = { RA_ENV: 'homologacao', RA_DB_NAME: 'ra_homolog', RA_PUBLIC_ORIGIN: 'https://rateio-homolog.interno:8443' };
  const config = loadConfig({ ...base, RA_VERSION: 'checkpoint/e0-homologacao-approved' });
  assert.deepEqual(
    [config.environment, config.auth.publicOrigin, config.version],
    ['homologacao', 'https://rateio-homolog.interno:8443', 'checkpoint/e0-homologacao-approved'],
  );
  assert.throws(() => loadConfig({ ...base, RA_PUBLIC_ORIGIN: undefined }), /exige RA_PUBLIC_ORIGIN com https/);
  assert.throws(() => loadConfig({ ...base, RA_PUBLIC_ORIGIN: 'http://maquina:8080' }), /exige RA_PUBLIC_ORIGIN com https/);
  assert.throws(() => loadConfig({ ...base, RA_PUBLIC_ORIGIN: 'https://rateio.interno/caminho' }), /sem caminho/);
  assert.equal(loadConfig({ ...base, RA_VERSION: '<script>' }).version, null);
  for (const name of ['rateio_dev', 'ra_test_x', 'rateio']) {
    assert.throws(() => loadConfig({ ...base, RA_DB_NAME: name }), /ABORTADO/, name);
  }

  assert.throws(() => loadConfig({ RA_ENV: 'development', RA_DB_NAME: 'ra_homolog' }), /não pode usar o banco da homologação/);
  assert.throws(() => loadConfig({ RA_ENV: 'production', RA_DB_NAME: 'ra_homolog' }), /não pode usar o banco da homologação/);
});

test('RA_BIND_HOST: padrão só a própria máquina; 0.0.0.0 no pacote Docker; nome ou lixo recusados', () => {
  const base = { RA_ENV: 'test', RA_DB_NAME: 'rateio_test' };
  assert.equal(loadConfig(base).bindHost, '127.0.0.1');
  assert.equal(loadConfig({ ...base, RA_BIND_HOST: '0.0.0.0' }).bindHost, '0.0.0.0');
  for (const value of ['localhost', '0.0.0.0; rm', '::']) {
    assert.throws(() => loadConfig({ ...base, RA_BIND_HOST: value }), /RA_BIND_HOST/);
  }
});

test('revisão da E0 (B5): produção também exige RA_PUBLIC_ORIGIN com https (a proteção de origem compara com ela)', () => {
  const base = { RA_ENV: 'production', RA_DB_NAME: 'rateio' };
  assert.throws(() => loadConfig(base), /Produção exige RA_PUBLIC_ORIGIN com https/);
  assert.throws(() => loadConfig({ ...base, RA_PUBLIC_ORIGIN: 'http://rateio.interno' }), /Produção exige RA_PUBLIC_ORIGIN com https/);
  assert.equal(loadConfig({ ...base, RA_PUBLIC_ORIGIN: 'https://rateio.interno' }).auth.publicOrigin, 'https://rateio.interno');
  // Desenvolvimento e teste continuam sem exigir (comparam com o Host).
  assert.equal(loadConfig({ RA_ENV: 'development', RA_DB_NAME: 'rateio_dev' }).auth.publicOrigin, null);
});
