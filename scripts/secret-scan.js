// Varredura de segredos nos arquivos do repositório (versionados e novos não ignorados).
// [DECISÃO TÉCNICA] script próprio, sem dependência externa; substituível por ferramenta da casa (gitleaks, etc.).
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const PATTERNS = [
  { name: 'chave privada', regex: /-----BEGIN (RSA |EC |OPENSSH |PGP )?PRIVATE KEY-----/ },
  { name: 'chave AWS', regex: /\bAKIA[0-9A-Z]{16}\b/ },
  { name: 'token GitHub', regex: /\bgh[pousr]_[A-Za-z0-9]{36,}\b/ },
  { name: 'chave de API Anthropic/OpenAI', regex: /\bsk-(ant-)?[A-Za-z0-9_-]{20,}\b/ },
  { name: 'JWT', regex: /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/ },
  { name: 'senha em connection string', regex: /\b(pwd|password)=[^;\s'"]{4,}/i },
  { name: 'senha atribuída', regex: /\b(password|senha|secret|token)\s*[:=]\s*['"][^'"\s]{6,}['"]/i },
];

const ALLOWED_FILES = new Set(['scripts/secret-scan.js']);
// Pastas no .gitignore que a varredura também lê (arquivos fictícios gerados pelo projeto). Nenhuma por enquanto.
export const IGNORED_DIRS_SCANNED = Object.freeze([]);
const BINARY = /\.(pdf|png|jpg|jpeg|ico|woff2?|zip)$/i;

export function scanText(text) {
  return PATTERNS.filter((p) => p.regex.test(text)).map((p) => p.name);
}

/** Arquivos de pastas no .gitignore que também são lidos (o git ls-files não os lista). */
export function filesInScannedDirs(dirs = IGNORED_DIRS_SCANNED) {
  return dirs
    .filter((dir) => existsSync(dir))
    .flatMap((dir) =>
      readdirSync(dir, { recursive: true, withFileTypes: true })
        .filter((entry) => entry.isFile())
        .map((entry) => join(entry.parentPath, entry.name).replaceAll('\\', '/')),
    );
}

/** Modelo do .env do pacote do TI e as únicas variáveis que podem vir preenchidas (padrões, nunca segredos). */
const HOMOLOG_ENV_TEMPLATE = 'deploy/pacote-ti/.env.homolog.exemplo';
const TEMPLATE_DEFAULTS = new Set([
  'COMPOSE_FILE',
  'PULSO_BACKUP_HORA',
  'PULSO_BACKUP_DIAS',
  'PULSO_BACKUP_ALERTA_HORAS',
  'PULSO_PORTA',
  'PULSO_LOGIN_LIMITE_POR_IP',
  'PULSO_HOMOLOG_AUTOAPROVACAO',
]);

function listFiles() {
  const output = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard'], { encoding: 'utf8' });
  return [...output.split('\n').filter(Boolean), ...filesInScannedDirs()];
}

function main() {
  const findings = [];
  for (const file of listFiles()) {
    // o modelo do .env do pacote do TI é versionado, mas só com valores vazios (salvo os padrões que não são segredo).
    if (file === HOMOLOG_ENV_TEMPLATE) {
      for (const [index, line] of readFileSync(file, 'utf8').split(/\r?\n/).entries()) {
        const match = /^([A-Z0-9_]+)=(.*)$/.exec(line);
        if (match && match[2].trim() !== '' && !TEMPLATE_DEFAULTS.has(match[1])) {
          findings.push(`${file}:${index + 1}: o modelo do .env não pode trazer valor em ${match[1]}`);
        }
      }

      continue;
    }

    if (/(^|\/)\.env(\.|$)/.test(file) && file !== '.env.example') {
      findings.push(`${file}: arquivo .env não pode ser versionado`);
      continue;
    }

    if (ALLOWED_FILES.has(file) || BINARY.test(file)) {
      continue;
    }

    let text;
    try {
      text = readFileSync(file, 'utf8');
    } catch {
      continue;
    }

    for (const name of scanText(text)) {
      findings.push(`${file}: possível ${name}`);
    }
  }

  if (findings.length > 0) {
    console.error(`Varredura de segredos: ${findings.length} achado(s).`);
    for (const finding of findings) {
      console.error(`  - ${finding}`);
    }

    process.exit(1);
  }

  console.log('Varredura de segredos: nenhum achado.');
}

if (process.argv[1]?.endsWith('secret-scan.js')) {
  main();
}
