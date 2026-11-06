/* global process, console -- script Node avulso (.mjs) da imagem do pacote do TI */
// Roda um comando do sistema com os segredos do volume interno no ambiente (sem mostrá-los). Usado pela subida do
// app e pelo comando inicial dos dois primeiros administradores, que é nosso e não do TI.
// Uso: node pacote/com-segredos.mjs <script> [argumentos...]
import { existsSync, readFileSync } from 'node:fs';
import { spawn } from 'node:child_process';

export const secret = (name) => (existsSync(`/segredos/${name}`) ? readFileSync(`/segredos/${name}`, 'utf8').trim() : null);

/** Ambiente do sistema com os segredos. */
export function secretEnv(base = process.env) {
  const env = {
    ...base,
    PULSO_DB_PASSWORD: secret('db_password') ?? '',
    PULSO_JWT_SECRET: secret('jwt_secret') ?? '',
  };
  if (!env.PULSO_DB_PASSWORD || !env.PULSO_JWT_SECRET) {
    console.error('Segredos ausentes: o serviço "segredos" não rodou. Use: docker compose up -d');
    process.exit(1);
  }

  return env;
}

if (process.argv[1]?.endsWith('com-segredos.mjs')) {
  const [script, ...args] = process.argv.slice(2);
  if (!script) {
    console.error('Uso: node pacote/com-segredos.mjs <script> [argumentos...]');
    process.exit(1);
  }

  const child = spawn(process.execPath, [script, ...args], { env: secretEnv(), stdio: 'inherit' });
  child.on('exit', (code) => process.exit(code ?? 1));
}
