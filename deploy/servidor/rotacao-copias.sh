#!/usr/bin/env bash
# =============================================================================
# Pulso: rotação das cópias de segurança (chamada pelo backup.sh depois de cada cópia gravada).
#
#   rotacao-copias.sh [pasta]        padrão: /var/backups/pulso
#
# Revisão independente de 14/12/2026 (M4). Antes, as cópias com rótulo (as "antes-…" de uma publicação) e as diárias entravam
# na mesma conta das 14: várias cópias manuais empurravam as diárias para fora, e 14 chamadas de "sudo backup.sh" (que o
# deploy pode fazer sem senha) apagavam todo o histórico. Agora:
#   - diárias (pulso_homolog-AAAAMMDD-HHMMSS.sql.gz.enc): ficam as GUARDAR_DIARIAS mais novas (14);
#   - com rótulo (pulso_homolog-AAAAMMDD-HHMMSS-<rótulo>.sql.gz.enc): ficam as GUARDAR_ROTULADAS mais novas (10), numa conta
#     separada;
#   - NENHUMA cópia com menos de IDADE_MINIMA_DIAS (7) é apagada, seja qual for a conta.
# A ordem é a do nome (data e hora de quando a cópia foi feita), não a data do arquivo, que um "touch" muda.
# O .hmac sai junto com a cópia. Só apaga; nunca cria nem lê o conteúdo.
# =============================================================================
set -euo pipefail
DIR="${1:-/var/backups/pulso}"
GUARDAR_DIARIAS="${GUARDAR_DIARIAS:-14}"
GUARDAR_ROTULADAS="${GUARDAR_ROTULADAS:-10}"
IDADE_MINIMA_DIAS="${IDADE_MINIMA_DIAS:-7}"
[[ -d "$DIR" && ! -L "$DIR" ]] || { echo "Pasta das cópias inválida: $DIR" >&2; exit 1; }

DIARIA='^pulso_homolog-[0-9]{8}-[0-9]{6}\.sql\.gz\.enc$'
ROTULADA='^pulso_homolog-[0-9]{8}-[0-9]{6}-[a-z0-9.-]{1,40}\.sql\.gz\.enc$'

apagar_excedentes() { # <regex do nome> <quantas guardar>
  local padrao="$1" guardar="$2" n=0 nome
  while read -r nome; do
    [[ -n "$nome" ]] || continue
    n=$((n + 1))
    (( n <= guardar )) && continue
    # Nova demais para apagar: fica, mesmo passando da conta.
    [[ -z "$(find "$DIR/$nome" -maxdepth 0 -mtime "-$IDADE_MINIMA_DIAS" 2>/dev/null)" ]] || continue
    rm -f -- "$DIR/$nome" "$DIR/$nome.hmac"
    echo "Cópia antiga apagada: $nome"
  done < <(find "$DIR" -maxdepth 1 -type f -printf '%f\n' | { grep -E "$padrao" || true; } | LC_ALL=C sort -r)
}

apagar_excedentes "$DIARIA" "$GUARDAR_DIARIAS"
apagar_excedentes "$ROTULADA" "$GUARDAR_ROTULADAS"
find "$DIR" -maxdepth 1 -type f -name '*.parcial*' -mmin +60 -delete
