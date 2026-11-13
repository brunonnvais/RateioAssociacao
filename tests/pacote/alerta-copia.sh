#!/bin/bash
# E9, item 5 (revisão técnica de 07/11/2026, 2.7): o status da cópia de segurança (pulso-copia-status.txt, na pasta das
# cópias) diz OK, ATRASADA (a mais nova tem mais de 26 h), SEM_COPIA ou FALHA, e o log do serviço avisa quando a situação muda.
# Roda dentro de agendador-copia.sh (npm run pacote:testar e tests/integration/copia-seguranca-agendador.test.js), na imagem do
# MySQL do pacote, sem rede: carrega o script com "source", troca o relógio e usa arquivos vazios com a data ajustada (touch).
set -euo pipefail
mkdir -p /segredos
echo teste > /segredos/backup_db_password # o script lê a senha ao ser carregado; nenhuma cópia de verdade roda aqui
failed=0

ok() { echo "AGENDADOR ✔ alerta: $1"; }
bad() {
  echo "FALHOU: alerta: $1"
  failed=1
}
# expect <cenário> <campo> <valor esperado> <arquivo de status>
expect() {
  local got
  got=$(sed -n "s/^$2=//p" "$4" 2>/dev/null | head -1)
  if [ "${got}" = "$3" ]; then ok "$1 ($2=${got})"; else bad "$1: $2 esperado '$3', veio '${got}'"; fi
}

# run_case <nome> <comandos>: um subshell com o script carregado, pasta própria e relógio falso em FAKE
run_case() {
  local dir="/tmp/alerta-$1"
  rm -rf "${dir}" && mkdir -p "${dir}"
  set +e
  (
    # shellcheck source=/dev/null
    source /backup/copia-seguranca.sh
    DIR=${dir}
    STATUS="${DIR}/pulso-copia-status.txt"
    FAKE=$(date -d '2026-11-10 10:00' +%s)
    now_epoch() { echo "${FAKE}"; }
    copy_at() { touch -d "@$1" "${DIR}/pulso_homolog-$(date -d "@$1" +%Y%m%d-%H%M%S).sql.gz.enc"; }
    eval "$2"
  ) > "${dir}.log" 2>&1
  local rc=$?
  set -e
  if [ "${rc}" -ne 0 ]; then bad "$1: saiu com ${rc}: $(cat "${dir}.log")"; fi
}
H=3600

# 1. pasta vazia
run_case vazia 'write_status'
expect 'pasta sem nenhuma cópia' situacao SEM_COPIA /tmp/alerta-vazia/pulso-copia-status.txt
grep -q 'ALERTA: nenhuma cópia de segurança na pasta' /tmp/alerta-vazia.log && ok 'SEM_COPIA vai para o log' || bad 'SEM_COPIA sem linha no log'

# 2. cópia de 2 h → OK
run_case recente 'copy_at $((FAKE - 2 * H)); write_status'
expect 'cópia de 2 h' situacao OK /tmp/alerta-recente/pulso-copia-status.txt
expect 'cópia de 2 h' copia_mais_nova pulso_homolog-20261110-080000.sql.gz.enc /tmp/alerta-recente/pulso-copia-status.txt
expect 'cópia de 2 h' limite_horas 26 /tmp/alerta-recente/pulso-copia-status.txt

# 3. exatamente 26 h → ainda OK; 26 h e 1 s → ATRASADA
run_case limite 'copy_at $((FAKE - 26 * H)); write_status'
expect 'cópia de exatamente 26 h' situacao OK /tmp/alerta-limite/pulso-copia-status.txt
run_case passou 'copy_at $((FAKE - 26 * H - 1)); write_status'
expect 'cópia de 26 h e 1 s' situacao ATRASADA /tmp/alerta-passou/pulso-copia-status.txt
grep -q 'ALERTA: nenhuma cópia de segurança nas últimas 26 h (a mais nova tem 26 h)' /tmp/alerta-passou.log \
  && ok 'ATRASADA vai para o log' || bad "ATRASADA sem linha no log: $(cat /tmp/alerta-passou.log)"

# 4. a mais nova é a que conta (uma antiga não esconde nem dispara nada)
run_case varias 'copy_at $((FAKE - 50 * H)); copy_at $((FAKE - 3 * H)); write_status'
expect 'várias cópias: vale a mais nova' situacao OK /tmp/alerta-varias/pulso-copia-status.txt

# 5. tentativa que falha com cópia recente → FALHA, que se mantém nas reavaliações e some na próxima cópia boa
run_case falha 'copy_at $((FAKE - 8 * H)); write_status FALHA; cp "${STATUS}" "${DIR}/depois-da-falha";
  FAKE=$((FAKE + H)); write_status; cp "${STATUS}" "${DIR}/uma-hora-depois";
  copy_at "${FAKE}"; write_status OK'
