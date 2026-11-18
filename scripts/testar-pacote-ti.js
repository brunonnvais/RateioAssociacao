// Prova do pacote da homologação numa "máquina limpa" simulada (E7), seguindo os passos do roteiro de subida
// (docs/homologacao/roteiro-de-subida.md): copia o pacote para uma pasta temporária (como o TI recebe), confere o SHA-256 das
// imagens (passo 1), carrega as imagens SÓ dos arquivos do pacote (2), preenche o .env (3), sobe num projeto do Docker isolado
// (pulso-pacote-teste, volumes vazios) (4), pega a chave da cópia sem mostrá-la (5), faz a cópia e a restauração (6), cria os dois
// primeiros administradores e entra (7), troca o logo (8). Com --atualizar-de <pasta de um pacote mais antigo>, instala o
// antigo primeiro e ATUALIZA para o novo como no passo 9, conferindo que os dados ficam. No fim apaga só o que criou.
// E7.1: antes, confere que nenhum arquivo de texto do pacote tem CRLF e roda o apêndice Linux do roteiro num container Linux.
// E8.3: e simula 4 noites do agendador da cópia de segurança (uma cópia por noite, com o relógio atrasado ou adiantado).
// E9.1: e o passo 7.2 (--criar-usuario).
// E8.4: confere pelo log que o agendador em execução é o do pacote (na subida e, no passo 9, depois do reinício do roteiro).
// Uso: npm run pacote:testar [-- --atualizar-de dist/Pulso-homologacao-anterior] [--manter] [--porta 8643]
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { request } from 'node:https';
import { tmpdir } from 'node:os';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const pacote = join(root, 'dist', 'Pulso-homologacao');
const PROJECT = 'pulso-pacote-teste';
// A do pacote (8543); --porta usa outra, para um ambiente separado no servidor onde a homologação já ocupa a 8543 (roteiro de
// teste com dados reais, seção 3). O teste para se a porta estiver ocupada.
const portArg = process.argv.indexOf('--porta');
const PORT = portArg > 0 ? Number(process.argv[portArg + 1]) : 8543;
if (!Number.isInteger(PORT) || PORT < 1024 || PORT > 65535) throw new Error('Use --porta com um número de 1024 a 65535.');
const BASE = `https://localhost:${PORT}`;
const keep = process.argv.includes('--manter');
const fromArg = process.argv.indexOf('--atualizar-de');
const older = fromArg > 0 ? resolve(root, process.argv[fromArg + 1]) : null;
const ADMIN = 'admin.um@exemplo.com.br';

const step = (text) => console.log(`\n▶ ${text}`);
const ok = (text) => console.log(`  ✔ ${text}`);
const fail = (text) => {
  throw new Error(text);
};

for (const folder of [pacote, older].filter(Boolean)) {
  if (!existsSync(join(folder, 'docker-compose.homolog.yml'))) fail(`Pacote não encontrado em ${folder}: rode antes "npm run pacote:ti".`);
}

const busy = spawnSync('docker', ['ps', '--format', '{{.Names}} {{.Ports}}'], { encoding: 'utf8' }).stdout ?? '';
if (busy.split('\n').some((line) => line.includes(`:${PORT}->`) && !line.startsWith(`${PROJECT}-`))) {
  fail(`A porta ${PORT} já está em uso por outro container: o teste não mexe nele. Libere a porta e rode de novo.`);
}

const work = mkdtempSync(join(tmpdir(), 'pulso-maquina-limpa-'));
const dir = join(work, 'Pulso-homologacao');
const copias = join(work, 'copias');
const compose = (args, options = {}) =>
  execFileSync('docker', ['compose', '-p', PROJECT, ...args], { cwd: dir, encoding: 'utf8', stdio: options.stdio ?? 'pipe' });
/** SQL de conferência dentro do container do banco (a senha do root vem do volume de segredos; nada aparece). */
const count = (table) =>
  Number(
    compose([
      'exec',
      '-T',
      'mysql',
      'sh',
      '-c',
      `mysql -uroot -p"$(cat /segredos/mysql_root_password)" -N -e "SELECT COUNT(*) FROM pulso_homolog.${table}" 2>/dev/null`,
    ]).trim(),
  );

/** Na cópia do pacote, a porta publicada passa a ser a do teste (o container continua na 8543). */
function publishPort() {
  const file = join(dir, 'docker-compose.homolog.yml');
  writeFileSync(file, readFileSync(file, 'utf8').replace("'8543:8543'", `'${PORT}:8543'`));
  const env = join(dir, '.env');
  if (existsSync(env))
    writeFileSync(
      env,
      `${readFileSync(env, 'utf8')
        .replace(/^PULSO_PORTA=.*$/m, '')
        .trimEnd()}\nPULSO_PORTA=${PORT}\n`,
    );
}

