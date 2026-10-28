// E-SEC-1 (Bruno, 26/10) — decide o resultado do npm audit com as exceções registradas (security/audit-exceptions.json).
// Mesmo corte do "npm audit --audit-level=high"; aviso listado numa exceção passa só ANTES do dia "expires" (São Paulo).

const LEVELS = { info: 0, low: 1, moderate: 2, high: 3, critical: 4 };
const MIN_LEVEL = LEVELS.high;
const advisoryId = (url) => /GHSA-[a-z0-9-]+/i.exec(url ?? '')?.[0] ?? String(url);

/** Avisos do relatório JSON do npm audit: { package, id, severity, title }. */
export function advisoriesOf(audit) {
  const found = [];
  for (const [name, vulnerability] of Object.entries(audit.vulnerabilities ?? {})) {
    for (const via of vulnerability.via ?? []) {
      if (typeof via === 'object') found.push({ package: name, id: advisoryId(via.url), severity: via.severity, title: via.title });
    }
  }

  return found;
}

/**
 * @param {{ package: string, id: string, severity: string, title: string }[]} found
 * @param {Record<string, { expires: string, reason: string, advisories: { package: string, id: string }[] }>} exceptions
 * @param {string} today AAAA-MM-DD (São Paulo)
 * @returns {{ notes: string[], failures: string[] }}
 */
export function evaluateAudit(found, exceptions, today) {
  const notes = [];
  const failures = [];
  for (const item of found) {
    const match = Object.entries(exceptions).find(([, exception]) =>
      exception.advisories.some((listed) => listed.package === item.package && listed.id === item.id),
    );
    if (match && today < match[1].expires) {
      notes.push(`Exceção ${match[0]} (vence em ${match[1].expires}): ${item.package} ${item.id} (${item.severity}) — ${item.title}`);
    } else if (match) {
      failures.push(
        `${item.package} ${item.id} (${item.severity}): a exceção ${match[0]} venceu em ${match[1].expires}. ${match[1].reason}`,
      );
    } else if ((LEVELS[item.severity] ?? LEVELS.critical) >= MIN_LEVEL) {
      failures.push(`${item.package} ${item.id} (${item.severity}) sem exceção — ${item.title}`);
    } else {
      notes.push(`Abaixo do corte (high): ${item.package} ${item.id} (${item.severity}) — ${item.title}`);
    }
  }

  return { notes, failures };
}
