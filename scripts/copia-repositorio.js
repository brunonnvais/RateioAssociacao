// Cópia do repositório Git enquanto não há remoto corporativo (Trilha K12; pedido do Bruno, 28/10/2026). Gera um
// "git bundle" COMPLETO (todas as branches e tags) com data e hora no nome, confere o arquivo com "git bundle verify" e o
// grava na pasta de RA_COPIA_REPOSITORIO_DESTINO (no .env; ex.: uma pasta do OneDrive corporativo ou de rede da TI).
// O bundle leva só o que está no Git: nunca o .env nem docs/referencia/ (fora do Git).
// Uso: npm run repo:copia
// Restaurar: git clone <arquivo.bundle> RateioAssociacao
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isTemporaryFolder, TEMPORARY_FOLDER_MESSAGE } from './lib/copia-destino.js';

const root = fileURLToPath(new URL('../', import.meta.url));
const destination = (process.env.RA_COPIA_REPOSITORIO_DESTINO ?? '').trim();
if (destination === '') {
  console.error('Defina RA_COPIA_REPOSITORIO_DESTINO no .env (a pasta onde guardar as cópias do repositório).');
  process.exit(1);
}

const folder = resolve(destination);
if (folder.startsWith(resolve(root))) {
  console.error('A pasta de destino não pode ficar dentro do próprio repositório.');
  process.exit(1);
}

if (isTemporaryFolder(folder)) {
  console.error(TEMPORARY_FOLDER_MESSAGE);
  process.exit(1);
}

const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
// Hora de São Paulo no nome (AAAAMMDD-HHMM): a cópia mais nova é a última na ordem alfabética.
const parts = Object.fromEntries(
  new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  })
    .formatToParts(new Date())
    .map((part) => [part.type, part.value]),
);
const stamp = `${parts.year}${parts.month}${parts.day}-${parts.hour}${parts.minute}`;
const file = join(folder, `rateio-associacao-${stamp}.bundle`);

if (git('status', '--porcelain') !== '') {
  console.warn('Aviso: há alterações não gravadas (commit). Elas NÃO entram na cópia.');
}

mkdirSync(folder, { recursive: true });
if (existsSync(file)) {
  console.error(`Já existe uma cópia com este nome: ${file}. Espere um minuto e rode de novo.`);
  process.exit(1);
}

execFileSync('git', ['bundle', 'create', file, '--all'], { cwd: root, stdio: ['ignore', 'ignore', 'inherit'] });
git('bundle', 'verify', file); // falha (e o script sai com erro) se o arquivo não for uma cópia íntegra
const refs = git('bundle', 'list-heads', file).split('\n').filter(Boolean).length;
console.log(`Cópia gravada e conferida: ${file} (${Math.ceil(statSync(file).size / 1024)} KB, ${refs} referências: branches e tags).`);
