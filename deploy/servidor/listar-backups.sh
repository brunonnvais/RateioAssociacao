#!/usr/bin/env bash
# Pulso: dá ao deploy acesso às cópias de segurança, que são de root com modo 600. Usa o sudo curto e serve ao
# baixar-backups.ps1.
#   listar-backups.sh                 sha256 e nome de cada cópia (e do .hmac)
#   listar-backups.sh copiar <nome>   copia UMA cópia para /run/pulso-copia/ (leitura do deploy), para o scp
#   listar-backups.sh limpar          apaga /run/pulso-copia/
# As cópias são cifradas (AES-256), e a chave não sai do servidor por aqui.
# Revisão independente de 14/12/2026:
#   B4: sem cópia nenhuma (ou com um .enc sem .hmac, como as da 8543), a lista sai vazia ou parcial, sem erro.
#   B5: a pasta de passagem fica em /run (só o root cria nela), dona do root, com o grupo deploy só lendo. Antes era
#       /tmp/pulso-copia, que o próprio deploy podia criar antes (ex.: como link) para o root escrever em outro lugar.
set -euo pipefail
DIR=/var/backups/pulso
TMP=/run/pulso-copia
[[ $EUID -eq 0 ]] || { echo "Rode com sudo." >&2; exit 1; }
case "${1:-listar}" in
  listar)
    cd "$DIR"
    find . -maxdepth 1 -type f \( -name 'pulso_homolog-*.sql.gz.enc' -o -name 'pulso_homolog-*.sql.gz.enc.hmac' \) -printf '%f\n' \
      | LC_ALL=C sort | while read -r nome; do sha256sum -- "$nome"; done
    ;;
  copiar)
    NOME="${2:-}"
    [[ "$NOME" =~ ^pulso_homolog-[0-9a-z.-]+\.sql\.gz\.enc(\.hmac)?$ && -f "$DIR/$NOME" && ! -L "$DIR/$NOME" ]] \
      || { echo "Cópia inválida." >&2; exit 1; }
    [[ ! -L "$TMP" ]] || { echo "$TMP é um link: recusado." >&2; exit 1; }
    install -d -m 0750 -o root -g deploy "$TMP"
    install -m 0640 -o root -g deploy "$DIR/$NOME" "$TMP/$NOME"
    ;;
  limpar) rm -rf -- "$TMP" ;;
  *) echo "Uso: listar | copiar <nome> | limpar" >&2; exit 1 ;;
esac
