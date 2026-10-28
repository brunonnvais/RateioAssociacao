// F38 — Padrão de grids (docs/planos/f38-grid-padrao.md): catálogo de colunas de cada listagem, colunas visíveis pelo
// perfil e validação da consulta (paginação, ordenação, busca e filtros), tudo no servidor.
// F38 [DEF]: "Em toda listagem, cada coluna é classificável e, quando aplicável, tem filtro próprio."
// Sigilo (F35/D25, F-07): coluna sem permissão não existe para quem pede — ordenar, filtrar ou buscar por ela recebe o
// MESMO erro de coluna desconhecida ([DECISÃO TÉCNICA DE SEGURANÇA]: ordenar por um valor oculto revelaria a ordem dele).
import { DomainError, ValidationError } from '../shared/errors.js';
import { parseDate } from '../shared/values.js';

/** Tamanhos de página do guia da casa (seção 10) e padrão [PROPOSTA TÉCNICA] do plano. */
export const PAGE_SIZES = Object.freeze([5, 10, 25]);
export const DEFAULT_PAGE_SIZE = 25;
/** [DECISÃO TÉCNICA DE SEGURANÇA] limites técnicos da consulta. */
export const MAX_QUERY_TEXT = 100;
export const MAX_LIST_VALUES = 20;
export const MAX_PAGE = 100_000;

// number: ordena como número (ex.: a coluna Linha do relatório da importação, F40); sem filtro nem busca.
const COLUMN_TYPES = Object.freeze(['text', 'date', 'list', 'number', 'datetime']);
const KEY_PATTERN = /^[a-z][a-z0-9]*$/;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Exportação acima do limite (P-52: 10.000 linhas, aprovado). Recusada antes de gerar o arquivo. */
export class ExportTooLargeError extends DomainError {
  constructor(total, limit) {
    super(
      'export-too-large',
      `A exportação teria ${total.toLocaleString('pt-BR')} linhas; o limite é ${limit.toLocaleString('pt-BR')}. ` +
        'Use a busca ou os filtros para reduzir a lista.',
      { total, limit },
    );
  }
}

/**
 * Define o catálogo de uma listagem. Erro aqui é de programação (catálogo malformado), não de usuário.
 * Coluna: { key, label, type: 'text'|'date'|'list'|'number'|'datetime' (instante ISO em UTC; ordena, sem filtro), field, sortable = true, filter = false, searchable = false,
 *           principal = false, digitsOnly = false (filtro compara só os dígitos), nowrap = false (valor não quebra linha),
 *           options?: [{ value, stored, label }] (lista),
 *           requires?: { module, action } (sigilo) }
 * @param {{ id: string, columns: object[], defaultSort: { key: string, direction?: 'asc'|'desc' } }} definition
 */
