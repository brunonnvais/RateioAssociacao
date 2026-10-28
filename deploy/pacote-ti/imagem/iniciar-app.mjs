/* global process, console -- script Node avulso (.mjs) da imagem do pacote do TI */
// Subida do app no pacote do TI: lê os segredos do volume interno, aplica as migrações (prisma migrate deploy) e
// sobe o servidor.
import { spawn, spawnSync } from 'node:child_process';
import { secret, secretEnv } from './com-segredos.mjs';

const env = secretEnv();

// migrações com a conta de DDL (o banco já está saudável: o compose espera o healthcheck); o servidor sobe depois com a
// conta do app, que não tem DDL (revisão da E0, M2). Falhou: não sobe — o TI vê no log.
const migrationEnv = { ...env, RA_DB_USER: 'ra_migracao', RA_DB_PASSWORD: secret('migration_db_password') ?? '' };
const migrated = spawnSync(process.execPath, ['scripts/db-migrate.js'], { env: migrationEnv, stdio: 'inherit' });
if (migrated.status !== 0) {
  console.error('As migrações falharam: o sistema não subiu. Veja as linhas acima (docker compose logs app).');
  process.exit(1);
}

const server = spawn(process.execPath, ['src/server/index.js'], { env, stdio: 'inherit' });
for (const signal of ['SIGTERM', 'SIGINT']) process.on(signal, () => server.kill(signal));
server.on('exit', (code) => process.exit(code ?? 1));
