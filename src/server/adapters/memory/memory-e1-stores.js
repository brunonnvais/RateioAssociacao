// Repositórios em memória da E1 (cadastros, parâmetros e competência), para os testes rápidos. Mesmo contrato dos
// repositórios Prisma (adapters/prisma/prisma-e1-stores.js), que os testes de integração da E1 exercitam no MySQL.
import { transactional } from './memory-transaction.js';
import { ConcurrencyError, ValidationError } from '../../core/shared/errors.js';

const copy = (value) => structuredClone(value);
const fold = (value) => String(value).normalize('NFC').toLocaleUpperCase('pt-BR');

export function createMemoryRegistryStore() {
  const groups = new Map();
  const clients = new Map(); // id → cliente com grupos, fiscal, códigos e aliases
  const contacts = new Map(); // clienteId → [{ nome, email }]

  return Object.freeze({
    ...transactional([groups, clients, contacts]),
    async listGroups() {
      return [...groups.values()].map(copy);
    },
    async getGroup(id) {
      return groups.has(id) ? copy(groups.get(id)) : null;
    },
    async saveGroup(group, expectedVersion) {
      if (expectedVersion === null) {
        if ([...groups.values()].some((g) => g.code === group.code)) {
          throw new ValidationError('duplicate-code', 'Já existe um grupo com este código.', { field: 'codigo' });
        }
      } else if (groups.get(group.id)?.version !== expectedVersion) {
        throw new ConcurrencyError();
      }

      groups.set(group.id, copy(group));
    },
    async listClients() {
      return [...clients.values()].map(copy);
    },
    async getClient(id) {
      return clients.has(id) ? copy(clients.get(id)) : null;
    },
    async findClientByShortName(name) {
      return copy([...clients.values()].find((c) => fold(c.shortName) === fold(name)) ?? null);
    },
    async findClientByCnpj(cnpj) {
      return copy([...clients.values()].find((c) => c.cnpj === cnpj) ?? null);
    },
    async findAlias(origem, texto) {
      for (const client of clients.values()) {
        if (client.aliases.some((a) => a.origem === origem && a.texto === texto)) return { clientId: client.id };
      }

      return null;
    },
    async saveClient(client, expectedVersion) {
      if (expectedVersion !== null && clients.get(client.id)?.version !== expectedVersion) throw new ConcurrencyError();
      if (expectedVersion === null && clients.has(client.id)) throw new ConcurrencyError();
      for (const other of clients.values()) {
        if (other.id === client.id) continue;
        if (fold(other.shortName) === fold(client.shortName)) {
          throw new ValidationError('duplicate-name', 'Já existe um cliente com este nome.', { field: 'nome' });
        }

        if (client.cnpj && other.cnpj === client.cnpj)
          throw new ValidationError('duplicate-cnpj', 'Já existe um cliente com este CNPJ.', { field: 'cnpj' });
      }

      // DA-53: o código é dado na criação (o próximo da sequência) e nunca muda depois.
      const codigo =
        expectedVersion === null ? Math.max(0, ...[...clients.values()].map((c) => c.codigo)) + 1 : clients.get(client.id).codigo;
      clients.set(client.id, copy({ ...client, codigo }));
    },
    async getContacts(clientId) {
      return copy(contacts.get(clientId) ?? []);
    },
    async setContacts(clientId, list) {
      contacts.set(clientId, copy(list));
    },
  });
}

export function createMemoryParameterStore() {
  const values = new Map();
  const tables = new Map();
  return Object.freeze({
    ...transactional([values, tables]),
    async listValues(key) {
      return [...values.values()].filter((v) => key === undefined || v.chave === key).map(copy);
    },
    async insertValue(value) {
      values.set(value.id, copy(value));
    },
    async closeValue(id, fim) {
      values.set(id, { ...values.get(id), fim });
    },
    // DA-48: cancelar não apaga; marca a situação e quem/quando.
    async cancelValue(id, { canceladaEm, canceladaPor, motivoCancelamento }) {
      values.set(id, { ...values.get(id), situacao: 'CANCELADA', canceladaEm, canceladaPor, motivoCancelamento });
    },
    async listDistributions(key) {
      return [...tables.values()].filter((t) => key === undefined || t.chave === key).map(copy);
    },
    async insertDistribution(table) {
      tables.set(table.id, copy({ ...table, itens: [...table.itens].sort((a, b) => a.ordem - b.ordem) }));
    },
    async closeDistribution(id, fim) {
      tables.set(id, { ...tables.get(id), fim });
    },
    async cancelDistribution(id, { canceladaEm, canceladaPor, motivoCancelamento }) {
      tables.set(id, { ...tables.get(id), situacao: 'CANCELADA', canceladaEm, canceladaPor, motivoCancelamento });
    },
  });
}

export function createMemoryCompetenceStore() {
  const competences = new Map(); // mes → { id, mes, criadoEm, rateios: [{ id, rateio, estado, version }] }
  const adjustments = new Map();
  return Object.freeze({
    ...transactional([competences, adjustments]),
    async list() {
      return [...competences.values()].map(copy);
    },
    async getByMonth(month) {
      return competences.has(month) ? copy(competences.get(month)) : null;
    },
    async insert(competence) {
      if (competences.has(competence.mes)) throw new ConcurrencyError();
      competences.set(competence.mes, copy(competence));
    },
    async updateState(rateioId, estado, expectedVersion) {
      for (const competence of competences.values()) {
        const entry = competence.rateios.find((r) => r.id === rateioId);
        if (!entry) continue;
        if (entry.version !== expectedVersion) throw new ConcurrencyError();
        entry.estado = estado;
        entry.version += 1;
        return;
      }

      throw new ConcurrencyError();
    },
    async getRateioById(rateioId) {
      for (const competence of competences.values()) {
        const entry = competence.rateios.find((r) => r.id === rateioId);
        if (entry) return { ...copy(entry), mes: competence.mes };
      }

      return null;
    },
    async listAdjustments(rateioId) {
      return [...adjustments.values()]
        .filter((a) => a.competenciaRateioId === rateioId)
        .sort((a, b) => a.criadoEm.localeCompare(b.criadoEm))
        .map(copy);
    },
    async getAdjustment(id) {
      return adjustments.has(id) ? copy(adjustments.get(id)) : null;
    },
    async insertAdjustment(adjustment) {
      adjustments.set(adjustment.id, copy({ mesReferencia: null, ...adjustment }));
    },
    async markAdjustmentRemoved(id, { excluidoPor, excluidoEm, motivoExclusao }) {
      adjustments.set(id, { ...adjustments.get(id), excluidoPor, excluidoEm, motivoExclusao });
    },
  });
}
