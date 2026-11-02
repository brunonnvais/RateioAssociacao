// Repositórios Prisma/MySQL da E1 (cadastros, parâmetros e competência). Mesmo contrato dos repositórios em memória
// (adapters/memory/memory-e1-stores.js). Cliente gravado como agregado: os filhos (grupos, fiscal, códigos, aliases) são
// substituídos de uma vez, na transação de quem chama. Versão otimista no cliente, no grupo e no estado do rateio.
import { ConcurrencyError, ValidationError } from '../../core/shared/errors.js';
import { isUniqueViolation } from './prisma-context.js';

const iso = (date) => (date ? date.toISOString() : null);
const CLIENT_INCLUDE = Object.freeze({ grupos: true, fiscal: true, codigos: true, aliases: true });

const toGroup = ({ id, code, name, active, version }) => ({ id, code, name, active, version });
const toClient = (row) => ({
  id: row.id,
  codigo: row.codigo,
  shortName: row.shortName,
  legalName: row.legalName,
  cnpj: row.cnpj,
  active: row.active,
  version: row.version,
  grupos: row.grupos.map(({ grupoId, inicio, fim }) => ({ grupoId, inicio, fim })).sort((a, b) => a.inicio.localeCompare(b.inicio)),
  fiscal: row.fiscal
    .map(({ emiteNf, pctImposto, inicio, fim }) => ({ emiteNf, pctImposto, inicio, fim }))
    .sort((a, b) => a.inicio.localeCompare(b.inicio)),
  codigos: row.codigos
    .map(({ rateio, tipo, codigo, inicio, fim }) => ({ rateio, tipo, codigo, inicio, fim }))
    .sort((a, b) => a.inicio.localeCompare(b.inicio)),
  aliases: row.aliases
    .map(({ origem, texto }) => ({ origem, texto }))
    .sort((a, b) => `${a.origem}${a.texto}`.localeCompare(`${b.origem}${b.texto}`)),
});

function uniqueError(error) {
  if (isUniqueViolation(error, 'short_name'))
    return new ValidationError('duplicate-name', 'Já existe um cliente com este nome.', { field: 'nome' });
  if (isUniqueViolation(error, 'cnpj'))
    return new ValidationError('duplicate-cnpj', 'Já existe um cliente com este CNPJ.', { field: 'cnpj' });
  if (isUniqueViolation(error, 'texto') || isUniqueViolation(error, 'origem')) {
    return new ValidationError('alias-taken', 'Um dos nomes nas planilhas já é de outro cliente.', { field: 'aliases' });
  }

  if (isUniqueViolation(error, 'code'))
    return new ValidationError('duplicate-code', 'Já existe um grupo com este código.', { field: 'codigo' });
  return null;
}

