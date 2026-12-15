#!/usr/bin/env bash
# =============================================================================
# Pulso: cópia de segurança do banco no CT105. Roda pelo cron às 02:00, como root, e também à mão, com sudo:
#
#   sudo /opt/pulso/backup.sh [rótulo]      ex.: sudo /opt/pulso/backup.sh antes-e9.6
#
# MESMO FORMATO da 8543 (deploy/pacote-ti/backup/copia-seguranca.sh): mysqldump consistente (sem travar) → gzip → AES-256.
# A chave fica em /opt/pulso/segredos/backup_key e é a mesma da 8543: as cópias de lá restauram aqui e vice-versa.
# A mais (como no PeopleFlow): ao lado, o .hmac (HMAC-SHA256 do arquivo cifrado, com uma chave derivada da chave da cópia).
# A restauração confere o HMAC antes de decifrar.
# Rotação (rotacao-copias.sh; revisão independente de 14/12/2026, M4): as 14 diárias mais novas e, numa conta separada, as
# 10 com rótulo mais novas; nenhuma com menos de 7 dias é apagada. A conta é por quantidade: uma semana sem cópia não apaga
# as antigas. No máximo 5 cópias com rótulo por dia: o deploy pode chamar este script sem senha, e cópias manuais demais não
# podem lotar o disco.
# Uma cópia que falha nunca ganha o nome final nem apaga as anteriores.
# Depois de cada cópia, o Bruno baixa para C:\Users\bsnovais\pulso-backups\servidor\ com o baixar-backups.ps1 (sha256).
# =============================================================================
set -euo pipefail
export TZ=America/Sao_Paulo
cd /

DB=pulso_homolog
DIR=/var/backups/pulso
KEY=/opt/pulso/segredos/backup_key
CNF=/opt/pulso/segredos/backup.cnf

[[ $EUID -eq 0 ]] || { echo "Rode com sudo." >&2; exit 1; }
[[ -s "$KEY" && -s "$CNF" ]] || { echo "Falta a chave da cópia ou o backup.cnf em /opt/pulso/segredos/." >&2; exit 1; }
ROTULO="${1:-}"
[[ -z "$ROTULO" || "$ROTULO" =~ ^[a-z0-9.-]{1,40}$ ]] || { echo "Rótulo: letras minúsculas, números, ponto e hífen." >&2; exit 1; }
if [[ -n "$ROTULO" ]]; then
  HOJE=$(find "$DIR" -maxdepth 1 -type f -name 'pulso_homolog-*-*-*.sql.gz.enc' -mmin -1440 2>/dev/null | wc -l)
  (( HOJE < 5 )) || { echo "Já há $HOJE cópias com rótulo nas últimas 24 h (máximo 5). Nada foi feito." >&2; exit 1; }
fi

mac_key() { printf 'pulso-backup-hmac|' | cat - "$KEY" | sha256sum | cut -d' ' -f1; }
file_mac() { openssl dgst -sha256 -mac HMAC -macopt "hexkey:$(mac_key)" -r "$1" | cut -d' ' -f1; }

mkdir -p "$DIR"
NOME="$DIR/pulso_homolog-$(date +%Y%m%d-%H%M%S)${ROTULO:+-$ROTULO}.sql.gz.enc"
PARCIAL="$NOME.parcial"
if ! mysqldump --defaults-extra-file="$CNF" --single-transaction --no-tablespaces --routines --triggers --events \
  --set-gtid-purged=OFF "$DB" | gzip -9 \
  | openssl enc -aes-256-cbc -pbkdf2 -iter 200000 -salt -pass "file:$KEY" -out "$PARCIAL"; then
  rm -f "$PARCIAL"
  printf '%s FALHOU (mysqldump, compactação ou cifra). Nada foi apagado.\n' "$(date '+%d/%m/%Y %H:%M')" | tee "$DIR/ULTIMA-COPIA-FALHOU.txt" >&2
  exit 1
fi

MAC=$(file_mac "$PARCIAL")
[[ -n "$MAC" ]] || { rm -f "$PARCIAL"; echo "FALHOU ao calcular o HMAC. Nada foi apagado." >&2; exit 1; }
printf '%s\n' "$MAC" > "$PARCIAL.hmac"
mv "$PARCIAL" "$NOME"
mv "$PARCIAL.hmac" "$NOME.hmac"
chmod 600 "$NOME" "$NOME.hmac"

/opt/pulso/rotacao-copias.sh "$DIR"

printf '%s %s\n' "$(date '+%d/%m/%Y %H:%M')" "$(basename "$NOME")" > "$DIR/ULTIMA-COPIA-OK.txt"
rm -f "$DIR/ULTIMA-COPIA-FALHOU.txt"
echo "$(date '+%d/%m/%Y %H:%M') cópia gravada: $(basename "$NOME") ($(stat -c %s "$NOME") bytes, sha256 $(sha256sum "$NOME" | cut -c1-64))"
