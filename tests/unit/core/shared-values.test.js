import { test } from 'node:test';
import assert from 'node:assert/strict';
import { comparableText, isValidCpf, parseDate, requireDate, requireText } from '../../../src/server/core/shared/values.js';
import { ValidationError } from '../../../src/server/core/shared/errors.js';
import { syntheticCpf } from '../../helpers/synthetic.js';

test('datas: aaaa-mm-dd e dd/mm/aaaa válidas; datas inexistentes recusadas', () => {
  assert.equal(parseDate('2026-02-28'), '2026-02-28');
  assert.equal(parseDate('05/03/2024'), '2024-03-05');
  assert.equal(parseDate('29/02/2024'), '2024-02-29');
  for (const invalid of ['29/02/2026', '2026-02-30', '31/04/2026', '2026-13-01', '1/2/2026', '2026/01/01', '', null, 'amanhã']) {
    assert.equal(parseDate(invalid), null, String(invalid));
  }
});

test('erro de data e de texto informa o campo, nunca o valor', () => {
  try {
    requireDate('31/02/2026', 'admissão');
    assert.fail('deveria recusar');
  } catch (error) {
    assert.ok(error instanceof ValidationError);
    assert.equal(error.code, 'invalid-date');
    assert.equal(error.details.field, 'admissão');
    assert.ok(!error.message.includes('31/02'));
  }

  assert.throws(() => requireText('   ', 'função'), { code: 'required' });
  assert.throws(() => requireText('x'.repeat(201), 'função'), { code: 'too-long' });
  assert.equal(requireText('  Operador   de  empilhadeira ', 'função'), 'Operador de empilhadeira');
});

test('CPF: dígitos verificadores; sequências repetidas e tamanhos errados recusados', () => {
  const valid = syntheticCpf(123456789);
  assert.equal(isValidCpf(valid), true);
  assert.equal(isValidCpf(`${valid.slice(0, 3)}.${valid.slice(3, 6)}.${valid.slice(6, 9)}-${valid.slice(9)}`), true);
  const wrongDigit = valid.slice(0, 10) + String((Number(valid[10]) + 1) % 10);
  assert.equal(isValidCpf(wrongDigit), false);
  for (const invalid of ['11111111111', '00000000000', '123', '', null]) {
    assert.equal(isValidCpf(invalid), false, String(invalid));
  }
});

test('texto comparável ignora maiúsculas, acentos e espaços', () => {
  assert.equal(comparableText('  Operador de Empilhadeira  Sênior'), comparableText('OPERADOR DE EMPILHADEIRA SENIOR'));
});

test('CPF: texto além dos dígitos e da máscara é recusado mesmo com dígitos verificadores corretos', () => {
  const valid = syntheticCpf(123456789);
  for (const junk of [
    `CPF: ${valid}`,
    `${valid} xyz`,
    `${valid.slice(0, 3)} ${valid.slice(3)}`,
    `${valid.slice(0, 3)}.${valid.slice(3, 6)}${valid.slice(6, 9)}-${valid.slice(9)}`,
  ]) {
    assert.equal(isValidCpf(junk), false, junk);
  }

  assert.equal(isValidCpf(`  ${valid}  `), true);
});
