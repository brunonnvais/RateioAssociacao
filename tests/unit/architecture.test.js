// O núcleo (src/server/core) é headless e sem I/O: não importa HTTP, banco, sistema de arquivos, adaptadores nem o front-end.
// Assim a troca de API, ORM/acesso a dados e telas (padrão da casa) não reescreve as regras.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const coreDir = join(root, 'src/server/core');
const FORBIDDEN = [
  /['"]node:(http|https|net|fs|fs\/promises|child_process)['"]/,
  /['"]mysql2/,
  /\/adapters\//,
  /\/http\//,
  /\/web\//,
  /logger\.js['"]/,
];

function listJs(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? listJs(join(dir, entry.name)) : entry.name.endsWith('.js') ? [join(dir, entry.name)] : [],
  );
}

test('núcleo não importa I/O, adaptadores, HTTP, front-end nem o logger', () => {
  const files = listJs(coreDir);
  assert.ok(files.length > 0);
  for (const file of files) {
    const imports = readFileSync(file, 'utf8')
      .split('\n')
      .filter((line) => /^\s*(import|export) .* from /.test(line));
    for (const line of imports) {
      for (const pattern of FORBIDDEN) {
        assert.ok(!pattern.test(line), `${relative(root, file)}: ${line.trim()}`);
      }
    }
  }
});

test('nenhuma regra decide pelo nome do perfil (perfis são dados)', () => {
  for (const file of listJs(join(root, 'src/server'))) {
    const text = readFileSync(file, 'utf8');
    assert.ok(!/(code|name|profile)\s*===?\s*['"](ADMIN|OPERADOR|APROVADOR|FINANCEIRO|DIRETORIA)['"]/.test(text), relative(root, file));
  }
});
