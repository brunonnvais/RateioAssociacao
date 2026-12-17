// Scripts do CT105 (deploy/servidor), depois da revisão independente de 14/12/2026 (A1, M1–M5, B1–B10). Roda os pedaços que
// não precisam de root nem de servidor (conferência do pacote, rotação das cópias, resumo dos scripts, argumentos da
// restauração) com o bash local, e confere no texto dos scripts o que só acontece no CT105. Nada aqui fala com servidor nem
// com banco.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test } from 'node:test';
import { gzipSync } from 'node:zlib';
import { resumoDaPasta } from '../../deploy/servidor/resumo-scripts.mjs';

const PASTA = resolve('deploy/servidor');
const texto = (nome) => readFileSync(join(PASTA, nome), 'utf8');
/** Só o código, sem as linhas de comentário (que citam o jeito antigo de propósito). */
const codigo = (nome) =>
  texto(nome)
    .split('\n')
    .filter((linha) => !/^\s*#/.test(linha))
    .join('\n');

/** O bash de verdade: no Windows, o do Git (o bash.exe do System32 é o do WSL, com outros caminhos). */
function acharBash() {
  if (process.platform !== 'win32') return 'bash';
  for (const candidato of ['C:\\Program Files\\Git\\usr\\bin\\bash.exe', 'C:\\Program Files\\Git\\bin\\bash.exe']) {
    if (existsSync(candidato)) return candidato;
  }
  return null;
}
const BASH = acharBash();
const semBash = BASH ? false : 'sem bash nesta máquina';
const bash = (args, opcoes = {}) => spawnSync(BASH, args, { encoding: 'utf8', ...opcoes });

/** Um .tar.gz montado à mão (ustar): permite pôr link simbólico, link físico e "..", que o pacote legítimo nunca tem. */
function tarGz(entradas) {
  const blocos = [];
  for (const { nome, tipo = '0', conteudo = '', alvo = '' } of entradas) {
    const corpo = Buffer.from(conteudo);
    const h = Buffer.alloc(512);
    const escrever = (valor, inicio, tamanho) => h.write(valor, inicio, tamanho, 'utf8');
    const octal = (n, tamanho) => `${n.toString(8).padStart(tamanho - 1, '0')}\0`;
    escrever(nome, 0, 100);
    escrever(octal(tipo === '5' ? 0o755 : 0o644, 8), 100, 8);
    escrever(octal(0, 8), 108, 8);
    escrever(octal(0, 8), 116, 8);
    escrever(octal(tipo === '0' ? corpo.length : 0, 12), 124, 12);
    escrever(octal(1_765_000_000, 12), 136, 12);
    escrever('        ', 148, 8);
    escrever(tipo, 156, 1);
    escrever(alvo, 157, 100);
    escrever('ustar\x0000', 257, 8);
    let soma = 0;
    for (const byte of h) soma += byte;
    escrever(`${soma.toString(8).padStart(6, '0')}\0 `, 148, 8);
    blocos.push(h);
    if (tipo === '0' && corpo.length) {
      blocos.push(corpo, Buffer.alloc((512 - (corpo.length % 512)) % 512));
    }
  }
  blocos.push(Buffer.alloc(1024));
  return gzipSync(Buffer.concat(blocos));
}

const LEGITIMO = [
  { nome: 'app/', tipo: '5' },
  { nome: 'VERSAO', conteudo: 'versao=checkpoint/e9.5-approved\n' },
  { nome: 'src/server/index.js', conteudo: '// app\n' },
];

function conferirPacote(entradas) {
  const dir = mkdtempSync(join(tmpdir(), 'pulso-pacote-'));
  writeFileSync(join(dir, 'pacote.tar.gz'), tarGz(entradas));
  return bash([join(PASTA, 'conferir-pacote.sh').replaceAll('\\', '/'), 'pacote.tar.gz'], { cwd: dir });
}

test(
  'SRV-A1-001 conferir-pacote: aceita só arquivos e pastas; recusa link simbólico, link físico, dispositivo e ".."',
  { skip: semBash },
  () => {
    const ok = conferirPacote(LEGITIMO);
    assert.equal(ok.status, 0, ok.stderr);
    assert.match(ok.stdout, /só arquivos e pastas/);

    const casos = [
      ['link simbólico para um segredo', { nome: 'VERSAO2', tipo: '2', alvo: '/opt/pulso/segredos/backup_key' }],
      ['link físico', { nome: 'VERSAO3', tipo: '1', alvo: 'VERSAO' }],
      ['dispositivo de caractere', { nome: 'tty', tipo: '3' }],
      ['caminho com ..', { nome: '../fora.txt', conteudo: 'x' }],
    ];
    for (const [rotulo, entrada] of casos) {
      const recusado = conferirPacote([...LEGITIMO, entrada]);
      assert.equal(recusado.status, 1, `${rotulo}: deveria recusar`);
      assert.match(recusado.stderr, /PACOTE RECUSADO/, rotulo);
    }

    const lixo = mkdtempSync(join(tmpdir(), 'pulso-pacote-'));
    writeFileSync(join(lixo, 'pacote.tar.gz'), 'não é tar');
    const invalido = bash([join(PASTA, 'conferir-pacote.sh').replaceAll('\\', '/'), 'pacote.tar.gz'], { cwd: lixo });
    assert.equal(invalido.status, 1);
    assert.match(invalido.stderr, /não é um \.tar\.gz legível/);
  },
);

test('SRV-A1-002 instalar.sh: sha256 do próprio pacote (B1), conferência antes de abrir, tar sem dono nem modo, VERSAO só arquivo comum', () => {
  const s = texto('instalar.sh');
  assert.ok(!/sha256sum -c/.test(codigo('instalar.sh')), 'B1: não confia no nome que está dentro do .sha256');
  assert.match(s, /ATUAL=\$\(sha256sum "\$PACOTE"/);
  assert.match(s, /conferir-pacote\.sh" "\$PACOTE" \|\| exit 1/);
  assert.match(s, /tar --no-same-owner --no-same-permissions -xzf/);
  assert.match(s, /find "\$NOVO" ! -type f ! -type d/);
  assert.match(s, /\[\[ -f "\$NOVO\/VERSAO" && ! -L "\$NOVO\/VERSAO" \]\]/);
  assert.match(s, /install -d -m 0700 -o root -g root "\$NOVO"/, 'o app não escreve em app.novo enquanto abre');
  assert.ok(s.indexOf('conferir-pacote.sh') < s.indexOf('tar --no-same-owner'), 'confere antes de abrir');
  assert.match(s, /status pulso \| head -4 \|\| true/, 'B2: sem abortar por SIGPIPE');
  assert.match(s, /exit 3/, 'B3: migração falhou, nada trocado');
  assert.match(s, /exit 4/, 'B3: trocado e não subiu');
});

test('SRV-M1-001 a migração roda com o usuário pulso-migracao (o app não lê o ambiente dela) e uma cópia do .env que some no fim', () => {
  const s = texto('instalar.sh');
  assert.match(s, /MIGRADOR=pulso-migracao/);
  assert.match(s, /runuser -u "\$MIGRADOR" -- node --env-file="\$TRABALHO\/app\.env" scripts\/db-migrate\.js/);
  assert.ok(!/runuser -u "\$USUARIO"/.test(s), 'nada roda como pulso com a senha DDL no ambiente');
  assert.match(s, /mktemp -d \/run\/pulso-migracao\./);
  assert.match(s, /trap limpar_trabalho EXIT/);
  const p = texto('preparar-servidor.sh');
  assert.match(p, /useradd --system --no-create-home --home-dir \/nonexistent --shell \/usr\/sbin\/nologin "\$MIGRADOR"/);
  assert.match(p, /usermod -aG "\$USUARIO" "\$MIGRADOR"/);
});

test(
  'SRV-M2-001 restaurar.sh troca o DEFINER pela conta das migrações (não remove: os gatilhos não ficam do root)',
  { skip: semBash },
  () => {
    const s = texto('restaurar.sh');
    assert.match(s, /DEFINER='`pulso_migracao`@`127\.0\.0\.1`'/);
    const sed = /\| sed -E "([^"]+)"/.exec(s)[1];
    const dump = [
      '/*!50003 CREATE*/ /*!50017 DEFINER=`conta_8543`@`%`*/ /*!50003 TRIGGER `t` BEFORE UPDATE ON `x` FOR EACH ROW BEGIN END */;;',
      'CREATE DEFINER=`root`@`localhost` PROCEDURE p() BEGIN END',
      'fim; */;;',
    ].join('\n');
    const r = bash(['-c', `DEFINER='\`pulso_migracao\`@\`127.0.0.1\`'; sed -E "${sed}"`], { input: `${dump}\n` });
    assert.equal(r.status, 0, r.stderr);
    const linhas = r.stdout.trim().split('\n');
    assert.equal(
      linhas[0],
      '/*!50003 CREATE*/ /*!50017 DEFINER=`pulso_migracao`@`127.0.0.1`*/ /*!50003 TRIGGER `t` BEFORE UPDATE ON `x` FOR EACH ROW BEGIN END */;;',
    );
    assert.equal(linhas[1], 'CREATE DEFINER=`pulso_migracao`@`127.0.0.1` PROCEDURE p() BEGIN END');
    assert.equal(linhas[2], 'fim */;;');
  },
);

test(
  'SRV-M5-001 / B6 / B7 restaurar.sh: argumentos conferidos, ensaio num temporário antes, marca da carga incompleta, temporário sempre apagado',
  { skip: semBash },
  () => {
    const script = join(PASTA, 'restaurar.sh').replaceAll('\\', '/');
    const umArg = bash([script, 'testar']);
    assert.equal(umArg.status, 1);
    assert.match(umArg.stderr, /^Uso: restaurar\.sh/m, 'B6: um argumento só não vira "opção desconhecida"');
    for (const sha of [[], ['abc'], ['A'.repeat(64)]]) {
      const r = bash([script, 'testar', '/x.enc', '--sha256', ...sha]);
      assert.equal(r.status, 1);
      assert.match(r.stderr, /--sha256 precisa de 64 caracteres/, `B6: --sha256 ${sha.join(' ') || 'sem valor'}`);
    }

    const s = texto('restaurar.sh');
    assert.match(s, /trap apagar_temp EXIT/, 'B7');
    assert.ok(
      s.indexOf('carregar_em "$TEMP" ||') < s.indexOf('recriar "$DB"'),
      'M5: ensaio no temporário antes de recriar o pulso_homolog',
    );
    assert.ok(s.indexOf('> "$MARCA"') < s.indexOf('recriar "$DB"'), 'M5: a marca existe antes de mexer no banco');
    assert.match(s, /--retomar-incompleta/);
    assert.match(s, /ESTADO: a carga no \$DB FALHOU DEPOIS de recriá-lo/);
    assert.match(s, /rm -f "\$MARCA"\n?$/m, 'a marca sai só depois de carregar e conferir');
  },
);

test('SRV-M4-001 rotação: 14 diárias e 10 com rótulo em contas separadas; nenhuma com menos de 7 dias é apagada', { skip: semBash }, () => {
  const dir = mkdtempSync(join(tmpdir(), 'pulso-rotacao-'));
  const copias = join(dir, 'copias');
  mkdirSync(copias);
  const dia = 86_400_000;
  const agora = Date.now();
  const criar = (nome, diasAtras) => {
    for (const arquivo of [nome, `${nome}.hmac`]) {
      writeFileSync(join(copias, arquivo), 'x');
      const quando = new Date(agora - diasAtras * dia);
      utimesSync(join(copias, arquivo), quando, quando);
    }
  };
  const data = (diasAtras) => new Date(agora - diasAtras * dia).toISOString().slice(0, 10).replaceAll('-', '');
  // 20 diárias, uma por dia (0 a 19 dias atrás), e 15 com rótulo feitas HOJE (todas com menos de 7 dias).
  for (let d = 0; d < 20; d += 1) criar(`pulso_homolog-${data(d)}-020000.sql.gz.enc`, d);
  for (let n = 0; n < 15; n += 1) criar(`pulso_homolog-${data(0)}-1${String(n).padStart(5, '0')}-antes-e9.${n}.sql.gz.enc`, 0);
  writeFileSync(join(copias, 'outra-coisa.txt'), 'não é cópia');

  const r = bash([join(PASTA, 'rotacao-copias.sh').replaceAll('\\', '/'), 'copias'], { cwd: dir });
  assert.equal(r.status, 0, r.stderr);
  const sobra = readdirSync(copias);
  const diarias = sobra.filter((n) => /^pulso_homolog-\d{8}-\d{6}\.sql\.gz\.enc$/.test(n));
  const rotuladas = sobra.filter((n) => /-antes-e9\.\d+\.sql\.gz\.enc$/.test(n));
  assert.equal(diarias.length, 14, 'as 14 diárias mais novas');
  assert.ok(diarias.includes(`pulso_homolog-${data(0)}-020000.sql.gz.enc`));
  assert.ok(!diarias.includes(`pulso_homolog-${data(19)}-020000.sql.gz.enc`));
  assert.equal(rotuladas.length, 15, 'as 15 com rótulo têm menos de 7 dias: nenhuma sai, mesmo passando de 10');
  assert.equal(sobra.filter((n) => n.endsWith('.hmac')).length, 29, 'o .hmac sai junto com a cópia');
  assert.ok(sobra.includes('outra-coisa.txt'), 'o que não é cópia não é tocado');

  // Com as rotuladas antigas, a conta delas (10) vale e as diárias não são empurradas para fora.
  const dir2 = mkdtempSync(join(tmpdir(), 'pulso-rotacao-'));
  mkdirSync(join(dir2, 'copias'));
  const criar2 = (nome, diasAtras) => {
    writeFileSync(join(dir2, 'copias', nome), 'x');
    const quando = new Date(agora - diasAtras * dia);
    utimesSync(join(dir2, 'copias', nome), quando, quando);
  };
  for (let d = 0; d < 3; d += 1) criar2(`pulso_homolog-${data(d)}-020000.sql.gz.enc`, d);
  for (let n = 0; n < 12; n += 1) criar2(`pulso_homolog-${data(30 + n)}-120000-antes-x${n}.sql.gz.enc`, 30 + n);
  const r2 = bash([join(PASTA, 'rotacao-copias.sh').replaceAll('\\', '/'), 'copias'], { cwd: dir2 });
  assert.equal(r2.status, 0, r2.stderr);
  const sobra2 = readdirSync(join(dir2, 'copias'));
  assert.equal(sobra2.filter((n) => /-antes-x\d+\./.test(n)).length, 10);
  assert.equal(sobra2.filter((n) => /-020000\.sql\.gz\.enc$/.test(n)).length, 3, 'as diárias continuam');
  assert.ok(!sobra2.includes(`pulso_homolog-${data(41)}-120000-antes-x11.sql.gz.enc`), 'sai a rotulada mais velha');

  const b = texto('backup.sh');
  assert.match(b, /\/opt\/pulso\/rotacao-copias\.sh "\$DIR"/);
  assert.match(b, /HOJE < 5/, 'no máximo 5 cópias com rótulo por dia');
});

test(
  'SRV-M3-001 primeira-vez.sh: roda só de uma cópia do root com o resumo conferido; segredos de chegada travados e sem link',
  { skip: semBash },
  () => {
    const s = texto('primeira-vez.sh');
    assert.match(s, /mktemp -d \/root\/pulso-servidor\./);
    assert.match(s, /PARADO: o resumo dos scripts não confere/);
    assert.match(s, /chown root:root "\$ENTRADA"/);
    assert.match(s, /não é um arquivo comum \(link\?\)/);
    assert.ok(s.indexOf('chown root:root "$ENTRADA"') < s.indexOf('shred -u'), 'trava antes do shred');
    const semResumo = bash([join(PASTA, 'primeira-vez.sh').replaceAll('\\', '/')]);
    assert.notEqual(semResumo.status, 0);

    // O resumo da estação (node) é o mesmo que o servidor calcula com o bash.
    const dir = mkdtempSync(join(tmpdir(), 'pulso-resumo-'));
    writeFileSync(join(dir, 'b.sh'), 'echo b\n');
    writeFileSync(join(dir, 'A.ps1'), 'Write-Host a\r\n');
    writeFileSync(join(dir, 'a.sh'), 'echo a\n');
    mkdirSync(join(dir, 'subpasta'));
    const doBash = bash(
      [
        '-c',
        'find . -maxdepth 1 -type f -printf \'%f\\n\' | LC_ALL=C sort | while read -r nome; do printf \'%s  %s\\n\' "$(sha256sum < "$nome" | cut -c1-64)" "$nome"; done | sha256sum | cut -c1-64',
      ],
      { cwd: dir },
    );
    assert.equal(doBash.status, 0, doBash.stderr);
    assert.equal(resumoDaPasta(dir), doBash.stdout.trim());
  },
);

test('SRV-B4-B5-001 listar-backups: lista sem falhar sem cópias; passagem em /run (do root, grupo deploy só lê); baixar com .parcial e limpeza no finally', () => {
  const l = texto('listar-backups.sh');
  assert.ok(!/\/tmp\//.test(codigo('listar-backups.sh')), 'B5: nada em /tmp');
  assert.match(l, /TMP=\/run\/pulso-copia/);
  assert.match(l, /install -d -m 0750 -o root -g deploy "\$TMP"/);
  assert.match(l, /install -m 0640 -o root -g deploy/);
  assert.match(l, /find \. -maxdepth 1 -type f/, 'B4: sem glob que falha');
  const b = texto('baixar-backups.ps1');
  assert.match(b, /\/run\/pulso-copia\//);
  assert.match(b, /\} finally \{/);
  assert.match(b, /\.parcial/);
  assert.match(b, /sem o \.hmac no servidor/);
  assert.match(b, /SupportsShouldProcess/);
  assert.match(b, /depois-mudanca/);
});

test('SRV-SUDO-001 sudoers: lista curta, sem paginador, sem restaurar carregar nem criar-banco', () => {
  const regras = texto('sudoers-deploy')
    .split('\n')
    .filter((linha) => linha.startsWith('deploy '));
  assert.equal(regras.length, 9);
  for (const proibido of [/systemctl status/, /journalctl/, /restaurar\.sh carregar/, /criar-banco/, /primeira-vez/, /ALL$/]) {
    assert.ok(!regras.some((r) => proibido.test(r)), String(proibido));
  }
});

test('SRV-B9-001 o log das cópias gira (logrotate) e os scripts novos vão para /opt/pulso', () => {
  const p = texto('preparar-servidor.sh');
  assert.match(p, /\/etc\/logrotate\.d\/pulso-backup/);
  assert.match(p, /conferir-pacote\.sh/);
  assert.match(p, /rotacao-copias\.sh/);
});

test('SRV-SINTAXE-001 todos os .sh passam no bash -n', { skip: semBash }, () => {
  for (const nome of readdirSync(PASTA).filter((n) => n.endsWith('.sh'))) {
    const r = bash(['-n', join(PASTA, nome).replaceAll('\\', '/')]);
    assert.equal(r.status, 0, `${nome}: ${r.stderr}`);
  }
});

test('SRV-PS-001 os .ps1 passam no analisador do PowerShell', { skip: process.platform !== 'win32' && 'só no Windows' }, () => {
  for (const nome of readdirSync(PASTA).filter((n) => n.endsWith('.ps1'))) {
    const caminho = join(PASTA, nome).replaceAll("'", "''");
    const r = spawnSync(
      'powershell.exe',
      [
        '-NoProfile',
        '-NonInteractive',
        '-Command',
        `$e = $null; [void][System.Management.Automation.Language.Parser]::ParseFile('${caminho}', [ref]$null, [ref]$e); $e.Count`,
      ],
      { encoding: 'utf8' },
    );
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stdout.trim(), '0', `${nome}: erros de sintaxe`);
  }
});

test('SRV-AGENDA-001 cópia diária da estação: em segundo plano com o Bruno logado ou não (S4U, sem senha guardada), recupera a rodada perdida, acorda a máquina e tenta de novo', () => {
  const s = texto('agendar-baixar-backups.ps1');
  assert.match(s, /-LogonType S4U\b/);
  assert.ok(!/-LogonType (Interactive|Password)\b/.test(s), 'nem só com o Bruno logado, nem com senha guardada');
  for (const opcao of ['-StartWhenAvailable', '-WakeToRun', '-RestartCount 3', '-Hidden', '-NonInteractive', '-Force -ErrorAction Stop'])
    assert.ok(s.includes(opcao), opcao);
});

test('SRV-A1-004 Dockerfile.pacote: npm ci sem atalhos de node_modules/.bin, nada de npx, e a montagem falha se sobrar um link', () => {
  const s = codigo('Dockerfile.pacote');
  assert.match(s, /npm ci --omit=dev [^\n]*--no-bin-links/);
  assert.ok(!/\bnpx\b/.test(s), 'sem npx (ele usaria os atalhos de .bin)');
  assert.match(s, /node node_modules\/prisma\/build\/index\.js generate/);
  assert.match(s, /test -z "\$\(find \/app -type l -print -quit\)"/);
  // Nada no ar usa os atalhos: o systemd chama o node direto e a migração chama o Prisma pelo arquivo.
  assert.match(texto('preparar-servidor.sh'), /ExecStart=\/usr\/bin\/node [^\n]*src\/server\/index\.js/);
  assert.match(texto('instalar.sh'), /node --env-file="\$TRABALHO\/app\.env" scripts\/db-migrate\.js/);
  assert.match(readFileSync(resolve(PASTA, '..', '..', 'scripts', 'db-migrate.js'), 'utf8'), /node_modules\/prisma\/build\/index\.js/);
  for (const nome of readdirSync(PASTA).filter((n) => n.endsWith('.sh'))) {
    assert.ok(!/\bnpx\b|node_modules\/\.bin/.test(codigo(nome)), `${nome} não usa npx nem node_modules/.bin`);
  }
});
