#!/usr/bin/env bash
# =============================================================================
# Pulso: confere o CONTEÚDO de um pacote antes de o instalar.sh abri-lo como root (revisão independente de 14/12/2026, A1).
#
#   conferir-pacote.sh <pacote.tar.gz>
#
# Recusa o pacote se tiver qualquer coisa que não seja arquivo comum ou pasta: link simbólico, link físico, dispositivo,
# fifo. Recusa também nome absoluto ou com "..". Motivo: a pasta releases/ é do deploy, e quem tem a chave dele consegue
# montar um pacote com o sha256 certo. Um link no pacote (ex.: VERSAO → /opt/pulso/segredos/backup_key), aberto como root,
# mostraria um segredo na tela. O pacote legítimo (montar-pacote.mjs, git archive) só tem arquivos e pastas.
# Não precisa de root e não abre nada: só lê a lista do tar.
# =============================================================================
set -euo pipefail
PACOTE="${1:?informe o .tar.gz do pacote}"

LISTA=$(tar -tvzf "$PACOTE" 2>/dev/null) || { echo "PACOTE RECUSADO: não é um .tar.gz legível." >&2; exit 1; }
NOMES=$(tar -tzf "$PACOTE" 2>/dev/null) || { echo "PACOTE RECUSADO: não é um .tar.gz legível." >&2; exit 1; }
[[ -n "$NOMES" ]] || { echo "PACOTE RECUSADO: vazio." >&2; exit 1; }

# 1ª letra do modo: "-" arquivo, "d" pasta. Qualquer outra (l, h, c, b, p) é recusada. " -> " e " link to " são os links
# na listagem do GNU tar.
ESTRANHOS=$(printf '%s\n' "$LISTA" | awk 'length($0) > 0 && substr($1, 1, 1) != "-" && substr($1, 1, 1) != "d"' | head -5)
LINKS=$(printf '%s\n' "$LISTA" | grep -E ' (->|link to) ' | head -5 || true)
FORA=$(printf '%s\n' "$NOMES" | grep -E '^/|(^|/)\.\.(/|$)' | head -5 || true)

if [[ -n "$ESTRANHOS$LINKS$FORA" ]]; then
  echo "PACOTE RECUSADO: só pode ter arquivos comuns e pastas, com caminho relativo. Nada foi aberto." >&2
  printf '%s\n' "$ESTRANHOS" "$LINKS" "$FORA" | sed '/^$/d' | sed 's/^/  /' >&2
  exit 1
fi
echo "Conteúdo do pacote conferido: só arquivos e pastas."
