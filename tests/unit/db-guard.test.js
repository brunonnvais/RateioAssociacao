import { test } from 'node:test';
import assert from 'node:assert/strict';
import { assertDatabaseMatchesEnvironment, isTestDatabaseName } from '../../src/server/db-guard.js';

test('nomes de banco de teste explícitos são reconhecidos', () => {
  for (const name of ['pulso_test', 'pulso_test_abc123', 'pulso_it_x', 'pulso_e2e_y', 'pulso_test_e2e']) {
    assert.equal(isTestDatabaseName(name), true, name);
  }

  for (const name of ['pulso_dev', 'rateio', 'pulso_homolog', 'testes', 'test', 'pulso_test_', 'PULSO_TEST_X', '', undefined]) {
    assert.equal(isTestDatabaseName(name), false, String(name));
  }
});

test('ambiente de teste aborta se o banco não for de teste (nunca toca Development)', () => {
  assert.throws(() => assertDatabaseMatchesEnvironment('test', 'pulso_dev'), /ABORTADO/);
  assert.throws(() => assertDatabaseMatchesEnvironment('test', 'rateio'), /ABORTADO/);
  assert.throws(() => assertDatabaseMatchesEnvironment('test', 'pulso_homolog'), /ABORTADO/);
  assert.doesNotThrow(() => assertDatabaseMatchesEnvironment('test', 'pulso_test'));
  assert.doesNotThrow(() => assertDatabaseMatchesEnvironment('test', 'pulso_test_e2e'));
});

test('Development e Produção não usam banco de teste; Produção não usa banco de desenvolvimento', () => {
  assert.throws(() => assertDatabaseMatchesEnvironment('development', 'pulso_test'), /ABORTADO/);
  assert.throws(() => assertDatabaseMatchesEnvironment('production', 'pulso_test_x'), /ABORTADO/);
  assert.throws(() => assertDatabaseMatchesEnvironment('production', 'pulso_dev'), /ABORTADO/);
  assert.doesNotThrow(() => assertDatabaseMatchesEnvironment('development', 'pulso_dev'));
  assert.doesNotThrow(() => assertDatabaseMatchesEnvironment('production', 'rateio'));
});

test('homologação usa só pulso_homolog; nenhum outro ambiente usa o banco da homologação', () => {
  assert.doesNotThrow(() => assertDatabaseMatchesEnvironment('homologacao', 'pulso_homolog'));
  for (const name of ['pulso_dev', 'rateio', 'pulso_test_x']) {
    assert.throws(() => assertDatabaseMatchesEnvironment('homologacao', name), /ABORTADO/, name);
  }

  for (const environment of ['development', 'production']) {
    assert.throws(() => assertDatabaseMatchesEnvironment(environment, 'pulso_homolog'), /banco da homologação/, environment);
  }
});

test('banco não informado aborta', () => {
  assert.throws(() => assertDatabaseMatchesEnvironment('development', ''), /banco não informado/);
});
