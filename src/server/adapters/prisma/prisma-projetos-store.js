// Repositório Prisma dos projetos (NSI-36): tabelas `projetos`, `projeto_etapas` e `projeto_diario`. Datas do dia em
// AAAA-MM-DD (coluna DATE), instantes em ISO; centavos em BIGINT; versão otimista no projeto. Mesmo contrato do repositório em
// memória (adapters/memory/memory-projetos-store.js). Nada é apagado: o diário só é anulado.
import { ConcurrencyError } from '../../core/shared/errors.js';

const toDay = (iso) => (iso ? new Date(`${iso}T00:00:00.000Z`) : null);
const fromDay = (date) => (date ? date.toISOString().slice(0, 10) : null);
const fromInstant = (date) => (date ? date.toISOString() : null);
const isUniqueViolation = (error) => error?.code === 'P2002';

const fromRow = (row) =>
  row && {
    id: row.id,
    codigo: row.codigo,
    nome: row.nome,
    descricao: row.descricao,
    area: row.area,
    responsavel: row.responsavel,
    patrocinador: row.patrocinador,
    prioridade: row.prioridade,
    inicioPrevisto: fromDay(row.inicioPrevisto),
    terminoPrevisto: fromDay(row.terminoPrevisto),
    terminoReal: fromDay(row.terminoReal),
    orcamentoPrevistoCentavos: Number(row.orcamentoPrevistoCentavos),
    orcamentoRealCentavos: Number(row.orcamentoRealCentavos),
    proximaEntrega: row.proximaEntrega,
    statusManual: row.statusManual,
    statusMotivo: row.statusMotivo,
    situacao: row.situacao,
    motivoSituacao: row.motivoSituacao,
    versao: row.versao,
    criadoEm: row.criadoEm.toISOString(),
    criadoPor: row.criadoPor,
    atualizadoEm: row.atualizadoEm.toISOString(),
    atualizadoPor: row.atualizadoPor,
  };

const toData = (p) => ({
  codigo: p.codigo ?? null,
  nome: p.nome,
  descricao: p.descricao ?? null,
  area: p.area ?? null,
  responsavel: p.responsavel ?? null,
  patrocinador: p.patrocinador ?? null,
  prioridade: p.prioridade ?? 'MEDIA',
  inicioPrevisto: toDay(p.inicioPrevisto),
  terminoPrevisto: toDay(p.terminoPrevisto),
  terminoReal: toDay(p.terminoReal),
  orcamentoPrevistoCentavos: BigInt(p.orcamentoPrevistoCentavos ?? 0),
  orcamentoRealCentavos: BigInt(p.orcamentoRealCentavos ?? 0),
  proximaEntrega: p.proximaEntrega ?? null,
  statusManual: p.statusManual ?? null,
  statusMotivo: p.statusMotivo ?? null,
  situacao: p.situacao,
  motivoSituacao: p.motivoSituacao ?? null,
  versao: p.versao,
  criadoEm: new Date(p.criadoEm),
  criadoPor: p.criadoPor,
  atualizadoEm: new Date(p.atualizadoEm),
  atualizadoPor: p.atualizadoPor,
});

const etapaFromRow = (row) => ({
  projetoId: row.projetoId,
  ordem: row.ordem,
  responsavel: row.responsavel,
  inicio: fromDay(row.inicio),
  fim: fromDay(row.fim),
  pct: row.pct,
  observacao: row.observacao,
  concluidaEm: fromDay(row.concluidaEm),
});

const etapaData = (e) => ({
  responsavel: e.responsavel ?? null,
  inicio: toDay(e.inicio),
  fim: toDay(e.fim),
  pct: e.pct,
  observacao: e.observacao ?? null,
  concluidaEm: toDay(e.concluidaEm),
});

const diarioFromRow = (row) => ({
  id: row.id,
  projetoId: row.projetoId,
  data: fromDay(row.data),
  tipo: row.tipo,
  texto: row.texto,
  resolvidoEm: fromDay(row.resolvidoEm),
  anuladoEm: fromInstant(row.anuladoEm),
  anuladoPor: row.anuladoPor,
  motivoAnulacao: row.motivoAnulacao,
  criadoEm: row.criadoEm.toISOString(),
  criadoPor: row.criadoPor,
});

const diarioData = (d) => ({
  data: toDay(d.data),
  tipo: d.tipo,
  texto: d.texto,
  resolvidoEm: toDay(d.resolvidoEm),
  anuladoEm: d.anuladoEm ? new Date(d.anuladoEm) : null,
  anuladoPor: d.anuladoPor ?? null,
  motivoAnulacao: d.motivoAnulacao ?? null,
});

const DIARIO_ORDER = [{ data: 'desc' }, { criadoEm: 'desc' }, { id: 'asc' }];

/** @param {{ db: () => import('@prisma/client').PrismaClient }} context */
export function createPrismaProjetosStore({ db }) {
  return Object.freeze({
    async list() {
      return (await db().projeto.findMany()).map(fromRow);
    },
    async get(id) {
      return fromRow(await db().projeto.findUnique({ where: { id } }));
    },
    async create(projeto) {
      try {
        await db().projeto.create({ data: { id: projeto.id, ...toData(projeto) } });
      } catch (error) {
        // Dois cadastros ao mesmo tempo pegaram o mesmo código GEP-NNN: o segundo recarrega e tenta de novo.
        if (isUniqueViolation(error)) throw new ConcurrencyError();
        throw error;
      }
    },
    async update(projeto, expectedVersion) {
      const { count } = await db().projeto.updateMany({ where: { id: projeto.id, versao: expectedVersion }, data: toData(projeto) });
      if (count === 0) throw new ConcurrencyError();
    },
    async etapasOf(projetoId) {
      return (await db().projetoEtapa.findMany({ where: { projetoId }, orderBy: { ordem: 'asc' } })).map(etapaFromRow);
    },
    async allEtapas() {
      return (await db().projetoEtapa.findMany()).map(etapaFromRow);
    },
    async saveEtapa(projetoId, ordem, etapa) {
      await db().projetoEtapa.upsert({
        where: { projetoId_ordem: { projetoId, ordem } },
        create: { projetoId, ordem, ...etapaData(etapa) },
        update: etapaData(etapa),
      });
    },
    async diarioOf(projetoId) {
      return (await db().projetoDiario.findMany({ where: { projetoId }, orderBy: DIARIO_ORDER })).map(diarioFromRow);
    },
    async allDiario() {
      return (await db().projetoDiario.findMany({ orderBy: DIARIO_ORDER })).map(diarioFromRow);
    },
    async addDiario(entrada) {
      await db().projetoDiario.create({
        data: {
          id: entrada.id,
          projetoId: entrada.projetoId,
          criadoEm: new Date(entrada.criadoEm),
          criadoPor: entrada.criadoPor,
          ...diarioData(entrada),
        },
      });
    },
    async updateDiario(entrada) {
      await db().projetoDiario.update({ where: { id: entrada.id }, data: diarioData(entrada) });
    },
  });
}
