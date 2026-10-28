// npm audit com exceções registradas (E-SEC-1, Bruno 26/10). Igual ao "npm audit --audit-level=high", menos os avisos listados
// em security/audit-exceptions.json, e só até o vencimento: a partir do dia "expires" (São Paulo), a exceção não vale e o CI
// fica vermelho até atualizar. Aviso novo (de qualquer pacote) sempre derruba. Nada é instalado nem alterado aqui.
import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { advisoriesOf, evaluateAudit } from './lib/audit-exceptions.js';

const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
const exceptions = JSON.parse(readFileSync(new URL('../security/audit-exceptions.json', import.meta.url), 'utf8'));

let report;
try {
  report = execSync('npm audit --json', { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
} catch (error) {
  report = error.stdout; // o npm audit sai com erro quando acha aviso; o JSON vem na saída
}

const found = advisoriesOf(JSON.parse(report));
const { notes, failures } = evaluateAudit(found, exceptions, today);
for (const note of notes) console.log(note);
if (failures.length > 0) {
  console.error(['npm audit: falhou.', ...failures].join('\n'));
  process.exit(1);
}

console.log(`npm audit: ok (${found.length} aviso(s) conhecido(s), nenhum fora das exceções vigentes em ${today}).`);
