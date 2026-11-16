#!/bin/bash
# E8.3: o agendador da cópia de segurança (backup/copia-seguranca.sh do PACOTE) faz UMA cópia por noite, mesmo quando o relógio
# do container e o sleep andam diferente (Docker Desktop: o sleep acordava uns segundos antes das 02:00 pelo relógio e saíam
# duas cópias). Roda no "npm run pacote:testar", na imagem do MySQL do pacote, sem rede: carrega o script com "source" (só as
# funções), troca o relógio, a espera e a cópia por versões falsas e simula as noites até 10/11/2026 12:00.
set -euo pipefail
mkdir -p /segredos
echo teste > /segredos/backup_db_password # o script lê a senha ao ser carregado; a cópia de verdade não roda aqui
failed=0
scenario=0

# simulate <cenário> <hora> <subida> <sleep a mais/menos por 24 h> <suspensão em s> <em qual espera> <cópias esperadas (regex)>
#          [espera máxima por vez, em s]
# E9: o agendador acorda de hora em hora para o status (CHECK_EVERY). As cenas da E8.3 usam uma espera máxima de 30 dias (uma
# espera só até a hora marcada, como antes, e a contagem "em qual espera" não muda); a última cena usa a hora de verdade. O
# status em si é testado em alerta-copia.sh.
simulate() {
  scenario=$((scenario + 1))
  local name=$1 out="/tmp/copias-${scenario}" rc copies
  : > "${out}"
  set +e # o subshell liga o "set -e" do script carregado; aqui fora só se guarda o código de saída
  (
    export PULSO_BACKUP_HORA=$2
    # shellcheck source=/dev/null
    source /backup/copia-seguranca.sh
    FAKE=$(date -d "$3" +%s) # depois do source: TZ=America/Sao_Paulo
    END=$(date -d '2026-11-10 12:00' +%s)
    DRIFT=$4 SUSPEND=$5 SUSPEND_AT=$6 WAITS=0
    CHECK_EVERY=${8:-2592000}
    write_status() { :; }
    now_epoch() { echo "${FAKE}"; }
    wait_for() {
      WAITS=$((WAITS + 1))
      FAKE=$((FAKE + $1 + $1 * DRIFT / 86400)) # a diferença cresce com a espera, como na máquina virtual do Docker Desktop
      if [ "${WAITS}" -eq "${SUSPEND_AT}" ]; then FAKE=$((FAKE + SUSPEND)); fi # a máquina ficou suspensa nessa espera
      if [ "${FAKE}" -gt "${END}" ]; then exit 0; fi
    }
    copy_now() {
      date -d "@${FAKE}" '+%F %T' >> "${out}"
      FAKE=$((FAKE + 1)) # a cópia da homologação leva 1 a 2 s (a 1ª terminava antes das 02:00 e a 2ª saía às 02:00:00)
    }
    schedule
  )
  rc=$?
  set -e
  copies=$(tr '\n' ' ' < "${out}" | sed 's/ $//')
  if [ "${rc}" -ne 0 ] || ! [[ "${copies}" =~ ^$7$ ]]; then
    echo "FALHOU: ${name} (saída ${rc}). Esperava: $7"
    echo "Saiu: ${copies}"
    failed=1
    return 0
  fi
  echo "AGENDADOR ✔ ${name}: ${copies}"
}

NOITES='2026-11-07 02:00:0[0-9] 2026-11-08 02:00:0[0-9] 2026-11-09 02:00:0[0-9] 2026-11-10 02:00:0[0-9]'
simulate 'relógio atrasado (sleep 5 s/dia antes)' 02:00 '2026-11-06 17:22:59' -5 0 0 "${NOITES}"
simulate 'relógio adiantado (sleep 5 s/dia depois)' 02:00 '2026-11-06 17:22:59' 5 0 0 "${NOITES}"
simulate 'relógio exato' 02:00 '2026-11-06 17:22:59' 0 0 0 "${NOITES}"
simulate 'subida exatamente às 02:00:00' 02:00 '2026-11-06 02:00:00' 0 0 0 "2026-11-06 02:00:00 ${NOITES}"
simulate 'hora 23:59, acordando 2 min atrasado (passa da meia-noite)' 23:59 '2026-11-06 17:22:59' 0 120 1 \
  '2026-11-07 00:01:00 2026-11-07 23:59:00 2026-11-08 23:59:00 2026-11-09 23:59:00'
simulate 'máquina suspensa 55 h (sem rajada de cópias atrasadas)' 02:00 '2026-11-06 17:22:59' 0 198000 2 \
  '2026-11-07 02:00:00 2026-11-10 09:00:00'
# E9: acordando a cada hora para o status, com o relógio 2 min/dia atrasado (5 s a cada hora), continua uma cópia por noite
simulate 'acordando a cada hora para o status (relógio 2 min/dia atrasado)' 02:00 '2026-11-06 17:22:59' -120 0 0 "${NOITES}" 3600

# E9, item 5: o status da cópia (pulso-copia-status.txt) e o alerta de cópia atrasada
bash "$(dirname "$0")/alerta-copia.sh" || failed=1
exit "${failed}"
