#!/bin/bash
# Cópia de segurança da homologação (roda na imagem do MySQL 8.4, que tem mysqldump e openssl).
#   agendar               todo dia às PULSO_BACKUP_HORA (padrão 02:00, horário de São Paulo); guarda PULSO_BACKUP_DIAS (padrão 14)
#   agora                 faz uma cópia já
#   testar-restauracao    restaura a cópia mais nova num banco TEMPORÁRIO e confere: a restauração termina sem erro e traz as
#                         mesmas tabelas do banco em uso (as linhas podem ser menos: o sistema continua em uso depois da cópia).
#                         Apaga o temporário. Nada de dado aparece: só nomes de tabelas e contagens.
# Cópia: mysqldump (consistente, sem travar) → gzip → AES-256 (openssl, chave do volume interno "segredos") em /copias, que é
# a pasta indicada pelo TI no .env. Uma cópia que falha NUNCA ganha o nome final nem apaga as antigas.
# Alerta (E9, item 5): o arquivo pulso-copia-status.txt, na mesma pasta, diz a cada hora se há cópia com menos de
# PULSO_BACKUP_ALERTA_HORAS (padrão 26). Com a estação ou o Docker desligados nada aqui roda: quem confere de fora é o
# conferir-copia.ps1 (pela idade das próprias cópias, não deste arquivo).
set -euo pipefail
export TZ=America/Sao_Paulo
export MYSQL_PWD
MYSQL_PWD="$(cat /segredos/backup_db_password)"
DB=pulso_homolog
TEMP_DB=pulso_homolog_restauracao
DIR=/copias
KEY=/segredos/backup_key
CLIENT=(-h mysql -u pulso_backup)
HOUR="${PULSO_BACKUP_HORA:-02:00}"
DAYS="${PULSO_BACKUP_DIAS:-14}"
ALERT_HOURS="${PULSO_BACKUP_ALERTA_HORAS:-26}"
STATUS="${DIR}/pulso-copia-status.txt"
CHECK_EVERY=3600 # o agendador reavalia o status a cada hora enquanto espera a próxima cópia

if ! [[ "${HOUR}" =~ ^([01][0-9]|2[0-3]):[0-5][0-9]$ ]]; then
  echo "PULSO_BACKUP_HORA inválida no .env (use HH:MM, ex.: 02:00). Corrija e rode: docker compose up -d"
  sleep 3600
  exit 1
fi

if ! [[ "${DAYS}" =~ ^[1-9][0-9]{0,2}$ ]]; then
  echo "PULSO_BACKUP_DIAS inválido no .env (use um número de dias, ex.: 14). Corrija e rode: docker compose up -d"
  sleep 3600
  exit 1
fi

if ! [[ "${ALERT_HOURS}" =~ ^[1-9][0-9]{0,2}$ ]]; then
  echo "PULSO_BACKUP_ALERTA_HORAS inválido no .env (use um número de horas, ex.: 26). Corrija e rode: docker compose up -d"
  sleep 3600
  exit 1
fi

# Status da cópia (E9, item 5), em ${STATUS}: linhas "chave=valor", sem dado do banco (só nomes de arquivo e horários).
#   situacao   OK | ATRASADA (a cópia mais nova tem mais de ALERT_HOURS) | SEM_COPIA | FALHA (a última tentativa falhou)
# write_status OK|FALHA registra uma tentativa; sem argumento só reavalia (mantém a última tentativa já registrada).
# Nunca derruba o agendador: se a pasta não aceitar a gravação, avisa no log e segue.
status_field() { sed -n "s/^$1=//p" "${STATUS}" 2>/dev/null | head -1 || true; }

