// Quem lançou ou ajustou o mês de um rateio (revisão técnica de 07/11/2026, 2.1; E9, item 8): vai no pedido de fechamento como
// SINAL para quem decide (recusar depende da DA-78). Lê a trilha das entradas do mês (por rateio), a trilha dos lançamentos do
// ABL do mês e recebe os autores dos ajustes. Sem banco aqui: as leituras vêm por injeção (composição e testes usam a mesma).

/** Prefixo da trilha das entradas do mês, por rateio (entityId = mês). O ABL lança por lançamento (abaixo). */
export const ENTRY_TRAIL_PREFIX = Object.freeze({
  G3: 'g3-entrada-',
  G1G2: 'g1g2-entrada-',
  GERADOR: 'gerador-entrada-',
  LIXO: 'lixo-entrada-',
});

/**
 * @param {{ auditReader: { list(filter: object): Promise<Array<{ entityType: string, actorUserId: string }>> },
 *           ablStore: { listByMonth(month: string): Promise<Array<{ id: string }>> },
 *           loginOf: (userId: string) => Promise<string|null> }} deps
 * @returns {(month: string, rateio: string, extraUserIds?: string[]) => Promise<string[]>} logins em ordem pt-BR
 */
export function createMonthAuthors({ auditReader, ablStore, loginOf }) {
  return async (month, rateio, extraUserIds = []) => {
    const ids = new Set(extraUserIds);
    const prefix = ENTRY_TRAIL_PREFIX[rateio];
    if (prefix) {
      for (const entry of await auditReader.list({ entityId: month })) if (entry.entityType.startsWith(prefix)) ids.add(entry.actorUserId);
    }

    if (rateio === 'ABL') {
      for (const lanc of await ablStore.listByMonth(month)) {
        for (const entry of await auditReader.list({ entityType: 'abl-lancamento', entityId: lanc.id })) ids.add(entry.actorUserId);
      }
    }

    const logins = [];
    for (const id of ids) logins.push((await loginOf(id)) ?? '(usuário removido)');
    return logins.sort((a, b) => a.localeCompare(b, 'pt-BR'));
  };
}
