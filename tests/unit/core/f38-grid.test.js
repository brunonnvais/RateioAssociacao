// F38 — núcleo do grid: catálogo, colunas visíveis, validação da consulta, projeção e CSV. Dados sintéticos.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { defineGrid, ExportTooLargeError, parseGridQuery, projectRow, visibleColumns } from '../../../src/server/core/grid/grid.js';
import { CSV_BOM, csvFileName, csvHeader, csvRow } from '../../../src/server/core/grid/csv.js';
import { ValidationError } from '../../../src/server/core/shared/errors.js';

const grid = defineGrid({
  id: 'teste',
  columns: [
    { key: 'codigo', label: 'Código', type: 'text', field: 'code', filter: true, searchable: true, principal: true },
    { key: 'inicio', label: 'Início', type: 'date', field: 'startDate', filter: true },
    {
      key: 'situacao',
      label: 'Situação',
      type: 'list',
      field: 'status',
      filter: true,
      options: [
        { value: 'ativo', stored: 'active', label: 'Ativo' },
        { value: 'afastado', stored: 'on-leave', label: 'Afastado' },
      ],
    },
    { key: 'obs', label: 'Observação', type: 'text', field: 'note', searchable: true },
    // Coluna sigilosa sintética: só com a permissão (ex.: salário em uma entrega futura).
    {
      key: 'secreto',
      label: 'Secreto',
      type: 'text',
      field: 'restricted',
      filter: true,
      searchable: true,
      requires: { module: 'audit-sensitive', action: 'view' },
    },
  ],
  defaultSort: { key: 'codigo' },
});

const allowAll = async () => true;
const denyAll = async () => false;
const parse = (query, columns, options = {}) =>
  parseGridQuery(new URLSearchParams(query), columns, { defaultSort: grid.defaultSort, ...options });
const rejects = (query, columns, code, options) =>
  assert.throws(
    () => parse(query, columns, options),
    (error) => error instanceof ValidationError && error.code === code,
  );

test('F38-TC-001 catálogo malformado é erro de programação', () => {
  const base = { key: 'a', label: 'A', type: 'text', field: 'a' };
  assert.throws(() => defineGrid({ id: 'x', columns: [base, base], defaultSort: { key: 'a' } }), /repetida/);
  assert.throws(() => defineGrid({ id: 'x', columns: [base], defaultSort: { key: 'b' } }), /ordem padrão/);
  assert.throws(
    () => defineGrid({ id: 'x', columns: [{ ...base, type: 'date', searchable: true }], defaultSort: { key: 'a' } }),
    /pesquisável/,
  );
  assert.throws(
    () => defineGrid({ id: 'x', columns: [{ ...base, requires: { module: 'm', action: 'view' } }], defaultSort: { key: 'a' } }),
    /ordem padrão/,
  );
  assert.throws(() => defineGrid({ id: 'x', columns: [{ ...base, type: 'list', options: [] }], defaultSort: { key: 'a' } }), /opções/);
  assert.throws(() => defineGrid({ id: 'x', columns: [{ ...base, key: 'a.b' }], defaultSort: { key: 'a.b' } }), /chave/);
});

test('F38-TC-002 toda coluna é classificável por padrão (F38 [DEF]); colunas visíveis dependem da permissão', async () => {
  assert.ok(grid.columns.every((column) => column.sortable));
  assert.deepEqual(
    (await visibleColumns(grid, allowAll)).map((column) => column.key),
    ['codigo', 'inicio', 'situacao', 'obs', 'secreto'],
  );
  assert.deepEqual(
    (await visibleColumns(grid, denyAll)).map((column) => column.key),
    ['codigo', 'inicio', 'situacao', 'obs'],
  );
});

test('F38-TC-003 consulta vazia: página 1, 25 por página, ordem padrão', async () => {
  const query = parse('', await visibleColumns(grid, allowAll));
  assert.deepEqual(
    {
      page: query.page,
      pageSize: query.pageSize,
      offset: query.offset,
      limit: query.limit,
      sort: query.sort,
      search: query.search,
      filters: query.filters,
    },
    {
      page: 1,
      pageSize: 25,
      offset: 0,
      limit: 25,
      sort: { key: 'codigo', field: 'code', type: 'text', direction: 'asc' },
      search: null,
      filters: [],
    },
  );
  const page3 = parse('pagina=3&tamanho=10', grid.columns);
  assert.deepEqual([page3.offset, page3.limit], [20, 10]);
});

test('F38-TC-004 página e tamanho inválidos ou repetidos → 400', () => {
  for (const value of ['0', '-1', 'abc', '1.5', '100001', '01']) rejects(`pagina=${value}`, grid.columns, 'invalid-page');
  for (const value of ['7', '50', '0', 'x']) rejects(`tamanho=${value}`, grid.columns, 'invalid-page-size');
  rejects('pagina=1&pagina=2', grid.columns, 'repeated-parameter');
});

