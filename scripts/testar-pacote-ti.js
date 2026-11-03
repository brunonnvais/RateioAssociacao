// Prova do pacote da homologação numa "máquina limpa" simulada (E7, bloco 1): copia dist/Rateio-homologacao/ para uma pasta
// temporária (como o TI recebe), carrega as imagens SÓ dos arquivos do pacote, sobe tudo num projeto do Docker isolado
// (ra-pacote-teste, volumes vazios) e confere a subida, as migrações, os dois primeiros administradores, o login, a cópia de
// segurança e o teste de restauração. No fim apaga o que criou (containers, volumes e rede do projeto de teste, e a pasta):
// não toca em nenhum outro container. A máquina limpa de verdade é a do TI (docs/homologacao/roteiro-de-subida.md).
// Uso: npm run pacote:testar (depois de npm run pacote:ti) · --manter deixa tudo de pé para olhar (e mostra como apagar).
import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { request } from 'node:https';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const pacote = join(root, 'dist', 'Rateio-homologacao');
const PROJECT = 'ra-pacote-teste';
const PORT = 8543; // a do pacote (o compose publica 8543); o teste para se ela estiver ocupada
const BASE = `https://localhost:${PORT}`;
const keep = process.argv.includes('--manter');

const step = (text) => console.log(`\n▶ ${text}`);
const ok = (text) => console.log(`  ✔ ${text}`);
const fail = (text) => {
  throw new Error(text);
};

if (!existsSync(join(pacote, 'docker-compose.homolog.yml'))) fail('Pacote não encontrado: rode antes "npm run pacote:ti".');
const busy = spawnSync('docker', ['ps', '--format', '{{.Names}} {{.Ports}}'], { encoding: 'utf8' }).stdout ?? '';
if (busy.split('\n').some((line) => line.includes(`:${PORT}->`) && !line.startsWith(`${PROJECT}-`))) {
  fail(`A porta ${PORT} já está em uso por outro container: o teste não mexe nele. Libere a porta e rode de novo.`);
}

const work = mkdtempSync(join(tmpdir(), 'ra-maquina-limpa-'));
const dir = join(work, 'Rateio-homologacao');
const compose = (args, options = {}) =>
  execFileSync('docker', ['compose', '-p', PROJECT, ...args], { cwd: dir, encoding: 'utf8', stdio: options.stdio ?? 'pipe' });

/** GET/POST no HTTPS do pacote (certificado autoassinado no teste: sem conferir a cadeia). */
function call(method, path, { body, cookie } = {}) {
  return new Promise((resolve, reject) => {
    const req = request(
      `${BASE}${path}`,
      {
        method,
        rejectUnauthorized: false,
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
        res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: data }));
      },
    );
    req.on('error', reject);
    req.setTimeout(10_000, () => req.destroy(new Error('tempo esgotado')));
    if (body) req.write(JSON.stringify(body));
    req.end();
  });
}

async function waitUp(seconds) {
  for (let i = 0; i < seconds; i += 2) {
    try {
      const res = await call('GET', '/api/ambiente');
      if (res.status === 200) return JSON.parse(res.body);
    } catch {
      // ainda subindo
    }

    await new Promise((resolve) => setTimeout(resolve, 2000));
  }

  return null;
}

