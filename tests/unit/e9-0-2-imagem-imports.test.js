// E9.0.2: tudo o que os scripts da imagem do pacote importam precisa estar na imagem (linhas COPY do Dockerfile). Origem: a
// checkpoint/e9.0.1-approved — criar-primeiro-admin.js importava scripts/lib/qa-credentials.js, fora da imagem, e o comando
// do servidor (criação, --renovar, --recuperar) parava antes de começar. O ci não monta a imagem; este teste pega antes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { dockerCopies, imageFiles, missingImageImports } from '../helpers/imagem-imports.js';

const root = fileURLToPath(new URL('../../', import.meta.url));
const dockerfile = readFileSync(join(root, 'Dockerfile'), 'utf8');
const read = (repoPath) => readFileSync(join(root, repoPath), 'utf8');
// o servidor serve /js/compartilhado/ de src/shared (src/server/http/static-files.js): é endereço do navegador, não pasta
const ALIASES = [{ from: 'src/web/js/compartilhado/', to: 'src/shared/' }];

test('IMG-001 todo import relativo (estático ou dinâmico fora de dev) dos arquivos da imagem aponta para a imagem', () => {
  const files = imageFiles(root, dockerfile);
  for (const expected of [
    'scripts/criar-primeiro-admin.js',
    'scripts/lib/bootstrap-users.js',
    'pacote/iniciar-app.mjs',
    'src/server/index.js',
  ]) {
    assert.ok(files.has(expected), `a imagem deveria ter ${expected}`);
  }

  assert.deepEqual(missingImageImports(files, read, ALIASES), []);
});

test('IMG-002 o teste pega o defeito da checkpoint/e9.0.1-approved (qa-credentials.js importado no topo, fora da imagem)', (t) => {
  let broken;
  try {
    broken = execFileSync('git', ['show', 'checkpoint/e9.0.1-approved:scripts/criar-primeiro-admin.js'], { cwd: root, encoding: 'utf8' });
  } catch {
    t.skip('tag checkpoint/e9.0.1-approved indisponível neste clone');
    return;
  }

  const files = imageFiles(root, dockerfile);
  const problems = missingImageImports(
    files,
    (repoPath) => (repoPath === 'scripts/criar-primeiro-admin.js' ? broken : read(repoPath)),
    ALIASES,
  );
  assert.deepEqual(problems, [
    'scripts/criar-primeiro-admin.js importa ./lib/qa-credentials.js → /app/scripts/lib/qa-credentials.js, que a imagem não recebe',
  ]);
});

test('IMG-003 a marca de dev só dispensa import dinâmico; estático fora da imagem é sempre problema', () => {
  const files = new Map([
    ['scripts/a.js', 'a.js'],
    ['scripts/lib/b.js', 'b.js'],
  ]);
  const source = {
    'a.js': [
      "import { b } from './lib/b.js';",
      "import { c } from './lib/c.js'; // pulso:somente-dev",
      "const { d } = await import('./lib/d.js'); // pulso:somente-dev",
      "const { e } = await import('./lib/e.js');",
      "export { f } from '../f.js';",
    ].join('\n'),
    'b.js': '',
  };
  assert.deepEqual(
    missingImageImports(files, (path) => source[path]),
    [
      'a.js importa ./lib/c.js → /app/scripts/lib/c.js, que a imagem não recebe',
      'a.js importa ./lib/e.js → /app/scripts/lib/e.js, que a imagem não recebe',
      'a.js importa ../f.js → /app/f.js, que a imagem não recebe',
    ],
  );
});

test('IMG-004 leitura das linhas COPY do Dockerfile (arquivo, pasta, vários para uma pasta)', () => {
  assert.deepEqual(dockerCopies('COPY package.json package-lock.json ./\nCOPY src ./src\nCOPY --from=x /a /b\nRUN x'), [
    { source: 'package.json', target: '', many: true },
    { source: 'package-lock.json', target: '', many: true },
    { source: 'src', target: 'src', many: false },
  ]);
});