test('F38-TC-005 ordenar por coluna oculta dá o MESMO erro de coluna inexistente (não revela a coluna)', async () => {
  const visible = await visibleColumns(grid, denyAll);
  const capture = (query) => {
    try {
      parse(query, visible);
    } catch (error) {
      return { name: error.name, code: error.code, message: error.message, details: error.details };
    }

    return null;
  };
  const hidden = capture('ordem=secreto');
  assert.ok(hidden);
  assert.deepEqual(hidden, capture('ordem=naoexiste'));
  assert.deepEqual(capture('filtro.secreto=x'), capture('filtro.naoexiste=x'));
  assert.equal(parse('ordem=inicio&direcao=desc', visible).sort.field, 'startDate');
});

test('F38-TC-006 direção: asc/desc; sem "ordem", vale para a ordem padrão', () => {
  assert.equal(parse('direcao=desc', grid.columns).sort.direction, 'desc');
  assert.equal(parse('ordem=obs', grid.columns).sort.direction, 'asc');
  rejects('direcao=cima', grid.columns, 'invalid-direction');
});

test('F38-TC-007 busca: normalizada, vazia é ausente, limite de 100, só colunas pesquisáveis VISÍVEIS', async () => {
  assert.deepEqual(parse('busca=%20%20jose%20%20da%20silva%20', grid.columns).search, {
    term: 'jose da silva',
    fields: ['code', 'note', 'restricted'],
  });
  assert.deepEqual(parse('busca=x', await visibleColumns(grid, denyAll)).search.fields, ['code', 'note']);
  assert.equal(parse('busca=%20%20', grid.columns).search, null);
  assert.equal(parse(`busca=${'a'.repeat(100)}`, grid.columns).search.term.length, 100);
  rejects(`busca=${'a'.repeat(101)}`, grid.columns, 'too-long');
  // NFC: "e" + acento combinado vira "é".
  assert.equal(parse(`busca=${encodeURIComponent('José')}`, grid.columns).search.term, 'José');
  const noSearch = grid.columns.filter((column) => !column.searchable);
  rejects('busca=x', noSearch, 'search-unavailable');
});

test('F38-TC-008 filtros: texto, lista (valores do catálogo) e data (de/até, inclusive)', () => {
  const query = parse(
    'filtro.codigo=%20A-1%20&filtro.situacao=ativo&filtro.situacao=afastado&filtro.situacao=ativo&filtro.inicio.de=2024-01-01&filtro.inicio.ate=2024-12-31',
    grid.columns,
  );
  assert.deepEqual(query.filters, [
    { key: 'codigo', field: 'code', type: 'text', value: 'A-1' },
    { key: 'situacao', field: 'status', type: 'list', values: ['active', 'on-leave'] },
    { key: 'inicio', field: 'startDate', type: 'date', from: '2024-01-01', to: '2024-12-31' },
  ]);
  assert.deepEqual(parse('filtro.inicio.ate=2024-02-29', grid.columns).filters[0], {
    key: 'inicio',
    field: 'startDate',
    type: 'date',
    from: null,
    to: '2024-02-29',
  });
  assert.deepEqual(parse('filtro.codigo=&filtro.situacao=', grid.columns).filters, []);
  rejects('filtro.situacao=desligado', grid.columns, 'invalid-filter-value');
  rejects('filtro.inicio.de=01/01/2024', grid.columns, 'invalid-date');
  rejects('filtro.inicio.de=2023-02-29', grid.columns, 'invalid-date');
  rejects('filtro.inicio.de=2024-12-31&filtro.inicio.ate=2024-01-01', grid.columns, 'invalid-range');
  rejects('filtro.inicio=2024-01-01', grid.columns, 'invalid-filter');
  rejects('filtro.codigo.de=x', grid.columns, 'invalid-filter');
  rejects('filtro.codigo=a&filtro.codigo=b', grid.columns, 'repeated-parameter');
  rejects('filtro.obs=x', grid.columns, 'unknown-column'); // coluna sem filtro próprio
  rejects('filtro.inicio.de.x=2024-01-01', grid.columns, 'unknown-column');
  rejects(`filtro.situacao=${Array.from({ length: 21 }, () => 'ativo').join('&filtro.situacao=')}x`, grid.columns, 'invalid-filter-value');
});

