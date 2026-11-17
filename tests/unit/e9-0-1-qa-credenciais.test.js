// E9.0.1 (Bruno, 17/11/2026): usuários de QA do localhost e o arquivo de credenciais fora do Git.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { FICTITIOUS_USERS, QA_USERS } from '../../scripts/lib/fictitious-users.js';
import { INITIAL_PROFILES } from '../../src/server/core/access/seed.js';
import { qaCredentialsText, writeQaCredentials } from '../../scripts/lib/qa-credentials.js';

const FAKE = ['valor', 'de', 'teste', '123'].join('-'); // fictício, montado (não é credencial)

test('QA-001: um usuário de QA por perfil oficial (dois ADMIN), todos @exemplo.test e distintos dos .ficticio', () => {
  const profiles = QA_USERS.map((user) => user.profile);
  for (const official of INITIAL_PROFILES) assert.ok(profiles.includes(official.code), official.code);
  assert.equal(profiles.filter((code) => code === 'ADMIN').length, 2);
  for (const user of QA_USERS) assert.match(user.login, /^[a-z0-9.]+@exemplo\.test$/);
  const ficticios = new Set(FICTITIOUS_USERS.map((user) => user.login));
  assert.ok(QA_USERS.every((user) => !ficticios.has(user.login)));
});

test('QA-002: o texto rotula o segundo ADMIN como ADMIN2 e traz URL e versão', () => {
  const text = qaCredentialsText({
    users: QA_USERS,
    password: FAKE,
    url: 'http://127.0.0.1:5190',
    version: 'v-teste',
    now: new Date('2026-11-17T12:00:00Z'),
  });
  assert.match(text, new RegExp(String.raw`^ADMIN \| qa\.admin@exemplo\.test \| ${FAKE}$`, 'm'));
  assert.match(text, /^ADMIN2 \| qa\.admin2@exemplo\.test \| /m);
  assert.match(text, /versão v-teste; http:\/\/127\.0\.0\.1:5190/);
});

test('QA-003: sem a pasta no .gitignore, nada é gravado; com ela, grava', () => {
  const root = mkdtempSync(join(tmpdir(), 'pulso-qa-'));
  try {
    const base = { root, users: QA_USERS, password: 'x'.repeat(12), url: 'u', version: 'v' };
    assert.throws(() => writeQaCredentials({ ...base, isIgnored: () => false }), /não está no \.gitignore/);
    assert.equal(existsSync(join(root, '.qa', 'credenciais-qa.txt')), false);
    const file = writeQaCredentials({ ...base, isIgnored: () => true });
    assert.match(readFileSync(file, 'utf8'), /qa\.diretoria@exemplo\.test/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
