// Gera o cliente Prisma só se o schema mudou desde a última geração (o Prisma copia o schema para o cliente gerado).
// Evita reescrever o engine à toa — no Windows ele fica travado enquanto um servidor local está rodando.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const schema = `${root}prisma/schema.prisma`;
const generated = `${root}node_modules/.prisma/client/schema.prisma`;

if (existsSync(generated) && readFileSync(generated, 'utf8') === readFileSync(schema, 'utf8')) {
  console.log('Cliente Prisma já gerado para o schema atual.');
} else {
  execFileSync(process.execPath, [`${root}node_modules/prisma/build/index.js`, 'generate', '--no-hints'], { cwd: root, stdio: 'inherit' });
}
