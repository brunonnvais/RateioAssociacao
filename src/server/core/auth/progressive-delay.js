// Atraso progressivo das tentativas de login (E9, revisão técnica de 07/11/2026, 2.5). [DECISÃO TÉCNICA DE SEGURANÇA]
// Substitui o bloqueio rígido de 15 min: as primeiras `freeAttempts` falhas na janela passam direto; depois, cada nova tentativa
// só é avaliada depois de uma espera que dobra (1 s, 2 s, 4 s…) até `maxDelayMs`. Força bruta continua lenta (no teto, uma
// tentativa por minuto por chave), mas ninguém fica trancado por 15 min — nem quando todos chegam com o mesmo IP.
// Mesma interface do createAttemptLimiter (tryAcquire, retryAfterSeconds, release, reset, size):
// - tryAcquire conta a tentativa ANTES de qualquer espera (consulta, scrypt): requisições simultâneas não escapam;
// - a resposta é imediata (429 com Retry-After): o servidor não segura a conexão durante a espera;
// - memória limitada: entradas vencidas são varridas e, acima de maxKeys, as mais antigas saem primeiro.
// Estado em memória do processo (uma instância), como o limitador anterior.

/**
 * @param {{ freeAttempts?: number, baseDelayMs?: number, maxDelayMs?: number, windowMs?: number, maxKeys?: number,
 *           clock?: () => Date }} [options]
 */
export function createProgressiveDelay({
  freeAttempts = 5,
  baseDelayMs = 1000,
  maxDelayMs = 60_000,
  windowMs = 15 * 60_000,
  maxKeys = 10_000,
  clock = () => new Date(),
} = {}) {
  if (!Number.isInteger(freeAttempts) || freeAttempts < 1) throw new Error('freeAttempts deve ser um inteiro positivo.');
  const attempts = new Map();
  const now = () => clock().getTime();
  const recent = (key) => (attempts.get(key) ?? []).filter((time) => now() - time < windowMs);

  /** Espera exigida depois da última tentativa, dado quantas já houve na janela (0 enquanto houver tentativas livres). */
  const requiredDelay = (count) => (count < freeAttempts ? 0 : Math.min(maxDelayMs, baseDelayMs * 2 ** (count - freeAttempts)));

  /** Milissegundos até a chave aceitar nova tentativa (0 = já aceita). */
  function waitMs(list) {
    if (list.length === 0) return 0;
    return Math.max(0, list[list.length - 1] + requiredDelay(list.length) - now());
  }

  function prune() {
    if (attempts.size <= maxKeys) return;
    for (const key of [...attempts.keys()]) {
      if (recent(key).length === 0) attempts.delete(key);
    }

    for (const key of attempts.keys()) {
      if (attempts.size <= maxKeys) break;
      attempts.delete(key);
    }
  }

  return Object.freeze({
    /** Registra a tentativa e devolve true; se ainda é preciso esperar, devolve false e não registra. */
    tryAcquire(key) {
      const list = recent(key);
      if (waitMs(list) > 0) {
        attempts.set(key, list);
        return false;
      }

      attempts.delete(key); // reinsere no fim: as chaves usadas por último são as últimas a sair
      attempts.set(key, [...list, now()]);
      prune();
      return true;
    },

    /** Segundos até a chave aceitar nova tentativa (0 se já aceita). */
    retryAfterSeconds(key) {
      const ms = waitMs(recent(key));
      return ms === 0 ? 0 : Math.max(1, Math.ceil(ms / 1000));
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

    get size() {
      return attempts.size;
    },
  });
}

/** Limite desligado (PULSO_LOGIN_LIMITE_POR_IP=0: o IP que chega não identifica a pessoa). Nunca recusa. */
export function createDisabledLimiter() {
  return Object.freeze({
    disabled: true,
    tryAcquire: () => true,
    retryAfterSeconds: () => 0,
    release: () => {},
    reset: () => {},
    size: 0,
  });
}