export function defineGrid({ id, columns, defaultSort }) {
  if (typeof id !== 'string' || id === '' || !Array.isArray(columns) || columns.length === 0) {
    throw new Error('Grid: id e colunas são obrigatórios.');
  }

  const keys = new Set();
  const normalized = columns.map((column) => {
    const { key, label, type, field } = column;
    if (!KEY_PATTERN.test(key ?? '') || keys.has(key)) throw new Error(`Grid ${id}: chave de coluna inválida ou repetida (${key}).`);
    if (typeof label !== 'string' || label === '' || typeof field !== 'string' || field === '') {
      throw new Error(`Grid ${id}: coluna ${key} sem rótulo ou campo.`);
    }

    if (!COLUMN_TYPES.includes(type)) throw new Error(`Grid ${id}: tipo inválido na coluna ${key}.`);
    if (column.searchable && type !== 'text') throw new Error(`Grid ${id}: só coluna de texto é pesquisável (${key}).`);
    if (column.filter && (type === 'number' || type === 'datetime')) throw new Error(`Grid ${id}: coluna ${type} não tem filtro (${key}).`);
    if (column.digitsOnly && (type !== 'text' || column.searchable)) {
      throw new Error(`Grid ${id}: "só dígitos" é para coluna de texto fora da busca (${key}).`);
    }
    if (type === 'list') {
      const values = (column.options ?? []).map((option) => option.value);
      if (values.length === 0 || new Set(values).size !== values.length) throw new Error(`Grid ${id}: opções inválidas em ${key}.`);
    }

    keys.add(key);
    return Object.freeze({
      key,
      label,
      type,
      field,
      sortable: column.sortable !== false,
      filter: column.filter === true,
      searchable: column.searchable === true,
      principal: column.principal === true,
      digitsOnly: column.digitsOnly === true,
      nowrap: column.nowrap === true,
      secondary: column.secondary === true, // QA do b8: some em telas médias (a coluna Ações fixa não cobre outras)
      money: type === 'number' && column.money === true, // 1.1-F8: valor em reais (R$ 4.500,00 na tela; 4500,00 no CSV)
      options: type === 'list' ? Object.freeze(column.options.map((option) => Object.freeze({ ...option }))) : undefined,
      requires: column.requires ? Object.freeze({ ...column.requires }) : undefined,
    });
  });

  if (normalized.filter((column) => column.principal).length > 1) throw new Error(`Grid ${id}: mais de uma coluna principal.`);
  const sortColumn = normalized.find((column) => column.key === defaultSort?.key);
  // A ordem padrão não pode depender de permissão: senão um perfil sem a coluna teria a lista ordenada por ela.
  if (!sortColumn || !sortColumn.sortable || sortColumn.requires) throw new Error(`Grid ${id}: ordem padrão inválida.`);
  const direction = defaultSort.direction ?? 'asc';
  if (direction !== 'asc' && direction !== 'desc') throw new Error(`Grid ${id}: direção padrão inválida.`);

  return Object.freeze({ id, columns: Object.freeze(normalized), defaultSort: Object.freeze({ key: sortColumn.key, direction }) });
}

/**
 * Colunas que esta identidade pode ver. `can(module, action)` vem do autorizador (F35), no servidor.
 * @param {ReturnType<typeof defineGrid>} grid
 * @param {(module: string, action: string) => Promise<boolean>} can
 */
export async function visibleColumns(grid, can) {
  const visible = [];
  for (const column of grid.columns) {
    if (!column.requires || (await can(column.requires.module, column.requires.action)) === true) {
      visible.push(column);
    }
  }

  return Object.freeze(visible);
}

const invalid = (code, message, field) => new ValidationError(code, message, { field });
const unknownColumn = (field) => invalid('unknown-column', 'Coluna desconhecida.', field);

function queryText(value, field) {
  const text = String(value).normalize('NFC').trim().replace(/\s+/g, ' ');
  if (text.length > MAX_QUERY_TEXT) {
    throw invalid('too-long', `O texto pode ter no máximo ${MAX_QUERY_TEXT} caracteres.`, field);
  }

  return text;
}

function queryDate(value, field) {
  const text = String(value).trim();
  const date = ISO_DATE.test(text) ? parseDate(text) : null;
  if (!date) {
    throw invalid('invalid-date', 'Data inválida (use AAAA-MM-DD).', field);
  }

  return date;
}

/**
 * Valida a consulta de uma listagem (parâmetros da URL, em pt-BR) contra as colunas VISÍVEIS.
 * Parâmetro desconhecido, repetido indevidamente ou inválido → ValidationError (400). Texto vazio = ausente.
 * @param {Iterable<[string, string]>} entries pares nome/valor (ex.: URLSearchParams)
 * @param {readonly object[]} columns colunas visíveis (visibleColumns)
 * @param {{ defaultSort: { key: string, direction: 'asc'|'desc' }, paged?: boolean }} options paged=false na exportação
 */