/** GET/POST no HTTPS do pacote (certificado autoassinado no teste: sem conferir a cadeia). */
function call(method, path, { body, cookie } = {}) {
  return new Promise((done, reject) => {
    const req = request(
      `${BASE}${path}`,
      {
        method,
        rejectUnauthorized: false,
        agent: false, // conexão nova a cada chamada: sem reaproveitar uma que o proxy já fechou depois de uma pausa longa
        headers: {
          origin: BASE,
          accept: 'application/json',
          ...(body ? { 'content-type': 'application/json' } : {}),
          ...(cookie ? { cookie } : {}),
        },
      },
      (res) => {
        let data = '';
        res.on('data', (chunk) => (data += chunk));
        res.on('end', () => done({ status: res.statusCode, headers: res.headers, body: data }));
      },
    );
    req.on('error', reject);
    req.setTimeout(10_000, () => req.destroy(new Error('tempo esgotado')));
    if (body) req.write(JSON.stringify(body));
    req.end();
  });
}

async function waitUp(seconds, version = null) {
  for (let i = 0; i < seconds; i += 2) {
    try {
      const res = await call('GET', '/api/ambiente');
      if (res.status === 200) {
        const body = JSON.parse(res.body);
        if (!version || body.versao === version) return body;
      }
    } catch {
      // ainda subindo
    }

    await new Promise((done) => setTimeout(done, 2000));
  }

  return null;
}

/** Passos 1 e 2: confere o SHA-256 das imagens e carrega as duas. */
function checkAndLoad(folder) {
  const sums = join(folder, 'SHA256SUMS.txt');
  if (existsSync(sums)) {
    for (const line of readFileSync(sums, 'utf8').split(/\r?\n/).filter(Boolean)) {
      const [hash, file] = line.split(/\s+/);
      const actual = createHash('sha256')
        .update(readFileSync(join(folder, file)))
        .digest('hex')
        .toUpperCase();
      if (actual !== hash) fail(`SHA-256 diferente em ${file}: o arquivo chegou com defeito.`);
    }

    ok('passo 1: SHA-256 das imagens confere com o SHA256SUMS.txt');
  } else {
    ok('passo 1: pacote antigo sem SHA256SUMS.txt (só a partir da E7)');
  }

  for (const image of readdirSync(join(folder, 'imagens'))) {
    const loaded = execFileSync('docker', ['load', '-i', join(folder, 'imagens', image)], { encoding: 'utf8' }).trim();
    ok(`passo 2: ${image}: ${loaded.split('\n').at(-1)}`);
  }
}

// E7.1: os arquivos de texto do pacote (compose, .env, .sh, SHA256SUMS, VERSAO, LEIA-ME, roteiro) são lidos pelo shell, pelo
// Docker e pelo sha256sum no Linux, que não aceitam CRLF. Só as imagens e o guia em Word são binários.
const BINARY = /\.(tar|docx|png|jpe?g|pem)$/i;
const listAll = (folder) =>
  readdirSync(folder, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? listAll(join(folder, entry.name)) : [join(folder, entry.name)],
  );

/** Nenhum arquivo de texto do pacote com CRLF (nem um CR solto). */
function checkLineEndings(folder) {
  const texts = listAll(folder).filter((file) => !BINARY.test(file));
  const crlf = texts.filter((file) => readFileSync(file).includes(13)).map((file) => relative(folder, file));
  if (texts.length < 8) fail(`Poucos arquivos de texto no pacote (${texts.length}): o pacote está incompleto.`);
  if (crlf.length) fail(`Arquivo de texto com CRLF no pacote (o Linux não aceita): ${crlf.join(', ')}`);
  ok(`fim de linha: os ${texts.length} arquivos de texto do pacote estão com LF (${texts.map((f) => relative(folder, f)).join(', ')})`);
}

// E8.1: o sistema se chama Pulso; o nome antigo num arquivo ou pasta do pacote (como a antiga imagem do app) é sobra do
// renome. O rateio como função fica no texto.
const listNames = (folder) =>
  readdirSync(folder, { withFileTypes: true }).flatMap((entry) => [
    join(folder, entry.name),
    ...(entry.isDirectory() ? listNames(join(folder, entry.name)) : []),
  ]);

