// Monta o pacote da homologação para o TI em dist/Rateio-homologacao/ (base: PeopleFlow A11) (fora do Git): constrói a imagem do app
// (Dockerfile), garante a do MySQL fixa, salva as duas em arquivos (o TI carrega sem internet) e copia o compose, o modelo do
// .env, os scripts do banco e da cópia de segurança e o guia. Nenhum segredo entra no pacote.
// Revisão: tudo sai de um "git archive" do commit (a tag aprovada) — nada que não esteja gravado entra na imagem ou no pacote.
// Uso: node scripts/montar-pacote-ti.js [--versao <tag aprovada>]
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const out = join(root, 'dist', 'Rateio-homologacao');
const MYSQL_IMAGE = 'mysql:8.4.11';
// O Docker Hub reconstrói a tag de tempos em tempos: o pacote usa SEMPRE a mesma construção, fixada pelo resumo (de 29/09/2026,
// mais de 2 semanas), salva com o nome curto (o TI carrega sem internet).
const MYSQL_DIGEST = 'mysql@sha256:6ea90827b1100f8f2ae306a539f86d2c264a26ed435a2a9f75551dd5c3aeb242';

const run = (command, args, options = {}) => execFileSync(command, args, { cwd: root, stdio: 'inherit', ...options });
const output = (command, args) => execFileSync(command, args, { cwd: root, encoding: 'utf8' }).trim();

const argVersion = process.argv.indexOf('--versao');
const commit = argVersion > 0 ? process.argv[argVersion + 1] : 'HEAD';
const version = argVersion > 0 ? commit : output('git', ['describe', '--tags', '--always']);
if (!/^[A-Za-z0-9._/-]{1,80}$/.test(version ?? '')) throw new Error('Versão inválida.');
const tag = version.replace(/[^A-Za-z0-9._-]/g, '-');
const appImage = `rateio-homolog:${tag}`;

// cópia limpa do commit (sem arquivos não gravados nem ignorados)
const work = mkdtempSync(join(tmpdir(), 'ra-pacote-'));
try {
  const archive = join(work, 'codigo.tar');
  run('git', ['archive', '--format=tar', '-o', archive, commit]);
  const code = join(work, 'codigo');
  mkdirSync(code);
  run('tar', ['-xf', '../codigo.tar'], { cwd: code }); // caminho relativo: o tar do Git Bash lê "C:" como outra máquina
  const source = join(code, 'deploy', 'pacote-ti');
  const guide = join(code, 'docs', 'homologacao', 'Guia-de-instalacao-Rateio-TI.docx');
  const subida = join(code, 'docs', 'homologacao', 'roteiro-de-subida.md');

  console.log(`Pacote da homologação — versão ${version} (imagem ${appImage})`);
  run('docker', ['build', '--pull=false', '-t', appImage, '.'], { cwd: code });
  try {
    output('docker', ['image', 'inspect', MYSQL_DIGEST]);
  } catch {
    run('docker', ['pull', MYSQL_DIGEST]);
  }

  run('docker', ['tag', MYSQL_DIGEST, MYSQL_IMAGE]);
  const mysqlCreated = output('docker', ['image', 'inspect', MYSQL_IMAGE, '--format', '{{.Created}}']);
  console.log(`MySQL fixado: ${MYSQL_IMAGE} (construída em ${mysqlCreated.slice(0, 10)})`);

  rmSync(out, { recursive: true, force: true });
  mkdirSync(join(out, 'imagens'), { recursive: true });
  mkdirSync(join(out, 'certificado'), { recursive: true });

  // Todo arquivo de texto do pacote sai com fim de linha do Linux (LF): o TI pode instalar no Linux, onde o shell, o Docker e o
  // sha256sum -c não aceitam CRLF (E7.1). Os .sh rodam dentro dos containers, executáveis.
  const copyText = (from, to, transform = (text) => text) => {
    writeFileSync(to, transform(readFileSync(from, 'utf8')).replace(/\r\n/g, '\n'));
    if (to.endsWith('.sh')) chmodSync(to, 0o755);
  };
  copyText(join(source, 'docker-compose.homolog.yml'), join(out, 'docker-compose.homolog.yml'), (text) =>
    text.replaceAll('__VERSAO__', tag),
  );
  copyText(join(source, '.env.homolog.exemplo'), join(out, '.env.homolog.exemplo'));
  for (const folder of ['mysql-init', 'backup']) {
    mkdirSync(join(out, folder));
    for (const name of readdirSync(join(source, folder))) copyText(join(source, folder, name), join(out, folder, name));
  }

  writeFileSync(
    join(out, 'certificado', 'LEIA-ME.txt'),
    'Coloque aqui o certificado HTTPS da empresa para o endereço do sistema: cert.pem (certificado) e key.pem (chave).\n' +
      'Sem eles, o sistema gera um certificado autoassinado (o navegador mostra um aviso).\n',
  );
  mkdirSync(join(out, 'logo'));
  writeFileSync(
    join(out, 'logo', 'LEIA-ME.txt'),
    'Opcional (DA-60): o logo dos documentos ao cliente. Copie aqui o arquivo (PNG ou JPEG) e escreva o nome dele em\n' +
      'RA_LOGO_ARQUIVO no .env; depois, "docker compose up -d". Sem isso, vale o logo que vem no sistema.\n',
  );
  mkdirSync(join(out, 'primeiro-acesso'));
  writeFileSync(
    join(out, 'primeiro-acesso', 'LEIA-ME.txt'),
    'Pasta usada pela equipe do Rateio (não pelo TI) no comando inicial dos dois primeiros administradores.\n' +
      'Os arquivos de senha provisória criados aqui são apagados no mesmo dia, depois do primeiro acesso.\n',
  );
  if (existsSync(guide)) copyFileSync(guide, join(out, 'Guia-de-instalacao-Rateio-TI.docx'));
  else console.warn('AVISO: o guia ainda não existe em docs/homologacao/ — o pacote sai sem ele.');
  if (existsSync(subida)) copyText(subida, join(out, 'roteiro-de-subida.md'));

  console.log('Salvando as imagens (alguns minutos)…');
  run('docker', ['save', '-o', join(out, 'imagens', 'rateio.tar'), appImage]);
  run('docker', ['save', '-o', join(out, 'imagens', 'mysql.tar'), MYSQL_IMAGE]);
  // E7: o resumo SHA-256 de cada imagem, para o TI conferir que o arquivo chegou inteiro (roteiro de subida, passo 1).
  const sums = ['rateio.tar', 'mysql.tar'].map((name) => {
    const hash = createHash('sha256')
      .update(readFileSync(join(out, 'imagens', name)))
      .digest('hex')
      .toUpperCase();
    return `${hash}  imagens/${name}`;
  });
  writeFileSync(join(out, 'SHA256SUMS.txt'), `${sums.join('\n')}\n`);
  writeFileSync(join(out, 'VERSAO.txt'), `${tag}\n`); // o mesmo texto da faixa HOMOLOGAÇÃO (revisão da E7, B2)
  console.log(`Pronto: ${out}`);
} finally {
  rmSync(work, { recursive: true, force: true });
}
