import { test } from 'node:test';
import assert from 'node:assert/strict';
import { assertDatabaseMatchesEnvironment, isTestDatabaseName } from '../../src/server/db-guard.js';

test('nomes de banco de teste explícitos são reconhecidos', () => {
  for (const name of ['rateio_test', 'ra_test_abc123', 'ra_it_x', 'ra_e2e_y', 'ra_test_e2e']) {
    assert.equal(isTestDatabaseName(name), true, name);
  }

  for (const name of ['rateio_dev', 'rateio', 'ra_homolog', 'testes', 'test', 'ra_test_', 'RA_TEST_X', '', undefined]) {
    assert.equal(isTestDatabaseName(name), false, String(name));
  }
});

test('ambiente de teste aborta se o banco não for de teste (nunca toca Development)', () => {
  assert.throws(() => assertDatabaseMatchesEnvironment('test', 'rateio_dev'), /ABORTADO/);
  assert.throws(() => assertDatabaseMatchesEnvironment('test', 'rateio'), /ABORTADO/);
  assert.throws(() => assertDatabaseMatchesEnvironment('test', 'ra_homolog'), /ABORTADO/);
  assert.doesNotThrow(() => assertDatabaseMatchesEnvironment('test', 'rateio_test'));
  assert.doesNotThrow(() => assertDatabaseMatchesEnvironment('test', 'ra_test_e2e'));
});

test('Development e Produção não usam banco de teste; Produção não usa banco de desenvolvimento', () => {
  assert.throws(() => assertDatabaseMatchesEnvironment('development', 'rateio_test'), /ABORTADO/);
  assert.throws(() => assertDatabaseMatchesEnvironment('production', 'ra_test_x'), /ABORTADO/);
  assert.throws(() => assertDatabaseMatchesEnvironment('production', 'rateio_dev'), /ABORTADO/);
  assert.doesNotThrow(() => assertDatabaseMatchesEnvironment('development', 'rateio_dev'));
  assert.doesNotThrow(() => assertDatabaseMatchesEnvironment('production', 'rateio'));
});

test('homologação usa só ra_homolog; nenhum outro ambiente usa o banco da homologação', () => {
  assert.doesNotThrow(() => assertDatabaseMatchesEnvironment('homologacao', 'ra_homolog'));
  for (const name of ['rateio_dev', 'rateio', 'ra_test_x']) {
    assert.throws(() => assertDatabaseMatchesEnvironment('homologacao', name), /ABORTADO/, name);
  }

  for (const environment of ['development', 'production']) {
    assert.throws(() => assertDatabaseMatchesEnvironment(environment, 'ra_homolog'), /banco da homologação/, environment);
  }
});

test('banco não informado aborta', () => {
  assert.throws(() => assertDatabaseMatchesEnvironment('development', ''), /banco não informado/);
});
