// Limite de tentativas de login por chave. [DECISÃO TÉCNICA DE SEGURANÇA] contra força bruta.
// - tryAcquire conta a tentativa ANTES de qualquer espera (consulta, scrypt): requisições simultâneas não escapam do limite.
// - Memória limitada: entradas vencidas são varridas e, acima de maxKeys, as mais antigas saem primeiro.
// Estado em memória do processo: suficiente para uma instância (PM2 em modo único); vários processos exigiriam estado
// compartilhado — [PENDENTE — PADRÃO DA CASA] (topologia de produção).

/**
 * @param {{ maxAttempts?: number, windowMs?: number, maxKeys?: number, clock?: () => Date }} [options]
 */
export function createAttemptLimiter({ maxAttempts = 5, windowMs = 15 * 60_000, maxKeys = 10_000, clock = () => new Date() } = {}) {
  const attempts = new Map();
  const now = () => clock().getTime();

  const recent = (key) => (attempts.get(key) ?? []).filter((time) => now() - time < windowMs);

  function prune() {
    if (attempts.size <= maxKeys) {
      return;
    }

    for (const key of [...attempts.keys()]) {
      if (recent(key).length === 0) attempts.delete(key);
    }

    // Ainda acima do teto: descarta as chaves mais antigas (ordem de inserção do Map).
    for (const key of attempts.keys()) {
      if (attempts.size <= maxKeys) break;
      attempts.delete(key);
    }
  }

  return Object.freeze({
    /** Registra a tentativa e devolve true; se o limite já foi atingido, devolve false e não registra. */
    tryAcquire(key) {
      const list = recent(key);
      if (list.length >= maxAttempts) {
        attempts.set(key, list);
        return false;
      }

      attempts.delete(key); // reinsere no fim: as chaves usadas por último são as últimas a sair
      attempts.set(key, [...list, now()]);
      prune();
      return true;
    },

    /** Segundos até a chave aceitar nova tentativa (0 se já aceita): quando a tentativa mais antiga da janela vencer. */
    retryAfterSeconds(key) {
      const list = recent(key);
      if (list.length < maxAttempts) return 0;
      return Math.max(1, Math.ceil((list[0] + windowMs - now()) / 1000));
    },

    /** Devolve uma tentativa (ex.: login certo não conta para o limite por origem). */
    release(key) {
      const list = recent(key);
      list.pop();
      if (list.length === 0) attempts.delete(key);
      else attempts.set(key, list);
    },

    reset(key) {
      attempts.delete(key);
    },

    /** Para testes e observabilidade: quantas chaves estão em memória. */
    get size() {
      return attempts.size;
    },
  });
}
