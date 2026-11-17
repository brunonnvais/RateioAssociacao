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

test('IMG-005 (revisão, M1) tudo o que o compose, o CMD e os lançadores chamam por caminho está na imagem', async () => {
  const { entryPoints } = await import('../helpers/imagem-imports.js');
  const files = imageFiles(root, dockerfile);
  const launchers = [...files].filter(([imagePath]) => imagePath.startsWith('pacote/')).map(([, repoPath]) => read(repoPath));
  const entries = entryPoints([read('deploy/pacote-ti/docker-compose.homolog.yml'), dockerfile, ...launchers]);
  for (const expected of [
    'pacote/segredos.mjs',
    'pacote/migrar.mjs',
    'pacote/proxy-https.mjs',
    'pacote/com-segredos.mjs',
    'pacote/iniciar-app.mjs',
    'scripts/criar-primeiro-admin.js',
    'scripts/db-migrate.js',
    'src/server/index.js',
  ]) {
    assert.ok(entries.includes(expected), `ponto de entrada não encontrado nos textos: ${expected}`);
  }

  assert.deepEqual(
    entries.filter((entry) => !files.has(entry)),
    [],
    'ponto de entrada fora da imagem',
  );
  // e o caso que escapava antes: sem a linha COPY do db-migrate.js, o teste acusa
  const without = imageFiles(root, dockerfile.replace(/^COPY scripts\/db-migrate\.js .*$/m, ''));
  assert.deepEqual(
    entries.filter((entry) => !without.has(entry)),
    ['scripts/db-migrate.js'],
  );
});

test('IMG-006 (revisão, B4) prova sintética, sem depender da tag: import estático no topo de um módulo fora da imagem', () => {
  const files = new Map([
    ['scripts/criar-primeiro-admin.js', 'cmd.js'],
    ['scripts/lib/bootstrap-users.js', 'boot.js'],
  ]);
  const source = {
    'cmd.js':
      "import { recoverAdminPassword } from './lib/bootstrap-users.js';\nimport { assertDevRecoveryFile } from './lib/qa-credentials.js';",
    'boot.js': '',
  };
  assert.deepEqual(
    missingImageImports(files, (path) => source[path]),
    ['cmd.js importa ./lib/qa-credentials.js → /app/scripts/lib/qa-credentials.js, que a imagem não recebe'],
  );
});
