#!/usr/bin/env bash
# =============================================================================
# Pulso: os passos de root do CT105. Roda com a senha do deploy (sudo com senha), digitada pelo Bruno no PowerShell dele:
#
#   ssh -t pulso-hmg "sudo bash /tmp/pulso-servidor/primeira-vez.sh"
#
# Antes, o Claude, da estação, com a chave do deploy e sem senha:
#   scp -r deploy/servidor pulso-hmg:/tmp/pulso-servidor
#   os 4 segredos para ~deploy/entrada/ (pasta 700): pulso.env, migracao.env, backup_key, backup.cnf
#
# Faz, em ordem:
#   0. a chave da Oracle (chave-mysql.sh). Se estiver vencida ou diferente da fixada, PARA aqui, antes de tudo
#   A. preparar-servidor.sh: fuso, MySQL 8.4, Node 24, usuário pulso, pastas, systemd e o cron das 02:00
#   -  portão: de B em diante, só com o MySQL 8.4 instalado e respondendo
#   B. os segredos nos lugares certos (dono e modo); as cópias de chegada são apagadas com shred
#   C. criar-banco.sh: pulso_homolog VAZIO e as três contas
#   D. sudoers-deploy, validado com visudo -c antes. Depois disso, o enviar.ps1 instala sem senha
# PODE RODAR DE NOVO: cada passo vê o que já está feito e segue; nada é sobrescrito nem recriado. Em estado ambíguo (ex.:
# um .env no lugar E outro chegando), PARA sem mexer em nada.
# Nenhum valor de senha ou chave aparece na tela.
# =============================================================================
set -euo pipefail
[[ $EUID -eq 0 ]] || { echo "Rode com sudo." >&2; exit 1; }

ENTRADA=/home/deploy/entrada
APP_DIR=/opt/pulso
AQUI=$(cd "$(dirname "$0")" && pwd)
CHEGANDO=("$ENTRADA/pulso.env" "$ENTRADA/migracao.env" "$ENTRADA/backup_key" "$ENTRADA/backup.cnf")
NO_LUGAR=("$APP_DIR/.env" "$APP_DIR/segredos/migracao.env" "$APP_DIR/segredos/backup_key" "$APP_DIR/segredos/backup.cnf")

# ---- Conferência antes de mexer em qualquer coisa ----
for f in preparar-servidor.sh chave-mysql.sh sudoers-deploy mysql-pulso.cnf criar-banco.sh instalar.sh backup.sh \
  restaurar.sh conferir-banco.sh medir-recursos.sh listar-backups.sh; do
  [[ -s "$AQUI/$f" ]] || { echo "PARADO: falta $AQUI/$f. Nada foi feito." >&2; exit 1; }
done
chegando=0; no_lugar=0
for f in "${CHEGANDO[@]}"; do [[ -s "$f" ]] && chegando=$((chegando + 1)); done
for f in "${NO_LUGAR[@]}"; do [[ -s "$f" ]] && no_lugar=$((no_lugar + 1)); done
if ! { (( chegando == 4 && no_lugar == 0 )) || (( chegando == 0 && no_lugar == 4 )); }; then
  echo "PARADO: segredos em estado misto (chegando: $chegando de 4 em $ENTRADA; no lugar: $no_lugar de 4 em $APP_DIR)." >&2
  echo "Nada foi feito. Chame o Claude: não dá para saber qual vale sem olhar." >&2
  exit 1
fi

echo "######## 0. Chave da Oracle ########"
bash "$AQUI/chave-mysql.sh"

echo "######## A. Preparação ########"
bash "$AQUI/preparar-servidor.sh"

# ---- Portão: daqui em diante, só com o MySQL 8.4 no ar ----
mysqladmin ping --silent 2>/dev/null || { echo "PARADO: o MySQL não responde. B, C e D não rodaram." >&2; exit 1; }
versao=$(mysql -N -e 'SELECT VERSION()')
[[ "$versao" == 8.4.* ]] || { echo "PARADO: MySQL $versao (esperado 8.4.x). B, C e D não rodaram." >&2; exit 1; }
echo "MySQL $versao respondendo."

echo "######## B. Segredos ########"
if (( chegando == 4 )); then
  install -m 0600 -o pulso -g pulso "$ENTRADA/pulso.env" "$APP_DIR/.env"
  install -m 0600 -o root -g root "$ENTRADA/migracao.env" "$APP_DIR/segredos/migracao.env"
  install -m 0600 -o root -g root "$ENTRADA/backup_key" "$APP_DIR/segredos/backup_key"
  install -m 0600 -o root -g root "$ENTRADA/backup.cnf" "$APP_DIR/segredos/backup.cnf"
  shred -u "${CHEGANDO[@]}"
else
  echo "Os segredos já estavam no lugar (rodada anterior); nada mudou."
fi
ls -l "$APP_DIR/.env" "$APP_DIR/segredos/"

echo "######## C. Banco vazio ########"
conta() { mysql -N -e "SELECT COUNT(*) FROM mysql.user WHERE user='$1' AND host='$2'"; }
if mysql -N -e "SHOW DATABASES LIKE 'pulso_homolog'" | grep -qx pulso_homolog; then
  [[ "$(conta pulso_app 127.0.0.1)" == 1 && "$(conta pulso_migracao 127.0.0.1)" == 1 && "$(conta pulso_backup localhost)" == 1 ]] \
    || { echo "PARADO: o pulso_homolog existe, mas falta alguma das três contas. D não rodou." >&2; exit 1; }
  echo "O pulso_homolog e as três contas já existiam (rodada anterior); nada mudou."
else
  "$APP_DIR/criar-banco.sh"
fi

echo "######## D. sudo do deploy (lista curta, sem senha) ########"
# O deploy lê o log do serviço sem sudo (journalctl -u pulso): grupo systemd-journal, só leitura dos logs.
usermod -aG systemd-journal deploy
visudo -c -f "$AQUI/sudoers-deploy"
install -m 0440 -o root -g root "$AQUI/sudoers-deploy" /etc/sudoers.d/90-deploy-pulso
visudo -c

echo
echo "PRIMEIRA VEZ CONCLUÍDA. Próximo passo (sem senha, pelo Claude): enviar.ps1 com o pacote."
