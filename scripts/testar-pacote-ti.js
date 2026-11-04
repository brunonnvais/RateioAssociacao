// Prova do pacote da homologação numa "máquina limpa" simulada (E7), seguindo os passos do roteiro de subida
// (docs/homologacao/roteiro-de-subida.md): copia o pacote para uma pasta temporária (como o TI recebe), confere o SHA-256 das
// imagens (passo 1), carrega as imagens SÓ dos arquivos do pacote (2), preenche o .env (3), sobe num projeto do Docker isolado
// (ra-pacote-teste, volumes vazios) (4), pega a chave da cópia sem mostrá-la (5), faz a cópia e a restauração (6), cria os dois
// primeiros administradores e entra (7), troca o logo (8). Com --atualizar-de <pasta de um pacote mais antigo>, instala o
// antigo primeiro e ATUALIZA para o novo como no passo 9, conferindo que os dados ficam. No fim apaga só o que criou.
// Uso: npm run pacote:testar [-- --atualizar-de dist/Rateio-homologacao-anterior] [--manter] [--porta 8643]
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { request } from 'node:https';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const pacote = join(root, 'dist', 'Rateio-homologacao');
const PROJECT = 'ra-pacote-teste';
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

const work = mkdtempSync(join(tmpdir(), 'ra-maquina-limpa-'));
const dir = join(work, 'Rateio-homologacao');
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
      `mysql -uroot -p"$(cat /segredos/mysql_root_password)" -N -e "SELECT COUNT(*) FROM ra_homolog.${table}" 2>/dev/null`,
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
        .replace(/^RA_PORTA=.*$/m, '')
        .trimEnd()}\nRA_PORTA=${PORT}\n`,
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

async function up(version = null) {
  compose(['up', '-d'], { stdio: 'inherit' });
  const ambiente = await waitUp(240, version);
  if (!ambiente) fail('O sistema não respondeu em 4 minutos (veja: docker compose -p ra-pacote-teste logs app).');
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
  const first = older ?? pacote;
  step(`Instalação${older ? ' da versão ANTERIOR (para atualizar depois)' : ''}: ${first}`);
  cpSync(first, dir, { recursive: true });
  publishPort();
  mkdirSync(copias);
  checkAndLoad(dir);
  const env = readFileSync(join(dir, '.env.homolog.exemplo'), 'utf8')
    .replace(/^RA_ENDERECO=.*$/m, `RA_ENDERECO=${BASE}`)
    .replace(/^RA_BACKUP_PASTA=.*$/m, `RA_BACKUP_PASTA=${copias}`); // como o roteiro manda (ex.: D:\copias\rateio)
  writeFileSync(join(dir, '.env'), env);
  publishPort();
  ok('passo 3: .env com RA_ENDERECO e RA_BACKUP_PASTA (sem nenhuma senha)');
  const installed = await up();
  const logs = compose(['logs']);
  if (!/migrations? (have been )?successfully applied|No pending migrations/i.test(logs)) fail('As migrações não aparecem no log.');
  ok('passo 4: migrações aplicadas na subida (log)');
  checkAppSecrets();
  const home = await call('GET', '/');
  if (home.status !== 200 || !home.body.includes('Rateio da Associação')) fail(`Página inicial: ${home.status}`);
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
    if (version === installed.versao) fail('A versão não mudou: o pacote novo é o mesmo do antigo.');
    if (count('users') !== users) fail('O número de usuários mudou na atualização.');
    if (count('audit_entries') < audit) fail('A trilha perdeu registros na atualização.');
    checkAppSecrets();
    await loginAdmin();
    ok(`depois: versão ${version}; os mesmos ${users} usuários, a trilha inteira e o administrador entra como antes`);
  }

  step('Passo 8: logo dos documentos trocado pelo .env');
  copyFileSync(join(root, 'src', 'server', 'assets', 'logo-documentos.png'), join(dir, 'logo', 'logo-teste.png'));
  writeFileSync(
    join(dir, '.env'),
    `${readFileSync(join(dir, '.env'), 'utf8')
      .replace(/^RA_LOGO_ARQUIVO=.*$/m, '')
      .trimEnd()}\nRA_LOGO_ARQUIVO=logo-teste.png\n`,
  );
  await up();
  const logo = compose(['exec', '-T', 'app', 'printenv', 'RA_LOGO_DOCUMENTOS']).trim();
  if (logo !== '/logo/logo-teste.png') fail(`RA_LOGO_DOCUMENTOS no app: "${logo}"`);
  ok('o app subiu com o logo da pasta "logo" (RA_LOGO_DOCUMENTOS=/logo/logo-teste.png)');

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
