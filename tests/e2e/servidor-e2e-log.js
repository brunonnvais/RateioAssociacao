// Funções do invólucro do servidor do E2E (tests/e2e/servidor-e2e.js), separadas para o teste unitário.
import { readdirSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';

export const KEEP_RUNS = 10;
export const MAX_BYTES = 5 * 1024 * 1024;
export const LOG_PREFIX = 'servidor-e2e-';

export function logDirectory(env = process.env) {
  return resolve(env.PULSO_E2E_LOG_DIR || 'logs/e2e');
}

/** Nome do arquivo da execução: ordena por horário (o mais antigo primeiro). */
export function logFileName(date = new Date()) {
  return `${LOG_PREFIX}${date.toISOString().replace(/[:.]/g, '-')}.log`;
}

/** Apaga as execuções mais antigas para que, com a nova, fiquem no máximo `keep`. */
export function pruneOldRuns(directory, keep = KEEP_RUNS) {
  const runs = readdirSync(directory)
    .filter((name) => name.startsWith(LOG_PREFIX) && name.endsWith('.log'))
    .sort();
  for (const name of runs.slice(0, Math.max(0, runs.length - (keep - 1)))) {
    rmSync(join(directory, name), { force: true });
  }
}
