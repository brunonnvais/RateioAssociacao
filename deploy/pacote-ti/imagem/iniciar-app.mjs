/* global process, console -- script Node avulso (.mjs) da imagem do pacote do TI */
// Subida do app no pacote do TI: lê os segredos do volume interno, aplica as migrações (prisma migrate deploy) e
// sobe o servidor.
import { spawn, spawnSync } from 'node:child_process';
import { secretEnv } from './com-segredos.mjs';

const env = secretEnv();

// migrações (o banco já está saudável: o compose espera o healthcheck). Falhou: não sobe — o TI vê no log.
const migrated = spawnSync(process.execPath, ['scripts/db-migrate.js'], { env, stdio: 'inherit' });
if (migrated.status !== 0) {
  console.error('As migrações falharam: o sistema não subiu. Veja as linhas acima (docker compose logs app).');
  process.exit(1);
}

const server = spawn(process.execPath, ['src/server/index.js'], { env, stdio: 'inherit' });
for (const signal of ['SIGTERM', 'SIGINT']) process.on(signal, () => server.kill(signal));
server.on('exit', (code) => process.exit(code ?? 1));
