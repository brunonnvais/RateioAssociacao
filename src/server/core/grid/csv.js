// F38/F-07 — Exportação CSV de uma listagem. Recebe SÓ as colunas visíveis e as linhas já projetadas (projectRow):
// coluna sem permissão nunca chega aqui. Formato (P-55, provisório): UTF-8 com BOM, ponto e vírgula, CRLF — abre direto no
// Excel em pt-BR. Injeção de fórmula (OWASP, ajuste 2 do plano): só em TEXTO, célula que começa com = + - @ tab ou CR
// recebe apóstrofo; número e data saem como estão (senão "-5" viraria texto no Excel).

/** P-52 (aprovado): limite de linhas por exportação. */
export const CSV_MAX_ROWS = 10_000;
export const CSV_BOM = '\uFEFF';
const SEPARATOR = ';';
const LINE_END = '\r\n';
const FORMULA_START = /^[=+\-@\t\r]/;

function quote(text) {
  return /[;"\r\n]/.test(text) || text !== text.trim() ? `"${text.replace(/"/g, '""')}"` : text;
}

/** Texto livre numa célula: neutraliza fórmula (=, +, -, @, tab, CR) e põe aspas quando precisa. 1.1-C4.2: resumo da emenda. */
export const csvText = (value) => {
  const text = String(value ?? '');
  return quote(FORMULA_START.test(text) ? `'${text}` : text);
};

/** Instante ISO → "dd/mm/aaaa hh:mm:ss" no horário de Brasília (o mesmo das telas; os milissegundos só ordenam). */
export function formatDateTime(iso) {
  return new Intl.DateTimeFormat('pt-BR', {
    timeZone: 'America/Sao_Paulo',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  })
    .format(new Date(iso))
    .replace(',', '');
}

function cell(value, column) {
  if (value === null || value === undefined) {
    return '';
  }

  if (column.type === 'date') {
    const [year, month, day] = String(value).split('-');
    return `${day}/${month}/${year}`;
  }

  if (column.type === 'number') {
    return column.money ? Number(value).toFixed(2).replace('.', ',') : String(value);
  }

  if (column.type === 'datetime') {
    return formatDateTime(value);
  }

  if (column.type === 'list') {
    return quote(column.options.find((option) => option.value === value)?.label ?? '');
  }

  const text = String(value);
  return quote(FORMULA_START.test(text) ? `'${text}` : text);
}

/** Cabeçalho (com BOM) com os rótulos das colunas visíveis. */
export function csvHeader(columns) {
  return CSV_BOM + columns.map((column) => quote(column.label)).join(SEPARATOR) + LINE_END;
}

/** Uma linha do CSV a partir de uma linha projetada (chaves pt-BR). */
export function csvRow(row, columns) {
  return columns.map((column) => cell(row[column.key], column)).join(SEPARATOR) + LINE_END;
}

/** Nome do arquivo: peopleflow-<lista>-AAAA-MM-DD.csv (data do servidor, UTC). */
export function csvFileName(listName, now = new Date()) {
  return `peopleflow-${listName}-${now.toISOString().slice(0, 10)}.csv`;
}
