/* global process -- script Node avulso (.mjs) da imagem do pacote do TI */
// Subida do app no pacote do TI: lê os segredos do volume do app (só a conta do app, sem DDL, e a assinatura da sessão) e
// sobe o servidor. As migrações rodam antes, no serviço "migracao" (pacote/migrar.mjs), com a conta de DDL que o app não vê
// (revisão da E7, M5; revisão da E0, M2).
import { spawn } from 'node:child_process';
import { secretEnv } from './com-segredos.mjs';

const server = spawn(process.execPath, ['src/server/index.js'], { env: secretEnv(), stdio: 'inherit' });
for (const signal of ['SIGTERM', 'SIGINT']) process.on(signal, () => server.kill(signal));
server.on('exit', (code) => process.exit(code ?? 1));
