/* global process, console -- script Node avulso (.mjs) da imagem do pacote do TI */
// Serviço "migracao" do pacote do TI (revisão da E7, M5): aplica as migrações (prisma migrate deploy) com a conta de DDL e
// termina. Roda antes do app, a cada "docker compose up"; o app só sobe se ela terminar bem e NÃO recebe a senha desta conta
// (nem a do root): uma falha no app não consegue apagar os gatilhos que protegem a trilha.
import { spawnSync } from 'node:child_process';
import { secret, secretEnv } from './com-segredos.mjs';

const env = { ...secretEnv(), PULSO_DB_USER: 'pulso_migracao', PULSO_DB_PASSWORD: secret('migration_db_password') ?? '' };
if (!env.PULSO_DB_PASSWORD) {
  console.error('Segredo da conta das migrações ausente: o serviço "segredos" não rodou. Use: docker compose up -d');
  process.exit(1);
}

const migrated = spawnSync(process.execPath, ['scripts/db-migrate.js'], { env, stdio: 'inherit' });
if (migrated.status !== 0) {
  console.error('As migrações falharam: o sistema não subiu. Veja as linhas acima (docker compose logs migracao).');
  process.exit(1);
}