/** Nenhum arquivo ou pasta do pacote, nem nome citado no SHA256SUMS.txt, com o nome antigo. */
function checkNames(folder) {
  const names = listNames(folder).map((file) => relative(folder, file));
  const sums = existsSync(join(folder, 'SHA256SUMS.txt')) ? readFileSync(join(folder, 'SHA256SUMS.txt'), 'utf8') : '';
  const listed = sums
    .split('\n')
    .map((line) => line.split(/\s+/)[1])
    .filter(Boolean);
  const old = [...names, ...listed].filter((name) => /rateio/i.test(name));
  if (old.length) fail(`Nome antigo no pacote (o sistema se chama Pulso): ${[...new Set(old)].join(', ')}`);
  ok(`nomes: nenhum dos ${names.length} arquivos e pastas do pacote (nem o SHA256SUMS.txt) tem o nome antigo`);
}

/** O comando entre crases de uma linha do apêndice Linux do roteiro que vai no pacote (o teste roda o que o TI lê). */
function appendixCommand(roteiro, pattern) {
  const appendix = roteiro.slice(roteiro.indexOf('## Apêndice: Linux'));
  const command = pattern.exec(appendix)?.[1];
  if (!command) fail(`O apêndice Linux do roteiro não tem o comando esperado (${pattern}).`);
  return command;
}

/**
 * Caminho do Linux (apêndice do roteiro): num container Linux (a imagem do app, Debian, como root), na pasta de exemplo do
 * roteiro (/opt/pulso/Pulso-homologacao), roda os comandos do apêndice como estão escritos — conferir as imagens (1),
 * copiar o .env (3), proteger a pasta dos primeiros administradores (7), atualizar (9) e procurar CRLF. Os comandos do Docker
 * (carregar, subir, rodar os serviços) são os mesmos do Windows e já rodam no motor Linux do Docker nos outros passos. Ficam de
 * fora o "nano" (editor) e o "systemctl" (serviço da máquina).
 */
function linuxAppendix(folder) {
  const roteiro = readFileSync(join(folder, 'roteiro-de-subida.md'), 'utf8');
  const check = appendixCommand(roteiro, /\| 1\. [^|]*\| `([^`]+)`/);
  const env = appendixCommand(roteiro, /\| 3\. [^|]*\| `([^`]+)`/);
  const protect = appendixCommand(roteiro, /\| 7\. [^|]*\| Antes: `([^`]+)`/).replaceAll('sudo ', ''); // o container já é root
  const update = appendixCommand(roteiro, /\| 9\. [^|]*\|[^`]*`([^`]+)`/);
  const crlf = appendixCommand(roteiro, /confira com `([^`]+)`/);
  const image = `pulso-homolog:${readFileSync(join(folder, 'VERSAO.txt'), 'utf8').trim()}`;
  // Cada conferência é um comando próprio: o "set -e" do bash não para num teste que falha dentro de "a && b" nem num "!".
  const script = [
    'set -euo pipefail',
    'need() { if ! "$@"; then echo "FALHOU: $*"; exit 1; fi; }',
    'I=/opt/pulso/Pulso-homologacao; N=/tmp/pacote-novo',
    'mkdir -p /opt/pulso; cp -a /pacote "$I"; cd "$I"',
    `out=$(${check}); echo "$out"`,
    `need [ "$(echo "$out" | grep -c ': OK$')" = 2 ]`,
    'echo "LINUX ✔ passo 1: sha256sum -c confere as duas imagens"',
    env,
    'need [ "$(sha256sum < .env)" = "$(sha256sum < .env.homolog.exemplo)" ]',
    'echo "LINUX ✔ passo 3: .env copiado do modelo"',
    protect,
    'need [ "$(stat -c "%u:%g %a" primeiro-acesso)" = "1000:1000 700" ]',
    'need setpriv --reuid=1000 --regid=1000 --clear-groups touch primeiro-acesso/admin-um.txt',
    'if setpriv --reuid=1001 --regid=1001 --clear-groups ls primeiro-acesso >/dev/null 2>&1; then echo "FALHOU: outro usuário lê"; exit 1; fi',
    'echo "LINUX ✔ passo 7: primeiro-acesso é do usuário 1000 (o do sistema), que grava; outro usuário não lê"',
    // a instalação já em uso: .env preenchido, certificado e logo da empresa; o pacote novo: outra versão e um arquivo novo
    'echo "PULSO_ENDERECO=https://pulso-homolog:8543" >> .env; env_before=$(sha256sum < .env)',
    'echo cert > certificado/cert.pem; echo logo > logo/logo-empresa.png; logo_before=$(sha256sum < logo/LEIA-ME.txt)',
    'cp -a /pacote "$N"; echo nova-versao > "$N/VERSAO.txt"; echo novo > "$N/arquivo-novo.txt"',
    'echo "outro texto" > "$N/logo/LEIA-ME.txt"; echo "outro texto" > "$N/primeiro-acesso/LEIA-ME.txt"',
    `(cd "$N"; ${update})`,
    'need [ "$(cat VERSAO.txt)" = nova-versao ]',
    'need [ -f arquivo-novo.txt ]',
    'need [ "$(sha256sum < .env)" = "$env_before" ]',
    'need [ -f certificado/cert.pem ]',
    'need [ -f logo/logo-empresa.png ]',
    'need [ "$(sha256sum < logo/LEIA-ME.txt)" = "$logo_before" ]',
    'need [ -f primeiro-acesso/admin-um.txt ]',
    'need [ "$(stat -c "%u:%g %a" primeiro-acesso)" = "1000:1000 700" ]',
    'echo "LINUX ✔ passo 9: entrou o pacote novo (versão e arquivo novo); .env, certificado, logo e primeiro-acesso ficaram"',
    `found=$(${crlf} || true)`,
    'if [ -n "$found" ]; then echo "FALHOU: CRLF em $found"; exit 1; fi',
    'echo "LINUX ✔ fim de linha: grep -rlI não acha CR em nenhum arquivo"',
  ].join('\n');
  const result = spawnSync(
    'docker',
    ['run', '--rm', '--user', '0', '--network', 'none', '-v', `${folder}:/pacote:ro`, '--entrypoint', 'bash', image, '-c', script],
    { encoding: 'utf8' },
  );
  for (const line of result.stdout.split('\n').filter((l) => l.startsWith('LINUX ✔'))) ok(line.slice(8));
  if (result.status !== 0) fail(`Caminho do Linux falhou:\n${result.stdout}${result.stderr}`);
  ok(`apêndice Linux: os comandos do roteiro rodaram em ${image.split(':')[0]} (Debian), na pasta /opt/pulso/Pulso-homologacao`);
}