let passed = false;
try {
  step('Pasta do TI: cópia do pacote, .env preenchido como no roteiro');
  cpSync(pacote, dir, { recursive: true });
  const copias = join(work, 'copias');
  mkdirSync(copias);
  const env = readFileSync(join(dir, '.env.homolog.exemplo'), 'utf8')
    .replace(/^RA_ENDERECO=.*$/m, `RA_ENDERECO=${BASE}`)
    .replace(/^RA_BACKUP_PASTA=.*$/m, `RA_BACKUP_PASTA=${copias.replace(/\\/g, '/')}`);
  writeFileSync(join(dir, '.env'), env);
  ok(`pasta ${dir}`);

  step('Imagens carregadas só dos arquivos do pacote');
  for (const image of readdirSync(join(dir, 'imagens'))) {
    const loaded = execFileSync('docker', ['load', '-i', join(dir, 'imagens', image)], { encoding: 'utf8' }).trim();
    ok(`${image}: ${loaded.split('\n').at(-1)}`);
  }

  step('docker compose up -d (volumes vazios, projeto isolado)');
  compose(['up', '-d'], { stdio: 'inherit' });
  const ambiente = await waitUp(240);
  if (!ambiente) fail('O sistema não respondeu em 4 minutos (veja: docker compose -p ra-pacote-teste logs app).');
  if (ambiente.ambiente !== 'homologacao' || ambiente.faixa !== 'HOMOLOGAÇÃO') fail(`Ambiente errado: ${JSON.stringify(ambiente)}`);
  ok(`HTTPS em ${BASE}: ambiente ${ambiente.ambiente}, versão ${ambiente.versao}`);
  const logs = compose(['logs', 'app']);
  if (!/migrations? (have been )?successfully applied|No pending migrations/i.test(logs)) fail('As migrações não aparecem no log do app.');
  ok('migrações aplicadas na subida (log do app)');

  step('Respostas básicas');
  const home = await call('GET', '/');
  if (home.status !== 200 || !home.body.includes('Rateio da Associação')) fail(`Página inicial: ${home.status}`);
  ok('página inicial 200');
  const me = await call('GET', '/api/usuarios/me');
  if (me.status !== 401) fail(`/api/usuarios/me sem login deveria dar 401, deu ${me.status}`);
  ok('/api/usuarios/me sem login: 401');
  if (!String(me.headers['strict-transport-security'] ?? '').includes('max-age')) fail('Sem HSTS no HTTPS.');
  ok('cabeçalho HSTS presente');

  step('Dois primeiros administradores (o comando é nosso, não do TI)');
  compose(
    [
      'run',
      '--rm',
      'primeiro-acesso',
      '--email',
      'admin.um@exemplo.com.br',
      '--perfis',
      'ADMIN',
      '--arquivo',
      '/saida/admin-um.txt',
      '--email',
      'admin.dois@exemplo.com.br',
      '--perfis',
      'ADMIN',
      '--arquivo',
      '/saida/admin-dois.txt',
    ],
    { stdio: 'inherit' },
  );
  const sheet = readFileSync(join(dir, 'primeiro-acesso', 'admin-um.txt'), 'utf8');
  const temporary = /Senha provisória[^:]*: (\S+)/.exec(sheet)?.[1];
  if (!temporary) fail('O arquivo do primeiro administrador não tem a senha provisória.');
  const login = await call('POST', '/api/login', { body: { login: 'admin.um@exemplo.com.br', password: temporary } });
  if (login.status !== 204) fail(`Login do primeiro administrador: ${login.status}`);
  const cookie = String(login.headers['set-cookie']?.[0] ?? '').split(';')[0];
  const who = JSON.parse((await call('GET', '/api/usuarios/me', { cookie })).body);
  if (who.login !== 'admin.um@exemplo.com.br' || !who.trocaDeSenha) fail(`Sessão do administrador: ${JSON.stringify(who)}`);
  ok('login com a senha provisória e troca obrigatória no 1º acesso');

  step('Cópia de segurança cifrada e teste de restauração');
  compose(['run', '--rm', 'copia-agora'], { stdio: 'inherit' });
  const files = readdirSync(copias);
  if (files.length === 0) fail('A cópia não gerou arquivo na pasta.');
  ok(`cópia gerada: ${files.join(', ')}`);
  compose(['run', '--rm', 'testar-restauracao'], { stdio: 'inherit' });
  ok('restauração testada (o comando terminou sem erro)');

  passed = true;
  console.log('\n✅ O pacote subiu do zero e passou em todas as conferências.');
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
