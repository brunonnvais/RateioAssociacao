import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createLogger, redact } from '../../src/server/logger.js';

test('campos sensíveis são removidos do log (pessoal, salarial, segredo)', () => {
  const lines = [];
  const logger = createLogger({ sink: (line) => lines.push(line), now: () => new Date('2026-10-07T12:00:00Z') });

  logger.info('evento', {
    cpf: '123.456.789-09',
    salario: 2222.22,
    remuneracao: 1,
    senha: 'x',
    token: 'y',
    authorization: 'z',
    matricula: 'M1',
  });

  const entry = JSON.parse(lines[0]);
  for (const key of ['cpf', 'salario', 'remuneracao', 'senha', 'token', 'authorization']) {
    assert.equal(entry[key], '[REDACTED]', key);
  }

  assert.equal(entry.matricula, 'M1');
  assert.ok(!lines[0].includes('123.456.789-09'));
  assert.ok(!lines[0].includes('2222.22'));
});

test('CPF em texto livre é mascarado, inclusive em mensagens de erro', () => {
  assert.equal(redact('colaborador 123.456.789-09 importado'), 'colaborador [CPF] importado');
  assert.equal(redact('cpf 12345678909'), 'cpf [CPF]');
  assert.deepEqual(redact(new Error('falha no CPF 123.456.789-09')), { name: 'Error', message: 'falha no CPF [CPF]' });
});

test('objetos aninhados e listas também são mascarados; o original não muda', () => {
  const original = { linhas: [{ nome: 'Pessoa Fictícia', cpf: '1' }], meta: { password: 'p' } };

  const copy = redact(original);

  assert.equal(copy.linhas[0].cpf, '[REDACTED]');
  assert.equal(copy.meta.password, '[REDACTED]');
  assert.equal(original.linhas[0].cpf, '1');
});

test('nível mínimo é respeitado', () => {
  const lines = [];
  const logger = createLogger({ level: 'warn', sink: (line) => lines.push(line) });

  logger.info('ignorado');
  logger.warn('registrado');

  assert.equal(lines.length, 1);
});