test('F38-TC-009 parâmetro desconhecido → 400; na exportação, página e tamanho não existem', () => {
  rejects('limite=10', grid.columns, 'unknown-parameter');
  rejects('pagina=1', grid.columns, 'unknown-parameter', { paged: false });
  rejects('tamanho=5', grid.columns, 'unknown-parameter', { paged: false });
  assert.equal(parse('ordem=obs', grid.columns, { paged: false }).sort.key, 'obs');
});

test('F38-TC-010 projeção: só colunas visíveis, pela chave pt-BR; lista vira o valor pt-BR', async () => {
  const record = { id: 'r1', code: 'A-1', startDate: '2024-03-01', status: 'on-leave', note: null, restricted: 'oculto', extra: 'nunca' };
  assert.deepEqual(projectRow(record, await visibleColumns(grid, denyAll)), {
    id: 'r1',
    codigo: 'A-1',
    inicio: '2024-03-01',
    situacao: 'afastado',
    obs: null,
  });
});

test('F38-TC-011 CSV: BOM, ponto e vírgula, CRLF, aspas, datas dd/mm/aaaa, rótulo da lista', async () => {
  const columns = await visibleColumns(grid, denyAll);
  assert.equal(csvHeader(columns), `${CSV_BOM}Código;Início;Situação;Observação\r\n`);
  const row = { id: 'r1', codigo: 'A;1', inicio: '2024-03-01', situacao: 'afastado', obs: 'diz "oi"\nfim' };
  assert.equal(csvRow(row, columns), '"A;1";01/03/2024;Afastado;"diz ""oi""\nfim"\r\n');
  assert.equal(csvRow({ id: 'r2', codigo: ' x', inicio: null, situacao: null, obs: null }, columns), '" x";;;\r\n');
});

test('F38-TC-012 CSV: injeção de fórmula neutralizada SÓ em texto (= + - @ tab CR); data sai como está', async () => {
  const columns = await visibleColumns(grid, denyAll);
  const line = (codigo) => csvRow({ id: 'r', codigo, inicio: '2024-01-02', situacao: 'ativo', obs: null }, columns);
  assert.equal(line('=SOMA(A1)'), "'=SOMA(A1);02/01/2024;Ativo;\r\n");
  assert.equal(line('+1'), "'+1;02/01/2024;Ativo;\r\n");
  assert.equal(line('-5'), "'-5;02/01/2024;Ativo;\r\n");
  assert.equal(line('@x'), "'@x;02/01/2024;Ativo;\r\n");
  assert.equal(line('\tx'), "'\tx;02/01/2024;Ativo;\r\n"); // depois do apóstrofo a tabulação fica no meio: sem aspas
  assert.equal(line('\rx'), '"\'\rx";02/01/2024;Ativo;\r\n');
  assert.equal(line('a=b'), 'a=b;02/01/2024;Ativo;\r\n');
});

test('F38-TC-013 nome do arquivo e erro de exportação grande com mensagem clara', () => {
  assert.equal(csvFileName('perfis', new Date('2026-10-08T12:00:00Z')), 'rateio-perfis-2026-10-08.csv');
  const error = new ExportTooLargeError(12345, 10000);
  assert.equal(error.code, 'export-too-large');
  assert.equal(error.message, 'A exportação teria 12.345 linhas; o limite é 10.000. Use a busca ou os filtros para reduzir a lista.');
  assert.deepEqual(error.details, { total: 12345, limit: 10000 });
});

test('F38-TC-014 coluna "só dígitos" (ex.: CPF): filtro ignora a pontuação; sem dígito é recusado; só em texto fora da busca', () => {
  const grid = defineGrid({
    id: 'digitos',
    columns: [
      { key: 'nome', label: 'Nome', type: 'text', field: 'name', filter: true, searchable: true },
      { key: 'cpf', label: 'CPF', type: 'text', field: 'cpf', filter: true, digitsOnly: true },
    ],
    defaultSort: { key: 'nome' },
  });
  const query = (text) => parseGridQuery(new URLSearchParams(text), grid.columns, { defaultSort: grid.defaultSort });
  assert.deepEqual(query('filtro.cpf=000.000.001-91').filters, [{ key: 'cpf', field: 'cpf', type: 'text', value: '00000000191' }]);
  assert.deepEqual(query('filtro.cpf=%20%20').filters, []);
  assert.throws(() => query('filtro.cpf=abc'), { code: 'invalid-filter-value' });
  const column = (extra) => ({ key: 'cpf', label: 'CPF', field: 'cpf', digitsOnly: true, ...extra });
  assert.throws(() => defineGrid({ id: 'x', columns: [column({ type: 'date' })], defaultSort: { key: 'cpf' } }), /só dígitos/);
  assert.throws(
    () => defineGrid({ id: 'x', columns: [column({ type: 'text', searchable: true })], defaultSort: { key: 'cpf' } }),
    /só dígitos/,
  );
});
