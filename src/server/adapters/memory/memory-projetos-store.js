// Repositório em memória dos projetos (NSI-36), para os testes rápidos. Mesmo contrato do Prisma
// (adapters/prisma/prisma-projetos-store.js): versão otimista no projeto; etapas por (projeto, ordem); diário sem apagar.
import { transactional } from './memory-transaction.js';
import { ConcurrencyError } from '../../core/shared/errors.js';

const copy = (value) => structuredClone(value);
const byOrder = (a, b) => a.ordem - b.ordem;
const byDate = (a, b) => b.data.localeCompare(a.data) || b.criadoEm.localeCompare(a.criadoEm) || a.id.localeCompare(b.id);

export function createMemoryProjetosStore() {
  const rows = new Map();
  const etapas = new Map();
  const diario = new Map();
  return Object.freeze({
    ...transactional([rows, etapas, diario]),
    async list() {
      return [...rows.values()].map(copy);
    },
    async get(id) {
      return rows.has(id) ? copy(rows.get(id)) : null;
    },
    async create(projeto) {
      if (rows.has(projeto.id)) throw new ConcurrencyError();
      if (projeto.codigo && [...rows.values()].some((p) => p.codigo === projeto.codigo)) throw new ConcurrencyError();
      rows.set(projeto.id, copy(projeto));
    },
    async update(projeto, expectedVersion) {
      if (rows.get(projeto.id)?.versao !== expectedVersion) throw new ConcurrencyError();
      rows.set(projeto.id, copy(projeto));
    },
    async etapasOf(projetoId) {
      return [...etapas.values()]
        .filter((e) => e.projetoId === projetoId)
        .sort(byOrder)
        .map(copy);
    },
    async allEtapas() {
      return [...etapas.values()].map(copy);
    },
    async saveEtapa(projetoId, ordem, etapa) {
      etapas.set(`${projetoId}:${ordem}`, copy({ ...etapa, projetoId, ordem }));
    },
    async diarioOf(projetoId) {
      return [...diario.values()]
        .filter((d) => d.projetoId === projetoId)
        .sort(byDate)
        .map(copy);
    },
    async allDiario() {
      return [...diario.values()].sort(byDate).map(copy);
    },
    async addDiario(entrada) {
      diario.set(entrada.id, copy(entrada));
    },
    async updateDiario(entrada) {
      diario.set(entrada.id, copy(entrada));
    },
  });
}
