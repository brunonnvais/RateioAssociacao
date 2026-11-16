// E9 (16/11/2026): invólucro do servidor do E2E (tests/e2e/servidor-e2e.js). Sobe um servidor FALSO (script temporário)
// e confere o registro em logs: início, PIDs, saída do servidor, código de saída, as 10 últimas execuções e nenhuma
// variável de ambiente (senha) no arquivo.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test } from 'node:test';
import { KEEP_RUNS, LOG_PREFIX, logFileName, pruneOldRuns } from '../e2e/servidor-e2e-log.js';

const WRAPPER = resolve('tests/e2e/servidor-e2e.js');

function fakeServer(directory, source) {
  const file = join(directory, 'servidor-falso.mjs');
  writeFileSync(file, source);
  return file;
}

function runWrapper(logDir, entry, extraEnv = {}) {
  const env = { ...process.env, PULSO_E2E_LOG_DIR: logDir, ...extraEnv };
  delete env.PULSO_E2E_LOG_FILE;
  return spawnSync(process.execPath, [WRAPPER, entry], { env, encoding: 'utf8' });
}

function logs(logDir) {
  return readdirSync(logDir)
    .filter((name) => name.startsWith(LOG_PREFIX))
    .sort();
}

test('E9-E2E-INV-001: registra início, PIDs, saída do servidor e o código com que ele terminou', () => {
  const dir = mkdtempSync(join(tmpdir(), 'pulso-inv-'));
  const entry = fakeServer(dir, "console.log('linha do stdout'); console.error('linha do stderr'); process.exit(3);\n");
  const result = runWrapper(join(dir, 'logs'), entry);
  assert.equal(result.status, 3, 'o invólucro sai com o mesmo código do servidor');
  assert.match(result.stderr, /linha do stderr/, 'o stderr continua chegando ao Playwright');
  const [name] = logs(join(dir, 'logs'));
  const text = readFileSync(join(dir, 'logs', name), 'utf8');
  assert.match(text, /\[invólucro\] início: invólucro pid \d+, node v/);
  assert.match(text, /\[invólucro\] servidor pid \d+/);
  assert.match(text, /linha do stdout/);
  assert.match(text, /linha do stderr/);
  assert.match(text, /servidor terminou: code=3 signal=null/);
  assert.match(text, /\[invólucro\] fim\n$/);
});

test('E9-E2E-INV-002: não grava variável de ambiente (senha do usuário de teste)', () => {
  const dir = mkdtempSync(join(tmpdir(), 'pulso-inv-'));
  const entry = fakeServer(dir, 'process.exit(0);\n');
  const result = runWrapper(join(dir, 'logs'), entry, { PULSO_DB_PASSWORD: 'senha-ficticia-do-teste-9f3a' });
  assert.equal(result.status, 0);
  const text = readFileSync(join(dir, 'logs', logs(join(dir, 'logs'))[0]), 'utf8');
  assert.doesNotMatch(text, /senha-ficticia-do-teste-9f3a/);
  assert.doesNotMatch(text, /PULSO_DB_PASSWORD/);
});

test('E9-E2E-INV-003: guarda só as 10 últimas execuções', () => {
  const dir = mkdtempSync(join(tmpdir(), 'pulso-inv-'));
  const logDir = join(dir, 'logs');
  const entry = fakeServer(dir, 'process.exit(0);\n');
  runWrapper(logDir, entry); // cria a pasta
  for (let day = 1; day <= 12; day += 1) {
    writeFileSync(join(logDir, logFileName(new Date(Date.UTC(2020, 0, day)))), 'antiga\n');
  }
  writeFileSync(join(logDir, 'outro-arquivo.log'), 'não é do invólucro\n');
  runWrapper(logDir, entry);
  const kept = logs(logDir);
  assert.equal(kept.length, KEEP_RUNS);
  assert.ok(!kept.includes(logFileName(new Date(Date.UTC(2020, 0, 3)))), 'as mais antigas saem primeiro');
  assert.ok(kept.includes(logFileName(new Date(Date.UTC(2020, 0, 12)))));
  assert.ok(readdirSync(logDir).includes('outro-arquivo.log'), 'só mexe nos arquivos do invólucro');
});

test('E9-E2E-INV-004: pruneOldRuns deixa espaço para a execução nova', () => {
  const dir = mkdtempSync(join(tmpdir(), 'pulso-inv-'));
  for (let day = 1; day <= 4; day += 1) writeFileSync(join(dir, logFileName(new Date(Date.UTC(2020, 0, day)))), '');
  pruneOldRuns(dir, 3);
  assert.deepEqual(
    logs(dir),
    [3, 4].map((day) => logFileName(new Date(Date.UTC(2020, 0, day)))),
  );
});
