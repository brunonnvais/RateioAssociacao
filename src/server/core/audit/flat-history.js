// Histórico de um registro cujo "de → para" já foi gravado com rótulos em português e valores prontos para a tela (E1+:
// clientes, contatos, grupos). Só apresentação da trilha: os campos sensíveis chegam mascarados pela projeção (entity-history).
import { createEntityHistoryService, historyItemBase } from './entity-history.js';

const text = (value) => (value === null || value === undefined || value === '' ? '—' : String(value));

/** Item do histórico a partir de uma entrada já projetada. */
export function presentFlatHistoryEntry(entry, who) {
  const before = entry.before ?? null;
  const after = entry.after ?? {};
  const keys = [...new Set([...Object.keys(before ?? {}), ...Object.keys(after)])];
  const mudancas = keys
    .filter((key) => before === null || JSON.stringify(before[key] ?? null) !== JSON.stringify(after[key] ?? null))
    .map((key) => ({ campo: key, antes: before === null ? null : text(before[key]), depois: text(after[key]) }));
  return { ...historyItemBase(entry, who), operacao: before === null ? 'Cadastro' : 'Alteração', mudancas };
}

/**
 * Histórico de um registro de cadastro da E1 ("clientes × ver" + "auditoria × ver").
 * @param {{ audit: object, authorizer: object, currentLoginOf: Function, entityType: string,
 *           viewPermission: { module: string, action: string }, exists: (id: string) => Promise<boolean> }} deps
 */
export const createFlatHistoryService = (deps) => createEntityHistoryService({ ...deps, present: presentFlatHistoryEntry });