/** @param {{ db: () => import('@prisma/client').PrismaClient, newId?: () => string }} context */
export function createPrismaRegistryStore({ db }, { newId = () => globalThis.crypto.randomUUID() } = {}) {
  return Object.freeze({
    async listGroups() {
      return (await db().grupo.findMany()).map(toGroup);
    },
    async getGroup(id) {
      const row = await db().grupo.findUnique({ where: { id } });
      return row ? toGroup(row) : null;
    },
    async saveGroup(group, expectedVersion) {
      try {
        if (expectedVersion === null) {
          await db().grupo.create({ data: group });
          return;
        }

        const { count } = await db().grupo.updateMany({
          where: { id: group.id, version: expectedVersion },
          data: { name: group.name, active: group.active, version: group.version },
        });
        if (count === 0) throw new ConcurrencyError();
      } catch (error) {
        throw uniqueError(error) ?? error;
      }
    },
    async listClients() {
      return (await db().cliente.findMany({ include: CLIENT_INCLUDE })).map(toClient);
    },
    async getClient(id) {
      const row = await db().cliente.findUnique({ where: { id }, include: CLIENT_INCLUDE });
      return row ? toClient(row) : null;
    },
    /** Comparação sem diferenciar maiúsculas pela collation da coluna (utf8mb4_0900_as_ci). */
    async findClientByShortName(name) {
      const row = await db().cliente.findFirst({ where: { shortName: name }, include: CLIENT_INCLUDE });
      return row ? toClient(row) : null;
    },
    async findClientByCnpj(cnpj) {
      const row = await db().cliente.findUnique({ where: { cnpj }, include: CLIENT_INCLUDE });
      return row ? toClient(row) : null;
    },
    async findAlias(origem, texto) {
      const row = await db().clienteAlias.findUnique({ where: { origem_texto: { origem, texto } } });
      return row ? { clientId: row.clienteId } : null;
    },
    async saveClient(client, expectedVersion) {
      const data = {
        shortName: client.shortName,
        legalName: client.legalName,
        cnpj: client.cnpj,
        active: client.active,
        version: client.version,
      };
      try {
        if (expectedVersion === null) {
          // DA-53: código próprio, o próximo da sequência; o FOR UPDATE trava o fim do índice e serializa duas criações.
          const [{ ultimo }] = await db().$queryRaw`SELECT COALESCE(MAX(codigo), 0) AS ultimo FROM clientes FOR UPDATE`;
          await db().cliente.create({ data: { id: client.id, codigo: Number(ultimo) + 1, ...data } });
        } else {
          const { count } = await db().cliente.updateMany({ where: { id: client.id, version: expectedVersion }, data });
          if (count === 0) throw new ConcurrencyError();
          for (const model of ['clienteGrupo', 'clienteFiscal', 'clienteCodigo', 'clienteAlias']) {
            await db()[model].deleteMany({ where: { clienteId: client.id } });
          }
        }

        const clienteId = client.id;
        if (client.grupos.length)
          await db().clienteGrupo.createMany({ data: client.grupos.map((g) => ({ id: newId(), clienteId, ...g })) });
        if (client.fiscal.length)
          await db().clienteFiscal.createMany({ data: client.fiscal.map((f) => ({ id: newId(), clienteId, ...f })) });
        if (client.codigos.length)
          await db().clienteCodigo.createMany({ data: client.codigos.map((c) => ({ id: newId(), clienteId, ...c })) });
        if (client.aliases.length)
          await db().clienteAlias.createMany({ data: client.aliases.map((a) => ({ id: newId(), clienteId, ...a })) });
      } catch (error) {
        throw uniqueError(error) ?? error;
      }
    },
    async getContacts(clientId) {
      return (await db().clienteContato.findMany({ where: { clienteId: clientId }, orderBy: { nome: 'asc' } })).map(({ nome, email }) => ({
        nome,
        email,
      }));
    },
    async setContacts(clientId, list) {
      await db().clienteContato.deleteMany({ where: { clienteId: clientId } });
      if (list.length) await db().clienteContato.createMany({ data: list.map((c) => ({ id: newId(), clienteId: clientId, ...c })) });
    },
  });
}

const toValue = (row) => ({ ...row, criadoEm: iso(row.criadoEm), canceladaEm: iso(row.canceladaEm) });
const cancelData = ({ canceladaEm, canceladaPor, motivoCancelamento }) => ({
  situacao: 'CANCELADA',
  canceladaEm: new Date(canceladaEm),
  canceladaPor,
  motivoCancelamento,
});

