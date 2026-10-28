// F38 — consulta de grid sobre registros EM MEMÓRIA (pura, sem I/O). Usada pelo repositório em memória (testes
// rápidos, T-07) e por listas pequenas montadas no servidor (ex.: perfis de acesso, F35). Imita o MySQL, que é a
// referência: texto sem acento e sem maiúscula (utf8mb4_0900_ai_ci), NULL primeiro na ordem crescente, desempate estável
// pelo id. Os testes de contrato rodam a MESMA suíte aqui e no MySQL real.

const fold = (value) =>
  String(value)
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase();
const collator = new Intl.Collator('pt-BR', { sensitivity: 'base' });

function matches(record, { search, filters }) {
  for (const filter of filters) {
    const value = record[filter.field];
    if (filter.type === 'text' && (value === null || !fold(value).includes(fold(filter.value)))) return false;
    if (filter.type === 'list' && !filter.values.includes(value)) return false;
    if (filter.type === 'date' && (value === null || (filter.from && value < filter.from) || (filter.to && value > filter.to)))
      return false;
  }

  if (search) {
    const term = fold(search.term);
    return search.fields.some((field) => record[field] !== null && fold(record[field]).includes(term));
  }

  return true;
}

const isEmpty = (value) => value === null || value === undefined || value === '';

/** Vazio (NULL ou texto vazio) sempre no fim, em qualquer direção — como o SQL do grid (QA do b2, 15/10/2026). */
function compare(a, b, { field, type, direction }) {
  const left = a[field];
  const right = b[field];
  const byId = a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  if (isEmpty(left) || isEmpty(right)) {
    return isEmpty(left) === isEmpty(right) ? byId : isEmpty(left) ? 1 : -1;
  }

  const result = type === 'text' ? collator.compare(left, right) : left < right ? -1 : left > right ? 1 : 0;
  return (direction === 'desc' ? -result : result) || byId;
}

/** Total de registros que atendem à busca e aos filtros. */
export function countMatching(records, query) {
  return records.filter((record) => matches(record, query)).length;
}

/** Página ordenada, só com o id e os campos pedidos. */
export function pageOf(records, { fields, sort, search, filters, offset, limit }) {
  return records
    .filter((record) => matches(record, { search, filters }))
    .sort((a, b) => compare(a, b, sort))
    .slice(offset, offset + limit)
    .map((record) => Object.fromEntries([['id', record.id], ...fields.map((field) => [field, record[field] ?? null])]));
}
