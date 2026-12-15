#!/usr/bin/env bash
# =============================================================================
# Pulso: a carga da mudança da 8543 para o CT105 (o passo 5 do docs/planos/servidor-lustoza.md, seção 6). É a única parte
# da mudança que pede a senha do deploy; o Bruno roda no PowerShell dele:
#
#   ssh -t pulso-hmg "sudo bash /tmp/pulso-servidor/carga-mudanca.sh <cópia> <sha256 da 8543>"
#
# Faz, em ordem, e para no primeiro erro:
#   1. para o serviço
#   2. carrega a cópia da 8543 no pulso_homolog recém-instalado (restaurar.sh carregar --confirmo --recriar-instalado).
#      O restaurar.sh recusa se o sha256 não conferir ou se o banco tiver qualquer dado além da instalação
#   3. ajusta o proxy do firewall da Lustoza (PULSO_TRUST_PROXY=10.210.0.4, medido com ss em 08/12) e o limite de login
#      por IP (30, como na 8543)
#   4. confere o banco (conferir-banco.sh) ANTES de subir o serviço, e sobe
# Nada de dado aparece: só contagens e resumos sha256.
#
# USO ÚNICO: a mudança foi feita em 08/12/2026 e não se repete (o restaurar.sh recusa carregar num banco com dado). Fica no
# repositório como registro. Se um dia for preciso outra carga, ela passa pela regra do primeira-vez.sh (revisão de 14/12,
# M3): rodar de uma cópia do root com o sha256 conferido, nunca direto do /tmp.
# =============================================================================
set -euo pipefail
[[ $EUID -eq 0 ]] || { echo "Rode com sudo." >&2; exit 1; }
COPIA="${1:?informe a cópia (/tmp/pulso_homolog-....sql.gz.enc)}"
SHA="${2:?informe o sha256 medido na 8543}"
ENV_FILE=/opt/pulso/.env

echo "== 1/4 Parando o serviço =="
systemctl stop pulso

echo "== 2/4 Carga da cópia da 8543 =="
/opt/pulso/restaurar.sh carregar "$COPIA" --confirmo --sha256 "$SHA" --recriar-instalado

echo "== 3/4 Proxy do firewall e limite de login por IP =="
sed -i -e 's/^PULSO_TRUST_PROXY=.*/PULSO_TRUST_PROXY=10.210.0.4/' -e 's/^PULSO_LOGIN_LIMITE_POR_IP=.*/PULSO_LOGIN_LIMITE_POR_IP=30/' "$ENV_FILE"
grep -E '^PULSO_(TRUST_PROXY|LOGIN_LIMITE_POR_IP)=' "$ENV_FILE"

echo "== 4/4 Subindo =="
systemctl start pulso
for _ in $(seq 1 30); do
  if curl -fs -o /dev/null http://127.0.0.1:5190/health/live; then
    echo "No ar: $(curl -fsS http://127.0.0.1:5190/api/ambiente)"
    echo "CARGA CONCLUÍDA."
    exit 0
  fi
  sleep 2
done
echo "NÃO SUBIU em 60 s:" >&2
journalctl -u pulso -n 30 --no-pager >&2
exit 1
