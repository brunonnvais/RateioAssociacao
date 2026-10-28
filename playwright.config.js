// [DECISÃO TÉCNICA] Playwright com o Microsoft Edge instalado (canal msedge): nenhum navegador é baixado.
// O servidor de teste sobe com RA_ENV=test, banco de TESTE ra_test_e2e (trava de banco), usuário de TESTE do MySQL e
// segredo de sessão aleatório por execução. O setup global cria os usuários fictícios com senha aleatória da execução.
import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { defineConfig } from '@playwright/test';
import { E2E_DATABASE } from './tests/e2e/e2e-database.js';

if (existsSync('.env')) {
  process.loadEnvFile('.env');
}

// Porta própria do E2E (o app de desenvolvimento usa a 5190): os dois podem estar no ar ao mesmo tempo.
const port = Number(process.env.RA_E2E_PORT ?? 5191);

export default defineConfig({
  testDir: 'tests/e2e',
  globalSetup: './tests/e2e/global-setup.js',
  fullyParallel: false,
  workers: 1,
  retries: 0, // um clique = um clique: falha intermitente aparece, nunca é mascarada
  reporter: [['list']],
  use: {
    baseURL: `http://127.0.0.1:${port}`,
    channel: process.env.RA_E2E_CHANNEL ?? 'msedge',
    locale: 'pt-BR',
    trace: 'retain-on-failure',
  },
  webServer: {
    command: 'node src/server/index.js',
    url: `http://127.0.0.1:${port}/health/live`,
    reuseExistingServer: false,
    env: {
      RA_ENV: 'test',
      RA_HTTP_PORT: String(port),
      RA_BIND_HOST: '127.0.0.1',
      RA_DB_NAME: E2E_DATABASE,
      // Credenciais do usuário de TESTE do MySQL (nunca as de Development, que também estão no .env).
      RA_DB_USER: process.env.RA_TEST_DB_USER ?? '',
      RA_DB_PASSWORD: process.env.RA_TEST_DB_PASSWORD ?? '',
      RA_JWT_SECRET: process.env.RA_E2E_JWT_SECRET ?? (process.env.RA_E2E_JWT_SECRET = randomBytes(48).toString('base64url')),
      // Sem origem pública: a proteção de origem compara com o Host (http://127.0.0.1:<porta>), não com o RA_PUBLIC_ORIGIN do .env.
      RA_PUBLIC_ORIGIN: '',
      RA_VERSION: '',
      RA_LOG_LEVEL: 'warn',
    },
  },
});