expect 'tentativa que falhou' situacao FALHA /tmp/alerta-falha/depois-da-falha
expect 'tentativa que falhou' ultima_tentativa_resultado FALHA /tmp/alerta-falha/depois-da-falha
expect 'uma hora depois da falha (reavaliação)' situacao FALHA /tmp/alerta-falha/uma-hora-depois
expect 'cópia boa depois da falha' situacao OK /tmp/alerta-falha/pulso-copia-status.txt
expect 'cópia boa depois da falha' ultima_tentativa_resultado OK /tmp/alerta-falha/pulso-copia-status.txt

# 6. o log só recebe a mudança de situação (o arquivo é reescrito a cada hora)
run_case repete 'copy_at $((FAKE - 30 * H)); write_status; FAKE=$((FAKE + H)); write_status; FAKE=$((FAKE + H)); write_status'
n=$(grep -c 'ALERTA' /tmp/alerta-repete.log || true)
[ "${n}" = 1 ] && ok 'três reavaliações ATRASADA, uma linha no log' || bad "esperava 1 linha de ALERTA no log, vieram ${n}"

# 7. limite configurável
run_case config 'ALERT_HOURS=48; copy_at $((FAKE - 30 * H)); write_status'
expect 'PULSO_BACKUP_ALERTA_HORAS=48 e cópia de 30 h' situacao OK /tmp/alerta-config/pulso-copia-status.txt
set +e
out=$(PULSO_BACKUP_ALERTA_HORAS=abc bash -c 'sleep() { :; }; source /backup/copia-seguranca.sh' 2>&1)
rc=$?
set -e
if [ "${rc}" -eq 1 ] && [[ "${out}" == *'PULSO_BACKUP_ALERTA_HORAS inválido'* ]]; then
  ok 'PULSO_BACKUP_ALERTA_HORAS inválido impede a subida, com mensagem'
else
  bad "PULSO_BACKUP_ALERTA_HORAS=abc: saída ${rc}: ${out}"
fi

# 8. pasta que não aceita gravação: avisa no log e não derruba o agendador
run_case semgravar 'DIR=/nao/existe; STATUS="${DIR}/pulso-copia-status.txt"; write_status; echo "seguiu"'
grep -q 'FALHA ao gravar /nao/existe/pulso-copia-status.txt' /tmp/alerta-semgravar.log && grep -q '^seguiu$' /tmp/alerta-semgravar.log \
  && ok 'pasta sem gravação: aviso no log e o agendador segue' || bad "pasta sem gravação: $(cat /tmp/alerta-semgravar.log)"

# 9. o caso de 10/11/2026: cópia às 02:00 de 09/11; o Docker para às 03:00 de 09/11 e o serviço só parte de novo às 10:00 de
#    10/11 (o log mostrou novas partidas: um reinício, não uma suspensão, e a partida espera a próxima hora marcada). Ao
#    partir, o agendador marca ATRASADA na hora (antes, nada avisava); a cópia das 02:00 de 11/11 volta a OK.
run_case dezdenov 'CHECK_EVERY=3600
  wait_for() { FAKE=$((FAKE + $1)); if [ "${FAKE}" -ge "${END}" ]; then exit 0; fi; }
  copy_now() { copy_at "${FAKE}"; write_status OK; FAKE=$((FAKE + 1)); }
  FAKE=$(date -d "2026-11-09 01:30" +%s); END=$(date -d "2026-11-09 03:00" +%s); ( schedule )
  FAKE=$(date -d "2026-11-10 10:00" +%s); END=$(date -d "2026-11-11 03:00" +%s); ( schedule )'
grep -q '10/11/2026 10:00 ALERTA: nenhuma cópia de segurança nas últimas 26 h (a mais nova tem 32 h)' /tmp/alerta-dezdenov.log \
  && ok '10/11: estação desligada às 02:00 → ATRASADA ao voltar (10:00)' || bad "10/11: $(cat /tmp/alerta-dezdenov.log)"
grep -q '11/11/2026 02:00 Cópia em dia' /tmp/alerta-dezdenov.log \
  && ok '11/11 02:00: a cópia da noite volta o status a OK' || bad "11/11: $(cat /tmp/alerta-dezdenov.log)"
expect '11/11 depois da cópia' copia_mais_nova pulso_homolog-20261111-020000.sql.gz.enc /tmp/alerta-dezdenov/pulso-copia-status.txt

exit "${failed}"
