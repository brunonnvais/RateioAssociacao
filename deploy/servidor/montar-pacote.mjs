/* global process, console, URL -- script Node avulso (.mjs) da estação */
// Servidor da Lustoza (CT105): monta o pacote da aplicação em dist/servidor/, que fica fora do Git. Parte de um COMMIT
// gravado (git archive): nada que não esteja no Git entra no pacote. A montagem roda num container Linux (Dockerfile.pacote).
// Modelo: o PeopleFlow (deploy/servidor/montar-pacote.mjs do repositório dele).
// Uso: node deploy/servidor/montar-pacote.mjs [--versao <tag ou commit>] [--saida <pasta>]   (sem --versao: o HEAD)
// --saida: outra pasta no lugar de dist/servidor/ (o teste do pacote real monta numa pasta temporária).
// Saída: dist/servidor/pulso-<AAAAMMDD-HHMMSS>-<commit>.tar.gz e o .sha256 ao lado.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const run = (command, args, options = {}) => execFileSync(command, args, { cwd: root, stdio: 'inherit', ...options });
const output = (command, args) => execFileSync(command, args, { cwd: root, encoding: 'utf8' }).trim();

const saida = process.argv.indexOf('--saida');
const out = saida > 0 && process.argv[saida + 1] ? resolve(process.argv[saida + 1]) : join(root, 'dist', 'servidor');
const flag = process.argv.indexOf('--versao');
const ref = flag > 0 ? process.argv[flag + 1] : 'HEAD';
if (!/^[A-Za-z0-9._/-]{1,80}$/.test(ref ?? '')) throw new Error('Versão inválida.');
const commit = output('git', ['rev-parse', '--short', `${ref}^{commit}`]);
// Sem --versao, usa a branch e o commit. O "git describe" pegaria a última tag alcançável, que pode ser de outra linha.
const version = flag > 0 ? ref : `${output('git', ['rev-parse', '--abbrev-ref', 'HEAD'])}-${commit}`;
const stamp = new Date().toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15);
const name = `pulso-${stamp}-${commit}.tar.gz`;

const work = mkdtempSync(join(tmpdir(), 'pulso-servidor-'));
try {
  const archive = join(work, 'codigo.tar');
  run('git', ['archive', '--format=tar', '-o', archive, commit]);
  const code = join(work, 'codigo');
  mkdirSync(code);
  run('tar', ['-xf', '../codigo.tar'], { cwd: code }); // caminho relativo: o tar do Git Bash lê "C:" como outra máquina
  console.log(`Pacote do servidor: versão ${version}, commit ${commit}`);
  const dest = join(work, 'saida');
  run(
    'docker',
    [
      'build',
      '--pull=false',
      '-f',
      // O Dockerfile vem DESTA branch (deploy), e não do commit empacotado: versões anteriores a ela (ex.: e9.5) não o têm.
      join(root, 'deploy', 'servidor', 'Dockerfile.pacote'),
      '--target',
      'pacote',
      '--build-arg',
      `COMMIT=${commit}`,
      '--build-arg',
      `VERSAO=${version}`,
      '--output',
      `type=local,dest=${dest}`,
      '.',
    ],
    { cwd: code },
  );
  mkdirSync(out, { recursive: true });
  const target = join(out, name);
  renameSync(join(dest, 'pulso.tar.gz'), target);
  const sha = createHash('sha256').update(readFileSync(target)).digest('hex');
  writeFileSync(`${target}.sha256`, `${sha}  ${name}\n`);
  console.log(`Pronto: ${target}\nsha256 ${sha}`);
} finally {
  rmSync(work, { recursive: true, force: true });
}
