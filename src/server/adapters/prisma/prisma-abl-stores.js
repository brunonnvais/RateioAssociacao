// Repositório Prisma da E4: lançamentos do ABL (abl_lancamentos) e participantes (abl_participantes). Grupos em JSON (ids);
// centavos em BIGINT; versão otimista; número único por ano (chave única ano + sequência: corrida vira ConcurrencyError).
import { ConcurrencyError } from '../../core/shared/errors.js';
import { isUniqueViolation } from './prisma-context.js';

const PARTICIPANT_FIELDS = ['clienteId', 'grupoId', 'area', 'pctFixo', 'emiteNf', 'pctImposto', 'justificativaNf', 'justificativaExcecao'];

const toParticipant = (row) => ({
  id: row.id,
  ordem: row.ordem,
  ...Object.fromEntries(PARTICIPANT_FIELDS.map((field) => [field, row[field] ?? null])),
  valorNegociadoCentavos: row.valorNegociadoCentavos === null ? null : row.valorNegociadoCentavos.toString(),
  valorBaseCentavos: row.valorBaseCentavos.toString(),
  valorFinalCentavos: row.valorFinalCentavos.toString(),
});

const toLanc = (row, participantes) => ({
  ...row,
  valorTotalCentavos: row.valorTotalCentavos.toString(),
  totalOriginalCentavos:
    row.totalOriginalCentavos === null || row.totalOriginalCentavos === undefined ? null : row.totalOriginalCentavos.toString(),
  grupos: JSON.parse(row.grupos),
  excluidoEm: row.excluidoEm ? row.excluidoEm.toISOString() : null,
  criadoEm: row.criadoEm.toISOString(),
  participantes: participantes.sort((a, b) => a.ordem - b.ordem).map(toParticipant),
});

const lancData = (lanc) => ({
  numero: lanc.numero,
  ano: lanc.ano,
  sequencia: lanc.sequencia,
  mes: lanc.mes,
  descricao: lanc.descricao,
  data: lanc.data,
  valorTotalCentavos: BigInt(lanc.valorTotalCentavos),
  txAdm: lanc.txAdm,
  grupos: JSON.stringify(lanc.grupos),
  situacao: lanc.situacao,
  motivoExclusao: lanc.motivoExclusao ?? null,
  excluidoEm: lanc.excluidoEm ? new Date(lanc.excluidoEm) : null,
  excluidoPor: lanc.excluidoPor ?? null,
  versao: lanc.versao,
  hash: lanc.hash,
  resultado: lanc.resultado,
  criadoEm: new Date(lanc.criadoEm),
  criadoPor: lanc.criadoPor,
  comunicadoTipo: lanc.comunicadoTipo ?? null,
  totalOriginalCentavos:
    lanc.totalOriginalCentavos === null || lanc.totalOriginalCentavos === undefined ? null : BigInt(lanc.totalOriginalCentavos),
});

const participantData = (lancamentoId, p) => ({
  id: p.id,
  lancamentoId,
  ordem: p.ordem,
  ...Object.fromEntries(PARTICIPANT_FIELDS.map((field) => [field, p[field] ?? null])),
  valorNegociadoCentavos: p.valorNegociadoCentavos === null ? null : BigInt(p.valorNegociadoCentavos),
  valorBaseCentavos: BigInt(p.valorBaseCentavos),
  valorFinalCentavos: BigInt(p.valorFinalCentavos),
});

/** @param {{ db: () => import('@prisma/client').PrismaClient }} context */
export function createPrismaAblStore({ db }) {
  const withParticipants = async (rows) => {
    if (rows.length === 0) return [];
    const parts = await db().ablParticipante.findMany({ where: { lancamentoId: { in: rows.map((r) => r.id) } } });
    return rows.map((row) =>
      toLanc(
        row,
        parts.filter((p) => p.lancamentoId === row.id),
      ),
    );
  };
  return Object.freeze({
    async listByMonth(mes) {
      return withParticipants(await db().ablLancamento.findMany({ where: { mes }, orderBy: { sequencia: 'asc' } }));
    },
    async get(id) {
      const row = await db().ablLancamento.findUnique({ where: { id } });
      return row ? (await withParticipants([row]))[0] : null;
    },
    async lastSequence(ano) {
      const row = await db().ablLancamento.findFirst({ where: { ano }, orderBy: { sequencia: 'desc' }, select: { sequencia: true } });
      return row?.sequencia ?? 0;
    },
    async insert(lanc, participantes) {
      try {
        await db().ablLancamento.create({ data: { id: lanc.id, ...lancData(lanc) } });
      } catch (error) {
        if (isUniqueViolation(error)) throw new ConcurrencyError();
        throw error;
      }

      await db().ablParticipante.createMany({ data: participantes.map((p) => participantData(lanc.id, p)) });
    },
    async update(lanc, participantes, expectedVersao) {
      const { count } = await db().ablLancamento.updateMany({ where: { id: lanc.id, versao: expectedVersao }, data: lancData(lanc) });
      if (count === 0) throw new ConcurrencyError();
      await db().ablParticipante.deleteMany({ where: { lancamentoId: lanc.id } });
      await db().ablParticipante.createMany({ data: participantes.map((p) => participantData(lanc.id, p)) });
    },
  });
}
