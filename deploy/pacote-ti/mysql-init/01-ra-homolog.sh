#!/bin/bash
# Roda UMA vez, na criação do volume do banco: o banco ra_homolog, a conta do app (só esse banco) e a conta da cópia
# de segurança (leitura do ra_homolog e o banco temporário do teste de restauração). Senhas do volume interno "segredos".
set -euo pipefail

APP_PASSWORD="$(cat /segredos/db_password)"
BACKUP_PASSWORD="$(cat /segredos/backup_db_password)"

mysql -uroot -p"${MYSQL_ROOT_PASSWORD:-$(cat /segredos/mysql_root_password)}" <<SQL
CREATE DATABASE IF NOT EXISTS \`ra_homolog\` CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;
CREATE USER IF NOT EXISTS 'ra_app'@'%' IDENTIFIED BY '${APP_PASSWORD}';
GRANT ALL PRIVILEGES ON \`ra_homolog\`.* TO 'ra_app'@'%';
CREATE USER IF NOT EXISTS 'ra_backup'@'%' IDENTIFIED BY '${BACKUP_PASSWORD}';
GRANT SELECT, SHOW VIEW, TRIGGER, EVENT, LOCK TABLES ON \`ra_homolog\`.* TO 'ra_backup'@'%';
GRANT ALL PRIVILEGES ON \`ra_homolog_restauracao\`.* TO 'ra_backup'@'%';
FLUSH PRIVILEGES;
SQL
