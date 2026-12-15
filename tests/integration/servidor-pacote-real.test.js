// Servidor da Lustoza (CT105): o PACOTE REAL passa pelo conferir-pacote.sh (A1). Monta o pacote de verdade — git archive do
// HEAD + Dockerfile.pacote num container Linux, com node_modules — numa pasta temporária, e roda o conferir-pacote.sh do
// servidor sobre ele, com o bash local. Motivo (15/12/2026): os testes do A1 usavam pacotes de exemplo, sem node_modules, e o
// primeiro pacote real foi recusado no CT105 pelos atalhos de node_modules/.bin (links simbólicos do "npm ci"). No Windows o
// npm faz esses atalhos como arquivos .cmd, então só o pacote montado no Linux mostra o problema.
// Precisa do Docker e do bash do Git na estação. Nada aqui fala com servidor nem com banco.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

const RAIZ = fileURLToPath(new URL('../../', import.meta.url));
const PASTA = join(RAIZ, 'deploy', 'servidor');

function acharBash() {
  if (process.platform !== 'win32') return 'bash';
  for (const candidato of ['C:\\Program Files\\Git\\usr\\bin\\bash.exe', 'C:\\Program Files\\Git\\bin\\bash.exe']) {
    if (existsSync(candidato)) return candidato;
  }
  return null;
}
const BASH = acharBash();
const temDocker = spawnSync('docker', ['version', '--format', '{{.Server.Version}}'], { encoding: 'utf8' }).status === 0;
const pular = !BASH ? 'sem bash nesta máquina' : !temDocker ? 'sem Docker nesta máquina (o pacote real é montado num container)' : false;

test(
  'SRV-A1-003 pacote REAL (com node_modules, montado no Linux): sem links, conferido pelo conferir-pacote.sh do servidor',
  { skip: pular, timeout: 15 * 60_000 },
  () => {
    const saida = mkdtempSync(join(tmpdir(), 'pulso-pacote-real-'));
    try {
      const montagem = spawnSync(process.execPath, [join(PASTA, 'montar-pacote.mjs'), '--saida', saida], {
        cwd: RAIZ,
        encoding: 'utf8',
        maxBuffer: 64 * 1024 * 1024,
      });
      assert.equal(montagem.status, 0, `a montagem falhou:\n${montagem.stderr}\n${montagem.stdout}`);
      const pacote = readdirSync(saida).find((nome) => nome.endsWith('.tar.gz'));
      assert.ok(pacote, 'o pacote saiu na pasta pedida');

      // O que está dentro é o pacote de verdade: app, migrações, Prisma pelo arquivo e o motor do Ubuntu 24.04.
      const lista = spawnSync(BASH, ['-c', `tar -tzf '${pacote}'`], { cwd: saida, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
      assert.equal(lista.status, 0, lista.stderr);
      const nomes = lista.stdout.split('\n');
      for (const obrigatorio of ['./VERSAO', './src/server/index.js', './scripts/db-migrate.js', './node_modules/prisma/build/index.js']) {
        assert.ok(nomes.includes(obrigatorio), `falta ${obrigatorio}`);
      }
      assert.ok(
        nomes.some((nome) => /^\.\/prisma\/migrations\/\d+_/.test(nome)),
        'tem as migrações',
      );
      assert.ok(
        nomes.some((nome) => nome.includes('node_modules/.prisma/client/libquery_engine-debian-openssl-3.0.x')),
        'motor do OpenSSL 3',
      );
      assert.ok(!nomes.some((nome) => nome.startsWith('./node_modules/.bin/')), 'sem os atalhos de node_modules/.bin');

      // A conferência do servidor (a mesma que o instalar.sh roda antes de abrir o pacote como root).
      const conferencia = spawnSync(BASH, [join(PASTA, 'conferir-pacote.sh').replaceAll('\\', '/'), pacote], {
        cwd: saida,
        encoding: 'utf8',
      });
      assert.equal(conferencia.status, 0, `o conferir-pacote.sh recusou o pacote real:\n${conferencia.stderr}`);
      assert.match(conferencia.stdout, /Conteúdo do pacote conferido: só arquivos e pastas\./);
    } finally {
      rmSync(saida, { recursive: true, force: true });
    }
  },
);