export function parseGridQuery(entries, columns, { defaultSort, paged = true }) {
  const byKey = new Map(columns.map((column) => [column.key, column]));
  const seen = new Map();
  for (const [name, value] of entries) {
    if (!seen.has(name)) seen.set(name, []);
    seen.get(name).push(value);
  }

  const single = (name) => {
    const values = seen.get(name);
    if (values.length > 1) throw invalid('repeated-parameter', 'Parâmetro repetido.', name);
    return values[0];
  };

  let page = 1;
  let pageSize = DEFAULT_PAGE_SIZE;
  let sortKey = null;
  let direction = null;
  let search = null;
  const filters = [];
  const dateRanges = new Map();

  for (const name of seen.keys()) {
    if (paged && name === 'pagina') {
      const text = single(name);
      if (!/^[1-9]\d{0,5}$/.test(text) || Number(text) > MAX_PAGE) throw invalid('invalid-page', 'Página inválida.', name);
      page = Number(text);
    } else if (paged && name === 'tamanho') {
      pageSize = Number(single(name));
      if (!PAGE_SIZES.includes(pageSize)) throw invalid('invalid-page-size', 'Tamanho de página inválido (use 5, 10 ou 25).', name);
    } else if (name === 'ordem') {
      const column = byKey.get(single(name));
      if (!column || !column.sortable) throw unknownColumn(name);
      sortKey = column.key;
    } else if (name === 'direcao') {
      direction = single(name);
      if (direction !== 'asc' && direction !== 'desc') throw invalid('invalid-direction', 'Direção inválida (use asc ou desc).', name);
    } else if (name === 'busca') {
      const term = queryText(single(name), name);
      if (term !== '') {
        const fields = columns.filter((column) => column.searchable).map((column) => column.field);
        if (fields.length === 0) throw invalid('search-unavailable', 'Esta lista não tem busca.', name);
        search = { term, fields };
      }
    } else if (name.startsWith('filtro.')) {
      const [, key, bound, extra] = name.split('.');
      const column = byKey.get(key);
      if (!column || !column.filter || extra !== undefined) throw unknownColumn('filtro');
      if (column.type === 'date') {
        if (bound !== 'de' && bound !== 'ate') throw invalid('invalid-filter', 'Filtro de data usa .de e .ate.', name);
        const range = dateRanges.get(column.key) ?? { column, from: null, to: null };
        range[bound === 'de' ? 'from' : 'to'] = queryDate(single(name), name);
        dateRanges.set(column.key, range);
      } else if (bound !== undefined) {
        throw invalid('invalid-filter', 'Filtro inválido.', name);
      } else if (column.type === 'list') {
        const values = [
          ...new Set(
            seen
              .get(name)
              .map((value) => String(value).trim())
              .filter((value) => value !== ''),
          ),
        ];
        if (values.length > MAX_LIST_VALUES) throw invalid('too-many-values', 'Valores demais no filtro.', name);
        const stored = values.map((value) => {
          const option = column.options.find((candidate) => candidate.value === value);
          if (!option) throw invalid('invalid-filter-value', 'Valor de filtro inválido.', name);
          return option.stored;
        });
        if (stored.length > 0) filters.push({ key: column.key, field: column.field, type: 'list', values: stored });
      } else {
        const typed = queryText(single(name), name);
        // Coluna gravada só com dígitos (ex.: CPF): a pontuação digitada é ignorada; texto sem nenhum dígito é recusado.
        const value = column.digitsOnly ? typed.replace(/\D/g, '') : typed;
        if (typed !== '' && value === '') throw invalid('invalid-filter-value', 'Use só números neste filtro.', name);
        if (value !== '') filters.push({ key: column.key, field: column.field, type: 'text', value });
      }
    } else {
      throw invalid('unknown-parameter', 'Parâmetro desconhecido.', name);
    }
  }

  for (const { column, from, to } of dateRanges.values()) {
    if (from && to && from > to) throw invalid('invalid-range', 'A data inicial é depois da final.', `filtro.${column.key}`);
    filters.push({ key: column.key, field: column.field, type: 'date', from, to });
  }

  const sortColumn = byKey.get(sortKey ?? defaultSort.key);
  return Object.freeze({
    page,
    pageSize,
    offset: (page - 1) * pageSize,
    limit: pageSize,
    sort: Object.freeze({
      key: sortColumn.key,
      field: sortColumn.field,
      type: sortColumn.type,
      direction: direction ?? (sortKey ? 'asc' : defaultSort.direction),
    }),
    search: search ? Object.freeze(search) : null,
    filters: Object.freeze(filters.map((filter) => Object.freeze(filter))),
  });
}

/**
 * Linha para a resposta: só as colunas visíveis, pela chave pt-BR; lista vira o valor pt-BR da opção.
 * O registro completo nunca sai daqui (defesa em profundidade além da consulta que já seleciona só o necessário).
 */
export function projectRow(record, columns) {
  const row = { id: record.id };
  for (const column of columns) {
    const value = record[column.field] ?? null;
    row[column.key] =
      column.type === 'list' && value !== null ? (column.options.find((option) => option.stored === value)?.value ?? null) : value;
  }

  return row;
}