write_status() {
  local result=${1:-} now attempt_at previous latest latest_at age_h situation message
  now=$(now_epoch)
  previous=$(status_field situacao)
  if [ -n "${result}" ]; then
    attempt_at=$(date -d "@${now}" '+%FT%T%:z')
  else
    result=$(status_field ultima_tentativa_resultado)
    attempt_at=$(status_field ultima_tentativa_em)
  fi
  latest=$(ls -1t "${DIR}"/pulso_homolog-*.sql.gz.enc 2>/dev/null | head -1 || true)
  if [ -z "${latest}" ]; then
    situation=SEM_COPIA
    message="ALERTA: nenhuma cópia de segurança na pasta."
  else
    latest_at=$(date -r "${latest}" +%s)
    age_h=$(((now - latest_at) / 3600))
    if [ $((now - latest_at)) -gt $((ALERT_HOURS * 3600)) ]; then
      situation=ATRASADA
      message="ALERTA: nenhuma cópia de segurança nas últimas ${ALERT_HOURS} h (a mais nova tem ${age_h} h)."
    elif [ "${result}" = FALHA ]; then
      situation=FALHA
      message="ALERTA: a última tentativa de cópia falhou (veja: docker compose logs copia-seguranca). A mais nova tem ${age_h} h."
    else
      situation=OK
      message="Cópia em dia: a mais nova tem ${age_h} h."
    fi
  fi
  if {
    echo "situacao=${situation}"
    echo "mensagem=${message}"
    echo "verificado_em=$(date -d "@${now}" '+%FT%T%:z')"
    echo "limite_horas=${ALERT_HOURS}"
    echo "copia_mais_nova=$(basename "${latest:-nenhuma}")"
    echo "copia_mais_nova_em=$([ -n "${latest}" ] && date -d "@${latest_at}" '+%FT%T%:z' || echo '')"
    echo "ultima_tentativa_em=${attempt_at}"
    echo "ultima_tentativa_resultado=${result}"
  } > "${STATUS}.tmp" 2>/dev/null && mv -f "${STATUS}.tmp" "${STATUS}" 2>/dev/null; then
    :
  else
    rm -f "${STATUS}.tmp" 2>/dev/null || true
    echo "$(date -d "@${now}" '+%d/%m/%Y %H:%M') FALHA ao gravar ${STATUS} (a pasta das cópias aceita gravação?)."
  fi
  # no log, só quando a situação muda (o arquivo é reescrito a cada hora)
  if [ "${situation}" != "${previous}" ]; then
    echo "$(date -d "@${now}" '+%d/%m/%Y %H:%M') ${message}"
  fi
  return 0
}

copy_now() {
  local name partial
  name="${DIR}/pulso_homolog-$(date +%Y%m%d-%H%M%S).sql.gz.enc"
  partial="${name}.parcial"
  # pipefail: qualquer etapa que falhe (banco fora do ar, senha, disco) faz o "if" falhar — a parcial é apagada
  if ! mysqldump "${CLIENT[@]}" --single-transaction --no-tablespaces --routines --triggers --events --set-gtid-purged=OFF "${DB}" \
    | gzip -9 \
    | openssl enc -aes-256-cbc -pbkdf2 -iter 200000 -salt -pass "file:${KEY}" -out "${partial}"; then
    rm -f "${partial}"
    echo "$(date '+%d/%m/%Y %H:%M') FALHA na cópia de segurança (veja as linhas acima). As cópias anteriores foram mantidas."
    write_status FALHA
    return 1
  fi

  # chamada pelo agendador ("copy_now || true"), o bash ignora o set -e aqui dentro: cada passo confere o próprio erro
  if ! mv "${partial}" "${name}"; then
    rm -f "${partial}"
    echo "$(date '+%d/%m/%Y %H:%M') FALHA ao gravar a cópia de segurança na pasta. As cópias anteriores foram mantidas."
    write_status FALHA
    return 1
  fi

  find "${DIR}" -name 'pulso_homolog-*.sql.gz.enc' -mtime "+${DAYS}" -delete
  find "${DIR}" -name 'pulso_homolog-*.parcial' -mmin +60 -delete # sobra de uma cópia interrompida
  echo "$(date '+%d/%m/%Y %H:%M') cópia de segurança gravada: $(basename "${name}") ($(du -h "${name}" | cut -f1))"
  write_status OK
}

tables_of() { # banco → nomes das tabelas, em ordem
  mysql "${CLIENT[@]}" -N -e "SELECT table_name FROM information_schema.tables WHERE table_schema='$1' AND table_type='BASE TABLE' ORDER BY table_name"
}

total_rows() { # banco → soma das linhas de todas as tabelas (contagem exata)
  local total=0 table
  for table in $(tables_of "$1"); do
    total=$((total + $(mysql "${CLIENT[@]}" -N -e "SELECT COUNT(*) FROM \`$1\`.\`${table}\`")))
  done
  echo "${total}"
}

