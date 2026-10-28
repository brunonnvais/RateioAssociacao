// [ASSUNÇÃO TÉCNICA TEMPORÁRIA] Transação para os repositórios em memória (T-07), até o mecanismo de dados real (T-04).
// - Serializa transações de nível superior (uma por vez), como o isolamento do banco faria para as verificações críticas.
// - Transação aninhada (caso de uso chamado dentro de outro, ex.: lote do importador → cadastro) reaproveita a externa.
// - Em erro, devolve cada repositório ao retrato tirado no início (rollback). A trilha de auditoria também volta:
//   num banco, o registro de auditoria da transação desfeita nunca chega a existir.
import { AsyncLocalStorage } from 'node:async_hooks';

export const SNAPSHOT = Symbol('memory-store-snapshot');
export const RESTORE = Symbol('memory-store-restore');

/** Retrato/restauração para repositórios baseados em Map (espalhar no objeto do repositório). */
export function transactional(maps) {
  return {
    [SNAPSHOT]: () => maps.map((map) => structuredClone([...map])),
    [RESTORE]: (snapshot) =>
      maps.forEach((map, index) => {
        map.clear();
        for (const [key, value] of snapshot[index]) {
          map.set(key, value);
        }
      }),
  };
}

/** @param {object[]} stores repositórios em memória que implementam [SNAPSHOT]/[RESTORE] */
export function createMemoryTransaction(stores) {
  const scope = new AsyncLocalStorage();
  let queue = Promise.resolve();

  return async function transaction(work) {
    if (scope.getStore()) {
      return work();
    }

    const run = async () => {
      const snapshots = stores.map((store) => store[SNAPSHOT]());
      try {
        return await scope.run(true, work);
      } catch (error) {
        stores.forEach((store, index) => store[RESTORE](snapshots[index]));
        throw error;
      }
    };

    const result = queue.then(run, run);
    queue = result.catch(() => {});
    return result;
  };
}
