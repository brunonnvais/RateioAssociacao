// [DECISÃO TÉCNICA] Playwright com o Microsoft Edge instalado (canal msedge): nenhum navegador é baixado.
// O servidor de teste sobe com PULSO_ENV=test, banco de TESTE pulso_test_e2e (trava de banco), usuário de TESTE do MySQL e
// segredo de sessão aleatório por execução. O setup global cria os usuários fictícios com senha aleatória da execução.
import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { defineConfig } from '@playwright/test';
import { E2E_DATABASE } from './tests/e2e/e2e-database.js';
import { logDirectory, logFileName } from './tests/e2e/servidor-e2e-log.js';

if (existsSync('.env')) {
  process.loadEnvFile('.env');
}

// Porta própria do E2E (o app de desenvolvimento usa a 5190): os dois podem estar no ar ao mesmo tempo.
const port = Number(process.env.PULSO_E2E_PORT ?? 5191);
// E9.4.1 (DA-83): um segundo servidor, igual, com a autoaprovação da homologação ligada — só para os testes e9-4-1-*.
const selfApprovalPort = port + 10;

// Registro do servidor desta execução (logs/e2e/, fora do Git): calculado uma vez e herdado pelos workers e pelo teardown.
process.env.PULSO_E2E_LOG_FILE ??= join(logDirectory(), logFileName());

export default defineConfig({
  testDir: 'tests/e2e',
  globalSetup: './tests/e2e/global-setup.js',
  globalTeardown: './tests/e2e/global-teardown.js',
  fullyParallel: false,
  workers: 1,
  retries: 0, // um clique = um clique: falha intermitente aparece, nunca é mascarada
  reporter: [['list']],
  use: {
    baseURL: `http://127.0.0.1:${port}`,
    channel: process.env.PULSO_E2E_CHANNEL ?? 'msedge',
    locale: 'pt-BR',
    trace: 'retain-on-failure',
  },
  projects: [
    { name: 'padrao', testIgnore: /e9-4-1-/ },
    { name: 'autoaprovacao', testMatch: /e9-4-1-/, use: { baseURL: `http://127.0.0.1:${selfApprovalPort}` } },
  ],
  webServer: [
    server(port, { PULSO_HOMOLOG_AUTOAPROVACAO: '0' }),
    server(selfApprovalPort, {
      PULSO_HOMOLOG_AUTOAPROVACAO: '1',
      // revisão da E9.4.1 (B6): registro próprio, para não misturar com o do servidor de sempre
      PULSO_E2E_LOG_FILE: process.env.PULSO_E2E_LOG_FILE.replace(/(.[a-z]+)?$/, '-autoaprovacao$1'),
    }),
  ],
});

/** O servidor do E2E na porta dada (o mesmo banco de teste e o mesmo segredo de sessão da execução). */
function server(listenPort, extraEnv) {
  return {
    // Invólucro (E9, 16/11/2026): sobe src/server/index.js sem mudar nada nele e registra como o servidor terminou.
    command: 'node tests/e2e/servidor-e2e.js',
    url: `http://127.0.0.1:${listenPort}/health/live`,
    reuseExistingServer: false,
    env: {
      PULSO_ENV: 'test',
      PULSO_HTTP_PORT: String(listenPort),
      PULSO_BIND_HOST: '127.0.0.1',
      PULSO_DB_NAME: E2E_DATABASE,
      // Credenciais do usuário de TESTE do MySQL (nunca as de Development, que também estão no .env).
      PULSO_DB_USER: process.env.PULSO_TEST_DB_USER ?? '',
      PULSO_DB_PASSWORD: process.env.PULSO_TEST_DB_PASSWORD ?? '',
      PULSO_JWT_SECRET: process.env.PULSO_E2E_JWT_SECRET ?? (process.env.PULSO_E2E_JWT_SECRET = randomBytes(48).toString('base64url')),
      // Sem origem pública: a proteção de origem compara com o Host (http://127.0.0.1:<porta>), não com o PULSO_PUBLIC_ORIGIN do .env.
      PULSO_PUBLIC_ORIGIN: '',
      PULSO_VERSION: '',
      PULSO_LOG_LEVEL: 'warn',
      PULSO_E2E_LOG_FILE: process.env.PULSO_E2E_LOG_FILE,
      ...extraEnv,
    },
  };
}
