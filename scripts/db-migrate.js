// Aplica as migrations do Prisma (padrão da casa: `prisma migrate deploy`) no banco do ambiente configurado.
// A URL vem da configuração validada (PULSO_ENV obrigatório + trava de banco); nenhuma credencial no Git nem no log.
// Uso: npm run db:migrate            (aplica)
//      npm run db:migrate -- status  (situação das migrations)
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { loadConfig } from '../src/server/config.js';
import { databaseUrl } from '../src/server/adapters/prisma/prisma-context.js';

const command = process.argv[2] === 'status' ? 'status' : 'deploy';
const config = loadConfig();
const prismaCli = fileURLToPath(new URL('../node_modules/prisma/build/index.js', import.meta.url));

console.log(`prisma migrate ${command} — ambiente ${config.environment}, banco ${config.database.name}`);
execFileSync(process.execPath, [prismaCli, 'migrate', command], {
  cwd: fileURLToPath(new URL('../', import.meta.url)),
  env: { ...process.env, DATABASE_URL: databaseUrl(config.database) },
  stdio: 'inherit',
});
