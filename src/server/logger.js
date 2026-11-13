// Log estruturado (JSON por linha) com mascaramento: logs nunca contêm dado pessoal, salarial ou segredo (P4, LGPD).
// Exceção registrada: o IP de origem nas falhas e esperas de login (E9, item 4); o prazo de guarda está na DA-66.
// [ASSUNÇÃO TÉCNICA TEMPORÁRIA] formato e destino até o padrão da casa (docs/padrao-imobgest-pendente.md).

const SENSITIVE_KEY = /(cpf|e-?mail|sal[aá]ri|remunera|senha|password|passwd|pwd|token|secret|authorization|cookie|nascimento|rg\b)/i;
const CPF = /\b\d{3}\.?\d{3}\.?\d{3}-?\d{2}\b/g;
const LEVELS = { debug: 10, info: 20, warn: 30, error: 40 };

/** Copia o valor removendo campos sensíveis e CPFs em texto. Não altera o original. */
export function redact(value, depth = 0) {
  if (depth > 8) {
    return '[...]';
  }

  if (typeof value === 'string') {
    return value.replace(CPF, '[CPF]');
  }

  if (Array.isArray(value)) {
    return value.map((item) => redact(item, depth + 1));
  }

  if (value && typeof value === 'object') {
    if (value instanceof Error) {
      return { name: value.name, message: redact(value.message, depth + 1) };
    }

    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [key, SENSITIVE_KEY.test(key) ? '[REDACTED]' : redact(item, depth + 1)]),
    );
  }

  return value;
}

/**
 * @param {{ level?: keyof typeof LEVELS, sink?: (line: string) => void, now?: () => Date }} options
 */
export function createLogger({ level = 'info', sink = (line) => process.stdout.write(`${line}\n`), now = () => new Date() } = {}) {
  const threshold = LEVELS[level] ?? LEVELS.info;

  const write = (lvl, message, fields = {}) => {
    if (LEVELS[lvl] < threshold) {
      return;
    }

    sink(JSON.stringify({ time: now().toISOString(), level: lvl, message: redact(message), ...redact(fields) }));
  };

  return {
    debug: (message, fields) => write('debug', message, fields),
    info: (message, fields) => write('info', message, fields),
    warn: (message, fields) => write('warn', message, fields),
    error: (message, fields) => write('error', message, fields),
  };
}
