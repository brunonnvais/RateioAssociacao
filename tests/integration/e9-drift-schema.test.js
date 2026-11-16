// E9, item 10 (revisão técnica de 07/11/2026, 3.13): sem "drift" entre as migrations e o schema do Prisma. O banco descartável
// (pulso_test_*) recebe as migrations com `prisma migrate deploy` (como a homologação); o `prisma migrate diff` compara esse banco
// com prisma/schema.prisma e precisa sair 0 (nenhuma diferença). Se alguém mudar o schema sem migration (ou o contrário), falha.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createTestDatabase } from '../helpers/test-database.js';

const root = fileURLToPath(new URL('../../', import.meta.url));
const prismaCli = fileURLToPath(new URL('../../node_modules/prisma/build/index.js', import.meta.url));
let database;

before(async () => {
  database = await createTestDatabase();
});

after(async () => {
  await database?.drop();
});

test('E9-DRIFT-001 migrations aplicadas = prisma/schema.prisma (prisma migrate diff --exit-code sai 0)', () => {
  const result = spawnSync(
    process.execPath,
    [prismaCli, 'migrate', 'diff', '--from-url', database.url, '--to-schema-datamodel', 'prisma/schema.prisma', '--exit-code', '--script'],
    { cwd: root, encoding: 'utf8' },
  );
  // 0 = sem diferença; 2 = há diferença (o --script mostra o SQL que faltaria); 1 = erro da ferramenta.
  assert.equal(result.status, 0, `drift entre migrations e schema:\n${result.stdout}\n${result.stderr.replaceAll(database.url, '<url>')}`);
});
