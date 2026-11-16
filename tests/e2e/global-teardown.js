// Marca no registro do servidor do E2E (tests/e2e/servidor-e2e.js) que os testes terminaram e que o Playwright vai
// encerrar o servidor agora: assim, uma queda no meio dos testes não se confunde com o encerramento normal.
import { appendFileSync, existsSync } from 'node:fs';

export default function globalTeardown() {
  const file = process.env.PULSO_E2E_LOG_FILE;
  if (file && existsSync(file)) {
    appendFileSync(file, `${new Date().toISOString()} [teardown] encerramento normal: os testes terminaram\n`);
  }
}