restore_test() {
  local latest
  latest=$(ls -1t "${DIR}"/pulso_homolog-*.sql.gz.enc 2>/dev/null | head -1 || true)
  if [ -z "${latest}" ]; then
    echo 'Nenhuma cópia de segurança na pasta. Faça uma antes: docker compose run --rm copia-agora'
    exit 1
  fi

  echo "Testando a restauração de $(basename "${latest}")…"
  mysql "${CLIENT[@]}" -e "DROP DATABASE IF EXISTS \`${TEMP_DB}\`; CREATE DATABASE \`${TEMP_DB}\`"
  # DEFINER sai: o banco temporário recebe os gatilhos com a conta da cópia (a conta do app não existe nele). Os gatilhos da
  # trilha (append-only) foram gravados com ";" no fim do corpo; o mysqldump o deixa dentro do comentário ("…'; */;;"), o que o
  # MySQL recusa ao restaurar — o ";" antes do " */;;" sai (o gatilho fica igual).
  if ! openssl enc -d -aes-256-cbc -pbkdf2 -iter 200000 -pass "file:${KEY}" -in "${latest}" | gunzip \
    | sed -E 's#/\*!50017 DEFINER=`[^`]+`@`[^`]+`\*/##g; s/DEFINER=`[^`]+`@`[^`]+`//g; s#; \*/;;$# */;;#' \
    | mysql "${CLIENT[@]}" "${TEMP_DB}"; then
    mysql "${CLIENT[@]}" -e "DROP DATABASE IF EXISTS \`${TEMP_DB}\`" || true
    echo 'RESTAURAÇÃO FALHOU: a cópia não pôde ser restaurada (veja as linhas acima). Avise a equipe do Pulso.'
    exit 2
  fi

  local live restored rows live_rows
  live=$(tables_of "${DB}")
  restored=$(tables_of "${TEMP_DB}")
  rows=$(total_rows "${TEMP_DB}")
  live_rows=$(total_rows "${DB}")
  mysql "${CLIENT[@]}" -e "DROP DATABASE \`${TEMP_DB}\`"
  if [ "${live}" != "${restored}" ]; then
    echo 'RESTAURAÇÃO DIFERENTE: as tabelas da cópia não são as do banco em uso. Avise a equipe do Pulso. Diferenças:'
    diff <(echo "${live}") <(echo "${restored}") || true
    exit 2
  fi

  echo "RESTAURAÇÃO OK: $(echo "${restored}" | wc -l) tabelas restauradas, ${rows} linhas (o banco em uso tem ${live_rows} agora)."
}

# Agendador (E8.3). O sleep conta o tempo decorrido, e o relógio do container (na máquina virtual do Docker Desktop) pode andar
# uns segundos por dia diferente dele: o sleep acordava antes da hora pelo relógio, e o laço antigo, ainda antes da hora "de
# hoje", fazia uma segunda cópia. Agora: (1) acordou antes da hora pelo relógio, espera o que falta; (2) depois de copiar, a
# próxima é a do DIA SEGUINTE ao da cópia feita (o dia da hora marcada, não o do relógio depois de um atraso que passou da
# meia-noite), nunca "hoje" de novo e sem pular um dia; (3) se esse horário já passou (máquina suspensa por dias), a próxima é
# a primeira hora marcada que ainda vem, sem uma rajada de cópias atrasadas.
# As funções pequenas existem para o teste (tests/pacote/agendador-copia.sh) trocar o relógio e a espera.
now_epoch() { date +%s; }
wait_for() { sleep "$1"; }
slot_on() { date -d "$1 ${HOUR}" +%s; }                                # dia (AAAA-MM-DD) → a hora marcada nesse dia
day_after() { date -d "@$(($(date -d "$1 12:00" +%s) + 86400))" +%F; } # pelo meio-dia: imune a horário de verão

# A primeira hora marcada a partir de agora (inclusive agora: subir na hora marcada copia já).
upcoming_slot() {
  local now=$1 today
  today=$(date -d "@${now}" +%F)
  if [ "$(slot_on "${today}")" -ge "${now}" ]; then slot_on "${today}"; else slot_on "$(day_after "${today}")"; fi
}

schedule() {
  local now next slot_day
  next=$(upcoming_slot "$(now_epoch)")
  write_status # ao começar: uma estação que ficou desligada aparece como ATRASADA já na subida
  while true; do
    while now=$(now_epoch) && [ "${now}" -lt "${next}" ]; do
      # se acordar antes da hora pelo relógio, a volta espera o que falta; no máximo CHECK_EVERY por vez, para o status
      wait_for $((next - now < CHECK_EVERY ? next - now : CHECK_EVERY))
      write_status
    done
    slot_day=$(date -d "@${next}" +%F) # o dia da cópia: o da hora marcada que ela cumpre
    copy_now || true                   # a falha já foi registrada; tenta de novo no dia seguinte
    next=$(slot_on "$(day_after "${slot_day}")")
    now=$(now_epoch)
    if [ "${next}" -le "${now}" ]; then next=$(upcoming_slot "${now}"); fi # ficou parada mais de um dia
  done
}

if [ "${BASH_SOURCE[0]}" = "$0" ]; then
  case "${1:-agendar}" in
    agora) copy_now ;;
    testar-restauracao) restore_test ;;
    agendar)
      # o resumo do script lido agora: confere, pelo log, que o agendador em execução é o da versão instalada (passo 9)
      echo "Cópia de segurança diária às ${HOUR} (horário de São Paulo), guardando ${DAYS} dias, em ${DIR}. Agendador $(sha256sum "$0" | cut -c1-12)."
      schedule
      ;;
    *)
      echo 'Uso: agendar | agora | testar-restauracao'
      exit 1
      ;;
  esac
fi
