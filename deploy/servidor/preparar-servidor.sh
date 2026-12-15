#!/usr/bin/env bash
# =============================================================================
# Pulso: preparação do CT105 da Lustoza. Roda como root, chamado pelo primeira-vez.sh, e pode rodar de novo sem estragar
# o que já foi feito.
#
# Instala o MySQL 8.4 LTS (o mesmo ramo da 8543) e o Node 24, nas versões fixadas abaixo. Cria o usuário do serviço, as
# pastas, a unidade do systemd e o cron da cópia de segurança.
# NÃO instala a aplicação: ela chega pronta pelo enviar.ps1.
# NÃO cria o banco: o banco e as contas nascem no criar-banco.sh, depois que os segredos chegam.
# Modelo: o CT101 do PeopleFlow (deploy/servidor/preparar-servidor.sh do repositório dele). Nada é feito no CT100, CT101
# ou CT104.
# =============================================================================
set -euo pipefail

APP_DIR=/opt/pulso
USUARIO=pulso
MIGRADOR=pulso-migracao
BACKUPS=/var/backups/pulso
AQUI=$(cd "$(dirname "$0")" && pwd)
# Versões fixas (política do projeto: versão exata, publicada há pelo menos 2 semanas). Se o repositório não tiver mais a
# versão, o apt para aqui e nós atualizamos o pino.
# - MySQL: o mesmo ramo LTS da 8543 (8.4). O repositório da Oracle só mantém a mais nova do ramo: em 08/12/2026, era a
#   8.4.13.1, publicada em 15/10/2026. A 8543 roda a 8.4.11, da mesma linha LTS, e o dump é compatível (ensaiado).
# - Node: o mesmo da imagem do pacote (24.22.1).
MYSQL_VERSAO=8.4.13.1-1ubuntu24.04
NODE_VERSAO=24.22.1-1nodesource1

[[ $EUID -eq 0 ]] || { echo "Rode com sudo." >&2; exit 1; }

echo "== 1/8 Fuso horário (logs e cron em Brasília) =="
timedatectl set-timezone America/Sao_Paulo 2>/dev/null || ln -sf /usr/share/zoneinfo/America/Sao_Paulo /etc/localtime

echo "== 2/8 Pacotes básicos =="
export DEBIAN_FRONTEND=noninteractive
# Segunda rodada: a lista da Oracle já existe. Com a chave vencida no lugar, o apt-get update falharia aqui.
[[ ! -e /etc/apt/sources.list.d/mysql.list ]] || bash "$AQUI/chave-mysql.sh"
apt-get update -qq
apt-get install -y --no-install-recommends ca-certificates curl gnupg openssl gzip lsb-release

echo "== 3/8 MySQL 8.4 LTS (repositório oficial da Oracle) =="
bash "$AQUI/chave-mysql.sh"
echo "deb [signed-by=/etc/apt/keyrings/mysql.gpg] http://repo.mysql.com/apt/ubuntu $(lsb_release -cs) mysql-8.4-lts" \
  > /etc/apt/sources.list.d/mysql.list
apt-get update -qq
if ! command -v mysqld >/dev/null 2>&1; then
  apt-get install -y --no-install-recommends "mysql-server=$MYSQL_VERSAO" "mysql-community-server=$MYSQL_VERSAO" \
    "mysql-client=$MYSQL_VERSAO" "mysql-community-client=$MYSQL_VERSAO" \
    "mysql-community-server-core=$MYSQL_VERSAO" "mysql-community-client-core=$MYSQL_VERSAO" \
    "mysql-common=$MYSQL_VERSAO" "mysql-community-client-plugins=$MYSQL_VERSAO"
  # As atualizações do Ubuntu não trocam o MySQL sozinhas: a troca de versão é decisão nossa.
  apt-mark hold mysql-server mysql-community-server mysql-community-server-core mysql-client mysql-community-client \
    mysql-community-client-core mysql-common mysql-community-client-plugins >/dev/null
fi
install -m 0644 -o root -g root "$AQUI/mysql-pulso.cnf" /etc/mysql/mysql.conf.d/zz-pulso.cnf
systemctl enable mysql
systemctl restart mysql
for _ in $(seq 1 30); do mysqladmin ping --silent 2>/dev/null && break; sleep 2; done
mysqladmin ping --silent || { echo "PARADO: o MySQL não respondeu em 60 s (journalctl -u mysql)." >&2; exit 1; }
mysql -N -e "SELECT VERSION(), @@time_zone, @@innodb_buffer_pool_size DIV 1048576, @@performance_schema"