/** @param {{ db: () => import('@prisma/client').PrismaClient }} context */
export function createPrismaParameterStore({ db }) {
  return Object.freeze({
    async listValues(key) {
      return (await db().parametroValor.findMany({ where: key === undefined ? {} : { chave: key } })).map(toValue);
    },
    async insertValue(value) {
      await db().parametroValor.create({ data: { ...value, criadoEm: new Date(value.criadoEm) } });
    },
    async closeValue(id, fim) {
      await db().parametroValor.update({ where: { id }, data: { fim } });
    },
    async cancelValue(id, info) {
      await db().parametroValor.update({ where: { id }, data: cancelData(info) });
    },
    async listDistributions(key) {
      const rows = await db().distribuicao.findMany({
        where: key === undefined ? {} : { chave: key },
        include: { itens: { orderBy: { ordem: 'asc' } } },
      });
      return rows.map((row) => ({
        ...toValue(row),
        itens: row.itens.map(({ id, clienteId, percentual, extras, ordem }) => ({ id, clienteId, percentual, extras, ordem })),
      }));
    },
    async insertDistribution(table) {
      const { itens, ...rest } = table;
      await db().distribuicao.create({ data: { ...rest, criadoEm: new Date(rest.criadoEm) } });
      await db().distribuicaoItem.createMany({
        data: itens.map(({ id, clienteId, percentual, extras, ordem }) => ({
          id,
          distribuicaoId: table.id,
          clienteId,
          percentual,
          extras,
          ordem,
        })),
      });
    },
    async closeDistribution(id, fim) {
      await db().distribuicao.update({ where: { id }, data: { fim } });
    },
    async cancelDistribution(id, info) {
      await db().distribuicao.update({ where: { id }, data: cancelData(info) });
    },
  });
}

const toAdjustment = (row) => ({
  ...row,
  valorCentavos: row.valorCentavos === null ? null : row.valorCentavos.toString(),
  criadoEm: iso(row.criadoEm),
  excluidoEm: iso(row.excluidoEm),
});

/** @param {{ db: () => import('@prisma/client').PrismaClient }} context */
export function createPrismaCompetenceStore({ db }) {
  const toCompetence = (row) => ({
    id: row.id,
    mes: row.mes,
    criadoEm: iso(row.criadoEm),
    rateios: row.rateios.map(({ id, rateio, estado, version }) => ({ id, rateio, estado, version })),
  });
  return Object.freeze({
    async list() {
      return (await db().competencia.findMany({ include: { rateios: true } })).map(toCompetence);
    },
    async getByMonth(month) {
      const row = await db().competencia.findUnique({ where: { mes: month }, include: { rateios: true } });
      return row ? toCompetence(row) : null;
    },
    async insert(competence) {
      try {
        await db().competencia.create({ data: { id: competence.id, mes: competence.mes, criadoEm: new Date(competence.criadoEm) } });
      } catch (error) {
        if (isUniqueViolation(error, 'mes')) throw new ConcurrencyError();
        throw error;
      }

      await db().competenciaRateio.createMany({ data: competence.rateios.map((r) => ({ ...r, competenciaId: competence.id })) });
    },
    async updateState(rateioId, estado, expectedVersion) {
      const { count } = await db().competenciaRateio.updateMany({
        where: { id: rateioId, version: expectedVersion },
        data: { estado, version: { increment: 1 } },
      });
      if (count === 0) throw new ConcurrencyError();
    },
    async getRateioById(rateioId) {
      const row = await db().competenciaRateio.findUnique({ where: { id: rateioId }, include: { competencia: true } });
      return row ? { id: row.id, rateio: row.rateio, estado: row.estado, version: row.version, mes: row.competencia.mes } : null;
    },
    async listAdjustments(rateioId) {
      return (await db().ajuste.findMany({ where: { competenciaRateioId: rateioId }, orderBy: { criadoEm: 'asc' } })).map(toAdjustment);
    },
    async getAdjustment(id) {
      const row = await db().ajuste.findUnique({ where: { id } });
      return row ? toAdjustment(row) : null;
    },
    async insertAdjustment(adjustment) {
      await db().ajuste.create({
        data: {
          ...adjustment,
          valorCentavos: adjustment.valorCentavos === null ? null : BigInt(adjustment.valorCentavos),
          criadoEm: new Date(adjustment.criadoEm),
          excluidoEm: null,
        },
      });
    },
    async markAdjustmentRemoved(id, { excluidoPor, excluidoEm, motivoExclusao }) {
      await db().ajuste.update({ where: { id }, data: { excluidoPor, excluidoEm: new Date(excluidoEm), motivoExclusao } });
    },
  });
}
