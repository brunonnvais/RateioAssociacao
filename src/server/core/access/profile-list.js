// F35 × F38 — Lista de perfis de acesso no grid padrão. A lista é pequena (poucas dezenas de perfis): ordenação, filtro,
// busca e paginação acontecem no servidor, em memória, com a mesma consulta de grid validada (core/grid).
// CSV (F-07: todo grid exporta, respeitando a permissão): "perfis × ver" + "perfis × exportar" (P-64 provisória: só o ADMIN).
import { CSV_MAX_ROWS, csvFileName, csvHeader, csvRow } from '../grid/csv.js';
import { ExportTooLargeError, defineGrid, parseGridQuery, projectRow, visibleColumns } from '../grid/grid.js';
import { countMatching, pageOf } from '../grid/in-memory.js';

export const PROFILE_GRID = defineGrid({
  id: 'perfis',
  columns: [
    { key: 'codigo', label: 'Código', type: 'text', field: 'code', filter: true, searchable: true, principal: true },
    { key: 'nome', label: 'Nome', type: 'text', field: 'name', filter: true, searchable: true },
    {
      key: 'situacao',
      label: 'Situação',
      type: 'list',
      field: 'status',
      filter: true,
      options: [
        { value: 'ativo', stored: 'active', label: 'Ativo' },
        { value: 'inativo', stored: 'inactive', label: 'Inativo' },
      ],
    },
    {
      key: 'tipo',
      label: 'Tipo',
      type: 'list',
      field: 'kind',
      filter: true,
      options: [
        { value: 'oficial', stored: 'official', label: 'Oficial (da especificação)' },
        { value: 'criado', stored: 'custom', label: 'Criado na aplicação' },
      ],
    },
  ],
  defaultSort: { key: 'codigo', direction: 'asc' },
});

const MODULE = 'access-profiles';

/** @param {{ store: { listProfiles(): Promise<object[]> }, authorizer: object }} deps */
export function createProfileListService({ store, authorizer }) {
  const columnsFor = (identity) => visibleColumns(PROFILE_GRID, (module, action) => authorizer.can(identity, module, action));
  const records = async () =>
    (await store.listProfiles()).map((profile) => ({
      id: profile.id,
      code: profile.code,
      name: profile.name,
      status: profile.active ? 'active' : 'inactive',
      kind: profile.systemKey ? 'official' : 'custom',
    }));

  return Object.freeze({
    async list(identity, entries) {
      await authorizer.ensure(identity, MODULE, 'view');
      const columns = await columnsFor(identity);
      const query = parseGridQuery(entries, columns, { defaultSort: PROFILE_GRID.defaultSort });
      const all = await records();
      const fields = columns.map((column) => column.field);
      return {
        columns,
        rows: pageOf(all, { ...query, fields }).map((row) => projectRow(row, columns)),
        page: query.page,
        pageSize: query.pageSize,
        total: countMatching(all, query),
        sort: { key: query.sort.key, direction: query.sort.direction },
        canExport: await authorizer.can(identity, MODULE, 'export'),
        canCreate: await authorizer.can(identity, MODULE, 'create'),
      };
    },

    /**
     * CSV das linhas que atendem à busca e aos filtros, na ordem atual, só com as colunas visíveis (mesmo padrão do F38).
     * @returns {Promise<{ fileName: string, total: number, chunks: () => AsyncGenerator<string> }>}
     */
    async exportCsv(identity, entries, { now = new Date() } = {}) {
      await authorizer.ensure(identity, MODULE, 'view');
      await authorizer.ensure(identity, MODULE, 'export');
      const columns = await columnsFor(identity);
      const query = parseGridQuery(entries, columns, { defaultSort: PROFILE_GRID.defaultSort, paged: false });
      const all = await records();
      const total = countMatching(all, query);
      if (total > CSV_MAX_ROWS) {
        throw new ExportTooLargeError(total, CSV_MAX_ROWS);
      }

      const rows = pageOf(all, { ...query, fields: columns.map((column) => column.field), offset: 0, limit: total });
      return {
        fileName: csvFileName(PROFILE_GRID.id, now),
        total,
        async *chunks() {
          yield csvHeader(columns);
          yield rows.map((row) => csvRow(projectRow(row, columns), columns)).join('');
        },
      };
    },
  });
}