echo "== 4/8 Node 24 (NodeSource) =="
if [[ "$(node --version 2>/dev/null || true)" != "v${NODE_VERSAO%%-*}" ]]; then
  install -d -m 0755 /etc/apt/keyrings
  # PENDENTE (revisão de 14/12/2026, B8): a chave da NodeSource entra sem impressão digital fixada (a da Oracle é conferida
  # no chave-mysql.sh). Fixar depende de uma fonte da impressão que não seja o próprio site; até lá, o Node fica no pino e
  # retido (apt-mark hold), e a chave só é baixada quando o Node muda de versão.
  curl -fsSL https://deb.nodesource.com/gpgkey/nodesource-repo.gpg.key | gpg --dearmor --yes -o /etc/apt/keyrings/nodesource.gpg
  echo "deb [signed-by=/etc/apt/keyrings/nodesource.gpg] https://deb.nodesource.com/node_24.x nodistro main" \
    > /etc/apt/sources.list.d/nodesource.list
  apt-get update -qq
  apt-get install -y --no-install-recommends --allow-downgrades "nodejs=$NODE_VERSAO"
  apt-mark hold nodejs >/dev/null
fi
node --version

echo "== 5/8 Usuário e pastas =="
# Usuário de sistema, sem shell e sem senha: quem invadir a aplicação não tem onde entrar.
id -u "$USUARIO" >/dev/null 2>&1 || useradd --system --home "$APP_DIR" --shell /usr/sbin/nologin "$USUARIO"
# Revisão de 14/12/2026 (M1): as migrações rodam com um usuário só delas, também sem shell. Ele lê o código (grupo pulso),
# mas a aplicação, que roda como pulso, não enxerga o processo dele (nem a senha da conta DDL no ambiente).
id -u "$MIGRADOR" >/dev/null 2>&1 || useradd --system --no-create-home --home-dir /nonexistent --shell /usr/sbin/nologin "$MIGRADOR"
usermod -aG "$USUARIO" "$MIGRADOR"
install -d -m 0755 -o root -g root "$APP_DIR"
# Só na 1ª vez: depois, o app/ é do root com o grupo pulso (instalar.sh), e uma nova rodada não pode devolvê-lo ao pulso.
[[ -d "$APP_DIR/app" ]] || install -d -m 0750 -o "$USUARIO" -g "$USUARIO" "$APP_DIR/app"
# releases/ é do deploy: o scp entrega o pacote sem sudo e sem pôr o deploy no grupo da aplicação.
install -d -m 0750 -o deploy -g deploy "$APP_DIR/releases"
# Segredos que não são da aplicação (a chave da cópia, a conta da cópia e a das migrações): só root.
install -d -m 0700 -o root -g root "$APP_DIR/segredos"
install -d -m 0700 -o root -g root "$BACKUPS"
for script in criar-banco.sh instalar.sh conferir-pacote.sh backup.sh rotacao-copias.sh restaurar.sh conferir-banco.sh \
  medir-recursos.sh listar-backups.sh; do
  install -m 0755 -o root -g root "$AQUI/$script" "$APP_DIR/$script"
done

echo "== 6/8 Unidade do systemd =="
cat > /etc/systemd/system/pulso.service <<UNIT
[Unit]
Description=Pulso (homologação)
After=network-online.target mysql.service
Wants=network-online.target
Requires=mysql.service

[Service]
Type=simple
User=$USUARIO
Group=$USUARIO
WorkingDirectory=$APP_DIR/app
# O .env é lido pelo próprio Node (--env-file). Ele tem a conta do app (só SELECT/INSERT/UPDATE/DELETE), e não a das
# migrações: uma falha no app não consegue apagar os gatilhos que protegem a trilha.
ExecStart=/usr/bin/node --env-file=$APP_DIR/.env --max-old-space-size=256 src/server/index.js
Restart=always
RestartSec=5
# 1 GB dividido com o MySQL. O que não pode cair é o banco: a aplicação volta sozinha; um banco interrompido no meio de uma
# escrita, não.
MemoryHigh=380M
MemoryMax=480M
OOMPolicy=continue

NoNewPrivileges=true
PrivateTmp=true
ProtectSystem=strict
ProtectHome=true
ReadOnlyPaths=$APP_DIR/app
ProtectKernelTunables=true
ProtectControlGroups=true
RestrictSUIDSGID=true

StandardOutput=journal
StandardError=journal
SyslogIdentifier=pulso

[Install]
WantedBy=multi-user.target
UNIT
systemctl daemon-reload

echo "== 7/8 Cópia de segurança diária =="
cat > /etc/cron.d/pulso-backup <<CRON
# Cópia do banco todo dia às 02:00 (Brasília), guardando as 14 mais novas.
MAILTO=""
0 2 * * * root $APP_DIR/backup.sh >> $BACKUPS/backup.log 2>&1
CRON
chmod 0644 /etc/cron.d/pulso-backup
# B9 (revisão de 14/12): o log das cópias gira toda semana (8 semanas guardadas, compactadas).
cat > /etc/logrotate.d/pulso-backup <<ROTATE
$BACKUPS/backup.log {
  weekly
  rotate 8
  compress
  missingok
  notifempty
  create 0600 root root
}
ROTATE
chmod 0644 /etc/logrotate.d/pulso-backup

echo "== 8/8 Conferência =="
"$APP_DIR/medir-recursos.sh" || true