/**
 * E8.3: o agendador da cópia do PACOTE faz uma cópia por noite com o relógio do container atrasado, adiantado ou exato
 * (tests/pacote/agendador-copia.sh), na imagem do serviço copia-seguranca do pacote, sem rede.
 */
function schedulerTest(folder) {
  const composeFile = readFileSync(join(folder, 'docker-compose.homolog.yml'), 'utf8');
  const image = /\n {2}copia-seguranca:\s*\n\s+image: (\S+)/.exec(composeFile)?.[1];
  if (!image) fail('O compose do pacote não tem a imagem do serviço copia-seguranca.');
  const result = spawnSync(
    'docker',
    [
      ...['run', '--rm', '--user', '0', '--network', 'none'],
      ...['-v', `${join(folder, 'backup')}:/backup:ro`, '-v', `${join(root, 'tests', 'pacote')}:/teste:ro`],
      ...['--entrypoint', 'bash', image, '/teste/agendador-copia.sh'],
    ],
    { encoding: 'utf8' },
  );
  if (result.error) fail(`Agendador da cópia: o docker não rodou (${result.error.message}).`);
  for (const line of (result.stdout ?? '').split('\n').filter((l) => l.startsWith('AGENDADOR ✔'))) ok(line.slice(12));
  if (result.status !== 0) fail(`Agendador da cópia:\n${result.stdout ?? ''}${result.stderr ?? ''}`);
}

/** E8.4: o resumo (12 caracteres do SHA-256) do script de cópia de um pacote, o mesmo que o agendador imprime ao começar. */
const schedulerDigest = (folder) =>
  createHash('sha256')
    .update(readFileSync(join(folder, 'backup', 'copia-seguranca.sh')))
    .digest('hex')
    .slice(0, 12);

/**
 * O agendador em execução, pelo log: quantas partidas ("Cópia de segurança diária…") o serviço já fez e o resumo da última
 * (null se ela não imprime o resumo: versão anterior à E8.4).
 */
function runningScheduler() {
  const starts = compose(['logs', '--no-log-prefix', 'copia-seguranca'])
    .split('\n')
    .filter((line) => line.startsWith('Cópia de segurança diária'));
  return { starts: starts.length, digest: /Agendador ([0-9a-f]{12})\./.exec(starts.at(-1) ?? '')?.[1] ?? null };
}

/**
 * E8.4: o agendador em execução é o do script do pacote e partiu DEPOIS de `after` partidas (espera até 30 s pela linha do
 * log). Com o mesmo script nas duas versões, só a partida nova prova que o reinício aconteceu (revisão da E8.4).
 */
