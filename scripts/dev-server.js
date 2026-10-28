// Servidor de desenvolvimento com recarga automática (npm run dev).
// Por que não `node --watch`: no Windows ele trata LEITURA de arquivo como alteração (atualização de acesso) — ler um
// estático, carregar sob demanda um módulo de node_modules ou outro processo abrir um arquivo reiniciava o servidor no meio
// de requisições. Aqui só reinicia quando a data de MODIFICAÇÃO de um arquivo .js de src/server muda de fato.
// Arquivos de src/web são lidos a cada requisição: não precisam de reinício (basta recarregar o navegador). Exceção:
// src/web/js/routes.js, importado pelo servidor (decide 200/404 das páginas) — também reinicia.
// Log: tudo o que o servidor escreve (e por que ele saiu: código ou sinal) vai também para logs/dev-server-AAAA-MM-DD.log
// (pasta fora do Git), para descobrir a causa quando o servidor cai sem mensagem na tela (docs/servidor-de-desenvolvimento.md).
import { spawn } from 'node:child_process';
import { appendFileSync, mkdirSync, readdirSync, statSync, watch } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const watched = join(root, 'src', 'server');
const sharedRoutes = join(root, 'src', 'web', 'js', 'routes.js');
const logDir = join(root, 'logs');
mkdirSync(logDir, { recursive: true });
const logFile = () => join(logDir, `dev-server-${new Date().toISOString().slice(0, 10)}.log`);
/** Escreve no arquivo de log do dia; falha de escrita nunca derruba o servidor. */
const toFile = (text) => {
  try {
    appendFileSync(logFile(), text);
  } catch {
    // sem log em arquivo: a saída continua na tela
  }
};
/** Linha do próprio supervisor (tela + arquivo). */
const note = (message) => {
  const line = `[dev] ${message}`;
  console.log(line);
  toFile(`${new Date().toISOString()} ${line}\n`);
};
const mtimeOf = (file) => {
  try {
    return statSync(file).mtimeMs;
  } catch {
    return -1; // removido
  }
};

// Data de modificação de cada arquivo na partida: um evento só reinicia se a data mudar.
const modified = new Map(
  readdirSync(watched, { recursive: true })
    .filter((name) => name.endsWith('.js'))
    .map((name) => [join(watched, name), mtimeOf(join(watched, name))]),
);
modified.set(sharedRoutes, mtimeOf(sharedRoutes));

let child = null;
let timer = null;

function start() {
  child = spawn(process.execPath, ['--env-file-if-exists=.env', 'src/server/index.js'], { cwd: root, stdio: ['inherit', 'pipe', 'pipe'] });
  note(`servidor iniciado (pid ${child.pid}).`);
  child.stdout.on('data', (chunk) => {
    process.stdout.write(chunk);
    toFile(chunk);
  });
  child.stderr.on('data', (chunk) => {
    process.stderr.write(chunk);
    toFile(chunk);
  });
  child.on('exit', (code, signal) => {
    note(`servidor saiu (código ${code ?? '—'}, sinal ${signal ?? '—'}).`);
    if (signal === null && code !== 0) {
      note('aguardando alteração em src/server para reiniciar.');
    }
  });
}

function restart(name) {
  note(`alteração em ${name}: reiniciando.`);
  const running = child;
  child = null;
  if (running && running.exitCode === null) {
    running.once('exit', start);
    running.kill();
  } else {
    start();
  }
}

function onChange(file, label) {
  const mtime = mtimeOf(file);
  if (modified.get(file) === mtime) return; // só leitura/acesso: ignora
  modified.set(file, mtime);
  clearTimeout(timer);
  timer = setTimeout(() => restart(label), 150);
}

watch(watched, { recursive: true }, (_event, name) => {
  if (name && name.endsWith('.js')) onChange(join(watched, name), `src/server/${name}`);
});
watch(join(root, 'src', 'web', 'js'), (_event, name) => {
  if (name === 'routes.js') onChange(sharedRoutes, 'src/web/js/routes.js');
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    note(`supervisor recebeu ${signal}: encerrando o servidor.`);
    child?.kill();
    process.exit(0);
  });
}

// Se o próprio supervisor for encerrado de fora (ex.: o terminal ou a tarefa que o abriu fechou), fica registrado.
process.on('exit', (code) => toFile(`${new Date().toISOString()} [dev] supervisor saiu (código ${code}).\n`));

start();
