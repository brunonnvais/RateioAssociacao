// Listas da tela "Aprovações" no grid padrão, em memória (poucas dezenas de pedidos por pessoa). Base: PeopleFlow b1.
//   - "decidir": pedidos pendentes que esta pessoa pode decidir (nunca os que ela gerou, salvo a autoaprovação da
//     homologação, DA-83);
//   - "minhas": pedidos que esta pessoa gerou, em qualquer situação.
// CSV das linhas visíveis; quem vê a lista é quem pode decidir ou quem gerou, por isso sem permissão extra.
import { CSV_MAX_ROWS, csvFileName, csvHeader, csvRow } from '../grid/csv.js';
import { ExportTooLargeError, defineGrid, parseGridQuery, projectRow } from '../grid/grid.js';
import { countMatching, pageOf } from '../grid/in-memory.js';
import { ValidationError } from '../shared/errors.js';
import { operationLabelOf, stepsSummary } from './approval-presenter.js';

export const APPROVAL_GRID = defineGrid({
  id: 'aprovacoes',
  columns: [
    { key: 'oque', label: 'O quê', type: 'text', field: 'label', filter: true, searchable: true, principal: true },
    { key: 'operacao', label: 'Operação', type: 'text', field: 'operationLabel', filter: true, searchable: true, secondary: true },
    { key: 'solicitante', label: 'Pedido por', type: 'text', field: 'requester', filter: true, searchable: true },
    { key: 'pedidoem', label: 'Pedido em', type: 'date', field: 'requestedDate', filter: true },
    { key: 'aprovacao', label: 'Aprovação', type: 'text', field: 'steps', filter: true, searchable: true, secondary: true },
    {
      key: 'situacao',
      label: 'Situação',
      type: 'list',
      field: 'status',
      filter: true,
      options: [
        { value: 'pendente', stored: 'pending', label: 'Pendente', tone: 'pendente' },
        { value: 'aprovada', stored: 'approved', label: 'Aprovada', tone: 'aprovada' },
        { value: 'reprovada', stored: 'rejected', label: 'Reprovada', tone: 'reprovada' },
      ],
    },
  ],
  defaultSort: { key: 'pedidoem', direction: 'desc' },
});

/** Data (AAAA-MM-DD) no fuso de São Paulo, para ordenar e filtrar por dia. */
const saoPauloDate = (iso) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date(iso));

const toRow = (request) => ({
  id: request.id,
  label: request.label,
  operationLabel: operationLabelOf(request),
  requester: request.requestedByLogin ?? '—',
  requestedDate: saoPauloDate(request.requestedAt),
  steps: stepsSummary(request),
  status: request.status,
  requestedAt: request.requestedAt,
});

/** @param {{ approvals: ReturnType<typeof import('./approval-service.js').createApprovalService> }} deps */
export function createApprovalListService({ approvals }) {
  const columns = APPROVAL_GRID.columns;
  const fields = columns.map((column) => column.field);

  async function records(identity, list) {
    if (!['decidir', 'minhas'].includes(list)) {
      throw new ValidationError('invalid-list', 'Lista inválida (decidir ou minhas).', { field: 'lista' });
    }

    const requests = list === 'decidir' ? await approvals.listForDecision(identity) : await approvals.listMine(identity);
    // Desempate estável: mais recente primeiro dentro do mesmo dia (o id ordena na ordem de chegada).
    const sorted = requests.sort((a, b) => (a.requestedAt < b.requestedAt ? 1 : a.requestedAt > b.requestedAt ? -1 : 0));
    return sorted.map((request, index) => ({ ...toRow(request), id: request.id, order: String(index).padStart(6, '0') }));
  }

  /** O id da linha vai para o link "Abrir"; a ordenação por data desempata pela chegada (order). */
  const sortable = (rows) => rows.map((row) => ({ ...row, rowId: row.id, id: row.order }));
  const restoreId = (row, all) => ({ ...row, id: all.find((candidate) => candidate.order === row.id)?.rowId ?? row.id });

  return Object.freeze({
    async list(identity, list, entries) {
      const all = sortable(await records(identity, list));
      const query = parseGridQuery(entries, columns, { defaultSort: APPROVAL_GRID.defaultSort });
      return {
        columns,
        rows: pageOf(all, { ...query, fields }).map((row) => projectRow(restoreId(row, all), columns)),
        page: query.page,
        pageSize: query.pageSize,
        total: countMatching(all, query),
        sort: { key: query.sort.key, direction: query.sort.direction },
      };
    },

    async exportCsv(identity, list, entries, { now = new Date() } = {}) {
      const all = sortable(await records(identity, list));
      const query = parseGridQuery(entries, columns, { defaultSort: APPROVAL_GRID.defaultSort, paged: false });
      const total = countMatching(all, query);
      if (total > CSV_MAX_ROWS) throw new ExportTooLargeError(total, CSV_MAX_ROWS);
      const rows = pageOf(all, { ...query, fields, offset: 0, limit: total });
      return {
        fileName: csvFileName(`${APPROVAL_GRID.id}-${list}`, now),
        total,
        async *chunks() {
          yield csvHeader(columns);
          yield rows.map((row) => csvRow(projectRow(row, columns), columns)).join('');
        },
      };
    },
  });
}