async function checkRunningScheduler(folder, label, after = 0) {
  const expected = schedulerDigest(folder);
  let running = { starts: 0, digest: null };
  const good = () => running.starts > after && running.digest === expected;
  for (let tries = 0; tries < 30 && !good(); tries += 1) {
    running = runningScheduler();
    if (!good()) await new Promise((done) => setTimeout(done, 1000));
  }

  if (running.starts <= after) fail(`${label}: o serviço de cópia não partiu de novo (${running.starts} partida(s) no log).`);
  if (running.digest !== expected) {
    fail(
      `${label}: o agendador de cópia em execução (${running.digest ?? 'sem resumo: versão anterior'}) não é o do pacote (${expected}).`,
    );
  }

  ok(`${label}: o agendador de cópia em execução é o do pacote (${expected}), partida nº ${running.starts} do serviço`);
}

/** E8.4: o comando de reinício do serviço de cópia, como o passo 9 do roteiro do pacote o escreve (o teste roda o que o TI lê). */
function restartCommand(folder) {
  const roteiro = readFileSync(join(folder, 'roteiro-de-subida.md'), 'utf8');
  const command = /\n\d+\. Reinicie o serviço de cópia:\s*```powershell\s*\n\s*docker compose ([^\n]+)\n/.exec(roteiro)?.[1];
  if (!command) fail('O passo 9 do roteiro do pacote não manda reiniciar o serviço de cópia.');
  const args = command.trim().split(/\s+/);
  // só o reinício do serviço de cópia roda aqui: um erro de digitação no roteiro (ex.: "down -v") não é executado
  if (args.join(' ') !== 'restart copia-seguranca')
    fail(`O passo 9 do roteiro manda "docker compose ${args.join(' ')}" para o serviço de cópia.`);
  return args;
}

async function up(version = null) {
  compose(['up', '-d'], { stdio: 'inherit' });
  const ambiente = await waitUp(240, version);
  if (!ambiente) fail('O sistema não respondeu em 4 minutos (veja: docker compose -p pulso-pacote-teste logs app).');
  if (ambiente.ambiente !== 'homologacao' || ambiente.faixa !== 'HOMOLOGAÇÃO') fail(`Ambiente errado: ${JSON.stringify(ambiente)}`);
  ok(`passo 4: HTTPS em ${BASE}: faixa ${ambiente.faixa}, versão ${ambiente.versao}`);
  return ambiente;
}

/** Revisão da E7, M5: no app (versão nova), só a conta do app e a assinatura da sessão; nada da conta de DDL nem do root. */
function checkAppSecrets() {
  if (!readFileSync(join(dir, 'docker-compose.homolog.yml'), 'utf8').includes('segredos-app')) return; // pacote antigo
  const seen = compose(['exec', '-T', 'app', 'ls', '/segredos']).trim().split(/\s+/).sort().join(' ');
  if (seen !== 'db_password jwt_secret') fail(`O app vê segredos demais: ${seen}`);
  ok('o app só recebe db_password e jwt_secret (sem a conta de DDL nem o root)');
}

async function loginAdmin() {
  const sheet = readFileSync(join(dir, 'primeiro-acesso', 'admin-um.txt'), 'utf8');
  const temporary = /Senha provisória[^:]*: (\S+)/.exec(sheet)?.[1];
  if (!temporary) fail('O arquivo do primeiro administrador não tem a senha provisória.');
  const login = await call('POST', '/api/login', { body: { login: ADMIN, password: temporary } });
  if (login.status !== 204) fail(`Login do primeiro administrador: ${login.status}`);
  const cookie = String(login.headers['set-cookie']?.[0] ?? '').split(';')[0];
  const who = JSON.parse((await call('GET', '/api/usuarios/me', { cookie })).body);
  if (who.login !== ADMIN || !who.trocaDeSenha) fail(`Sessão do administrador: ${JSON.stringify(who)}`);
}

/**
 * E9.0.1 (DA-79): o comando do roteiro (7.1) — simula sem gravar, depois recupera de verdade: a senha anterior deixa de
 * valer, a nova (do arquivo) entra com troca obrigatória, o aviso aparece em /api/usuarios/me e um arquivo existente é recusado.
 */
async function recoveryStep() {
  const file = 'recuperacao-teste.txt';
  const recover = (extra = []) =>
    compose(['run', '--rm', '--no-deps', 'primeiro-acesso', '--recuperar', ADMIN, '--arquivo', `/saida/${file}`, ...extra]);
  const users = count('users');
  const simulated = recover();
  if (!simulated.includes('SIMULAÇÃO') || existsSync(join(dir, 'primeiro-acesso', file))) fail(`A simulação gravou algo: ${simulated}`);
  ok('passo 7.1: sem --confirmar só simula (nenhum arquivo criado)');

  const previous = /Senha provisória[^:]*: (\S+)/.exec(readFileSync(join(dir, 'primeiro-acesso', 'admin-um.txt'), 'utf8'))?.[1];
  const done = recover(['--confirmar']);
  if (!done.includes('Recuperada')) fail(`A recuperação não confirmou: ${done}`);
  const temporary = /Senha provisória[^:]*: (\S+)/.exec(readFileSync(join(dir, 'primeiro-acesso', file), 'utf8'))?.[1];
  if (!temporary) fail('O arquivo da recuperação não tem a senha provisória.');
  if ((await call('POST', '/api/login', { body: { login: ADMIN, password: previous } })).status !== 401) {
    fail('A senha anterior continuou valendo depois da recuperação.');
  }

  const login = await call('POST', '/api/login', { body: { login: ADMIN, password: temporary } });
  if (login.status !== 204) fail(`Login com a senha recuperada: ${login.status}`);
  const cookie = String(login.headers['set-cookie']?.[0] ?? '').split(';')[0];
  const who = JSON.parse((await call('GET', '/api/usuarios/me', { cookie })).body);
  if (!who.trocaDeSenha) fail('Depois da recuperação, a troca de senha deveria ser obrigatória.');
  if (!who.avisos?.some((notice) => notice.tipo === 'senha-recuperada' && notice.login === ADMIN)) fail('Sem o aviso de senha recuperada.');
  if (count('users') !== users) fail('A recuperação mudou o número de usuários.');
  ok('passo 7.1: com --confirmar, a senha anterior deixa de valer, a do arquivo entra com troca obrigatória e o aviso aparece');

  let refused = false;
  try {
    recover(['--confirmar']);
  } catch {
    refused = true;
  }

  if (!refused) fail('A recuperação sobrescreveu um arquivo que já existia.');
  ok('passo 7.1: um arquivo que já existe é recusado (nada é sobrescrito)');
}

/**
 * E9.1 (DA-80): o comando do roteiro (7.2) — cria um usuário (não administrador) sem a fila: simula sem gravar; recusa o
 * ADMIN; com --confirmar, a pessoa entra com a senha do arquivo (troca obrigatória) e cada administrador vê o aviso.
 */
async function createUserStep() {
  const file = 'pessoa-teste.txt';
  const person = 'pessoa.teste@exemplo.com.br';
  const create = (groups, extra = []) =>
    compose([
      'run',
      '--rm',
      '--no-deps',
      'primeiro-acesso',
      '--criar-usuario',
      person,
      '--nome',
      'Pessoa Teste',
      '--perfis',
      groups,
      '--arquivo',
      `/saida/${file}`,
      ...extra,
    ]);
  const users = count('users');
  const simulated = create('OPERADOR,DIRETORIA');
  if (!simulated.includes('SIMULAÇÃO') || existsSync(join(dir, 'primeiro-acesso', file)) || count('users') !== users) {
    fail(`A simulação da criação gravou algo: ${simulated}`);
  }

  ok('passo 7.2: sem --confirmar só simula (nenhum usuário nem arquivo criado)');
  let refused = false;
  try {
    create('ADMIN', ['--confirmar']);
  } catch {
    refused = true;
  }

  if (!refused || count('users') !== users) fail('A criação de um ADMIN pelo comando não foi recusada.');
  ok('passo 7.2: o perfil ADMIN é recusado (administrador só pela tela)');

  const done = create('OPERADOR,DIRETORIA', ['--confirmar']);
  if (!done.includes('Criado:') || !done.includes('Vence em')) fail(`A criação não confirmou: ${done}`);
  if (count('users') !== users + 1) fail('A criação não acrescentou um usuário.');
  const temporary = /Senha provisória[^:]*: (\S+)/.exec(readFileSync(join(dir, 'primeiro-acesso', file), 'utf8'))?.[1];
  if (!temporary) fail('O arquivo da criação não tem a senha provisória.');
  const login = await call('POST', '/api/login', { body: { login: person, password: temporary } });
  if (login.status !== 204) fail(`Login da pessoa criada pelo comando: ${login.status}`);
  const cookie = String(login.headers['set-cookie']?.[0] ?? '').split(';')[0];
  const who = JSON.parse((await call('GET', '/api/usuarios/me', { cookie })).body);
  if (!who.trocaDeSenha) fail('A pessoa criada pelo comando deveria trocar a senha no 1º acesso.');
  const adminPassword = /Senha provisória[^:]*: (\S+)/.exec(
    readFileSync(join(dir, 'primeiro-acesso', 'recuperacao-teste.txt'), 'utf8'),
  )?.[1];
  const admin = await call('POST', '/api/login', { body: { login: ADMIN, password: adminPassword } });
  const adminCookie = String(admin.headers['set-cookie']?.[0] ?? '').split(';')[0];
  const adminView = JSON.parse((await call('GET', '/api/usuarios/me', { cookie: adminCookie })).body);
  if (!adminView.avisos?.some((notice) => notice.tipo === 'usuario-criado' && notice.login === person)) {
    fail('O administrador não recebeu o aviso "usuário criado pelo comando do servidor".');
  }

  ok('passo 7.2: com --confirmar, a pessoa entra com a senha do arquivo (troca obrigatória) e o administrador vê o aviso');
}

function backupAndRestore(label) {
  const before = existsSync(copias) ? readdirSync(copias).length : 0;
  compose(['run', '--rm', 'copia-agora'], { stdio: 'inherit' });
  if (readdirSync(copias).length <= before) fail('A cópia não gerou arquivo na pasta.');
  ok(`${label}: cópia cifrada gerada (${readdirSync(copias).length} na pasta)`);
  compose(['run', '--rm', 'testar-restauracao'], { stdio: 'inherit' });
  ok(`${label}: restauração testada (o comando terminou sem erro)`);
}

let passed = false;
try {
  step('Fim de linha dos arquivos de texto do pacote (o TI pode instalar no Linux)');
  checkLineEndings(pacote);
  checkNames(pacote);

  const first = older ?? pacote;
  step(`Instalação${older ? ' da versão ANTERIOR (para atualizar depois)' : ''}: ${first}`);
  cpSync(first, dir, { recursive: true });
  publishPort();
  mkdirSync(copias);
  checkAndLoad(dir);
  if (!older) {
    step('Caminho do Linux: os comandos do apêndice do roteiro, num container Linux');
    linuxAppendix(pacote);
    step(
      'Agendador da cópia de segurança: uma cópia por noite (relógio atrasado, adiantado, exato, subida na hora, 23:59 com atraso, suspensão longa)',
    );
    schedulerTest(pacote);
  }
  const env = readFileSync(join(dir, '.env.homolog.exemplo'), 'utf8')
    .replace(/^PULSO_ENDERECO=.*$/m, `PULSO_ENDERECO=${BASE}`)
    .replace(/^PULSO_BACKUP_PASTA=.*$/m, `PULSO_BACKUP_PASTA=${copias}`); // como o roteiro manda (ex.: D:\copias\pulso)
  writeFileSync(join(dir, '.env'), env);
  publishPort();
  ok('passo 3: .env com PULSO_ENDERECO e PULSO_BACKUP_PASTA (sem nenhuma senha)');
  const installed = await up();
  const logs = compose(['logs']);
  if (!/migrations? (have been )?successfully applied|No pending migrations/i.test(logs)) fail('As migrações não aparecem no log.');
  ok('passo 4: migrações aplicadas na subida (log)');
  if (!older) await checkRunningScheduler(dir, 'passo 4');
  checkAppSecrets();
  const home = await call('GET', '/');
  if (home.status !== 200 || !home.body.includes('Pulso')) fail(`Página inicial: ${home.status}`);
  const me = await call('GET', '/api/usuarios/me');
  if (me.status !== 401) fail(`/api/usuarios/me sem login deveria dar 401, deu ${me.status}`);
  if (!String(me.headers['strict-transport-security'] ?? '').includes('max-age')) fail('Sem HSTS no HTTPS.');
  ok('passo 4: página inicial 200, /api/usuarios/me sem login 401, HSTS presente');

  step('Passo 5: chave da cópia de segurança (só conferida, nunca mostrada)');
  const key = compose(['run', '--rm', 'chave-da-copia']).trim().split('\n').at(-1).trim();
  if (!/^[A-Za-z0-9_-]{40,}$/.test(key)) fail('A chave da cópia não veio.');
  ok(`a chave veio (${key.length} caracteres), para o cofre da empresa`);

  step('Passo 6: cópia e restauração antes de qualquer dado real');
  backupAndRestore('passo 6');

  step('Passo 7: os dois primeiros administradores');
  compose(
    [
      ...['run', '--rm', 'primeiro-acesso'],
      ...['--email', ADMIN, '--perfis', 'ADMIN', '--arquivo', '/saida/admin-um.txt'],
      ...['--email', 'admin.dois@exemplo.com.br', '--perfis', 'ADMIN', '--arquivo', '/saida/admin-dois.txt'],
    ],
    { stdio: 'inherit' },
  );
  await loginAdmin();
  ok('login com a senha provisória e troca obrigatória no 1º acesso');

  if (older) {
    step('Passo 9: atualizar para a versão nova, sem perder dados');
    const users = count('users');
    const audit = count('audit_entries');
    ok(`antes: ${users} usuários e ${audit} registros na trilha (versão ${installed.versao})`);
    backupAndRestore('passo 9.1 (cópia antes de atualizar)');
    checkAndLoad(pacote);
    step('Caminho do Linux do pacote novo: os comandos do apêndice do roteiro, num container Linux');
    linuxAppendix(pacote);
    step('Agendador da cópia de segurança do pacote novo');
    schedulerTest(pacote);
    const keep = new Set(['.env', 'certificado', 'primeiro-acesso', ...(existsSync(join(dir, 'logo')) ? ['logo'] : [])]);
    for (const name of readdirSync(pacote).filter((n) => !keep.has(n))) {
      rmSync(join(dir, name), { recursive: true, force: true });
      cpSync(join(pacote, name), join(dir, name), { recursive: true });
    }

    publishPort();
    ok(`passo 9.4: copiado tudo do pacote novo, menos ${[...keep].join(', ')}`);
    const version = readFileSync(join(pacote, 'VERSAO.txt'), 'utf8')
      .trim()
      .replace(/[^A-Za-z0-9._-]/g, '-');
    await up(version);
    const before = runningScheduler();
    ok(
      before.digest === schedulerDigest(dir)
        ? `passo 9.6: depois do up -d, o resumo do agendador em execução já é o do pacote (o script não mudou ou o compose recriou o serviço; ${before.starts} partida(s))`
        : `passo 9.6: depois do up -d, o agendador de cópia em execução ainda é o da versão anterior (${before.digest ?? 'sem resumo'})`,
    );
    const restart = restartCommand(dir);
    compose(restart, { stdio: 'inherit' });
    await checkRunningScheduler(dir, `passo 9.7 (docker compose ${restart.join(' ')})`, before.starts);
    if (version === installed.versao) fail('A versão não mudou: o pacote novo é o mesmo do antigo.');
    if (count('users') !== users) fail('O número de usuários mudou na atualização.');
    if (count('audit_entries') < audit) fail('A trilha perdeu registros na atualização.');
    checkAppSecrets();
    await loginAdmin();
    ok(`depois: versão ${version}; os mesmos ${users} usuários, a trilha inteira e o administrador entra como antes`);
  }

  step('Passo 7.1: recuperar a senha de um administrador pelo comando (E9.0.1, DA-79)');
  await recoveryStep();

  step('Passo 7.2: criar um usuário pelo comando do servidor (E9.1, DA-80)');
  await createUserStep();

  step('Passo 8: logo dos documentos trocado pelo .env');
  copyFileSync(join(root, 'src', 'server', 'assets', 'logo-documentos.png'), join(dir, 'logo', 'logo-teste.png'));
  writeFileSync(
    join(dir, '.env'),
    `${readFileSync(join(dir, '.env'), 'utf8')
      .replace(/^PULSO_LOGO_ARQUIVO=.*$/m, '')
      .trimEnd()}\nPULSO_LOGO_ARQUIVO=logo-teste.png\n`,
  );
  await up();
  const logo = compose(['exec', '-T', 'app', 'printenv', 'PULSO_LOGO_DOCUMENTOS']).trim();
  if (logo !== '/logo/logo-teste.png') fail(`PULSO_LOGO_DOCUMENTOS no app: "${logo}"`);
  ok('o app subiu com o logo da pasta "logo" (PULSO_LOGO_DOCUMENTOS=/logo/logo-teste.png)');

  step('Cópia e restauração na versão final');
  backupAndRestore('fim');

  passed = true;
  console.log(`\n✅ O roteiro de subida passou do passo 1 ao ${older ? '9' : '8'}${older ? ', com a atualização' : ''}.`);
} catch (error) {
  console.error(`\n❌ ${error.message}`);
  try {
    console.error(compose(['logs', '--tail', '60']));
  } catch {
    // sem logs
  }
} finally {
  if (keep) {
    console.log(
      `\nMantido para olhar: ${dir}\nPara apagar: docker compose -p ${PROJECT} down -v --remove-orphans (na pasta) e apague a pasta.`,
    );
  } else {
    step('Limpeza: só o que o teste criou');
    try {
      compose(['down', '-v', '--remove-orphans'], { stdio: 'inherit' });
    } catch {
      // nada de pé
    }

    rmSync(work, { recursive: true, force: true }); // inclui as senhas provisórias de teste e as cópias
    ok('containers, volumes e rede do projeto de teste removidos; pasta temporária apagada');
  }
}

process.exit(passed ? 0 : 1);
