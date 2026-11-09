#!/bin/bash
# E8.3: o agendador da cópia de segurança (backup/copia-seguranca.sh do PACOTE) faz UMA cópia por noite, mesmo quando o relógio
# do container e o sleep andam diferente (Docker Desktop: o sleep acordava uns segundos antes das 02:00 pelo relógio e saíam
# duas cópias). Roda no "npm run pacote:testar", na imagem do MySQL do pacote, sem rede: carrega o script com "source" (só as
# funções), troca o relógio, a espera e a cópia por versões falsas e simula 4 noites a partir de 06/11/2026 17:22:59.
set -euo pipefail
mkdir -p /segredos
echo teste > /segredos/backup_db_password # o script lê a senha ao ser carregado; a cópia de verdade não roda aqui
export PULSO_BACKUP_HORA=02:00

# cenário, segundos que o sleep anda a mais (+) ou a menos (-) a cada 24 h de espera
simulate() {
  local name=$1 drift=$2 out="/tmp/copias-$1"
  : > "${out}"
  (
    # shellcheck source=/dev/null
    source /backup/copia-seguranca.sh
    FAKE=$(date -d '2026-11-06 17:22:59' +%s) # depois do source: TZ=America/Sao_Paulo
    END=$(date -d '2026-11-10 12:00' +%s)
    now_epoch() { echo "${FAKE}"; }
    wait_for() {
      FAKE=$((FAKE + $1 + $1 * drift / 86400)) # a diferença cresce com a espera, como na máquina virtual do Docker Desktop
      if [ "${FAKE}" -gt "${END}" ]; then exit 0; fi
    }
    copy_now() {
      date -d "@${FAKE}" '+%F %T' >> "${out}"
      FAKE=$((FAKE + 1)) # a cópia da homologação leva 1 a 2 s (a 1ª terminava antes das 02:00 e a 2ª saía às 02:00:00)
    }
    schedule
  )

  local copies days late
  copies=$(cat "${out}")
  days=$(cut -d' ' -f1 "${out}" | tr '\n' ' ')
  late=$(awk '$2 < "02:00:00" || $2 > "02:00:59"' "${out}")
  if [ "${days}" != '2026-11-07 2026-11-08 2026-11-09 2026-11-10 ' ] || [ -n "${late}" ]; then
    echo "FALHOU: relógio ${name} (sleep ${drift} s/dia): esperava uma cópia por noite, de 07 a 10/11, entre 02:00:00 e 02:00:59. Saiu:"
    echo "${copies}"
    return 1
  fi
  echo "AGENDADOR ✔ relógio ${name} (sleep ${drift} s/dia): uma cópia por noite, de 07 a 10/11 ($(cut -d' ' -f2 "${out}" | tr '\n' ' '| sed 's/ $//'))"
}

status=0
simulate atrasado -5 || status=1
simulate adiantado 5 || status=1
simulate exato 0 || status=1
exit "${status}"
