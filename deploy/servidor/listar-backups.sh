#!/usr/bin/env bash
# Pulso: dá ao deploy acesso às cópias de segurança, que são de root com modo 600. Usa o sudo curto e serve ao
# baixar-backups.ps1.
#   listar-backups.sh                 sha256 e nome de cada cópia (e do .hmac)
#   listar-backups.sh copiar <nome>   copia UMA cópia para /tmp/pulso-copia/ (dono deploy, 600), para o scp
#   listar-backups.sh limpar          apaga /tmp/pulso-copia/
# As cópias são cifradas (AES-256), e a chave não sai do servidor por aqui.
set -euo pipefail
DIR=/var/backups/pulso
TMP=/tmp/pulso-copia
[[ $EUID -eq 0 ]] || { echo "Rode com sudo." >&2; exit 1; }
case "${1:-listar}" in
  listar)
    cd "$DIR" && ls -1 pulso_homolog-*.sql.gz.enc pulso_homolog-*.sql.gz.enc.hmac 2>/dev/null | xargs -r sha256sum
    ;;
  copiar)
    NOME="${2:-}"
    [[ "$NOME" =~ ^pulso_homolog-[0-9a-z.-]+\.sql\.gz\.enc(\.hmac)?$ && -f "$DIR/$NOME" ]] || { echo "Cópia inválida." >&2; exit 1; }
    install -d -m 0700 -o deploy -g deploy "$TMP"
    install -m 0600 -o deploy -g deploy "$DIR/$NOME" "$TMP/$NOME"
    ;;
  limpar) rm -rf "$TMP" ;;
  *) echo "Uso: listar | copiar <nome> | limpar" >&2; exit 1 ;;
esac
