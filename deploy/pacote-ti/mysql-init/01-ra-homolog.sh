#!/bin/bash
# Roda UMA vez, na criação do volume do banco: o banco ra_homolog e três contas (senhas do volume interno "segredos"):
#   - ra_migracao: DDL (tabelas, gatilhos), usada SÓ pelas migrações na subida do app;
#   - ra_app: só SELECT/INSERT/UPDATE/DELETE. Sem DROP, ALTER nem TRIGGER, a conta do app não consegue apagar a trilha
#     (TRUNCATE exige DROP) nem desligar os gatilhos que barram UPDATE/DELETE em audit_entries (revisão da E0, M2);
#   - ra_backup: leitura do ra_homolog e o banco temporário do teste de restauração.
set -euo pipefail

APP_PASSWORD="$(cat /segredos/db_password)"
MIGRATION_PASSWORD="$(cat /segredos/migration_db_password)"
BACKUP_PASSWORD="$(cat /segredos/backup_db_password)"

mysql -uroot -p"${MYSQL_ROOT_PASSWORD:-$(cat /segredos/mysql_root_password)}" <<SQL
CREATE DATABASE IF NOT EXISTS \`ra_homolog\` CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;
CREATE USER IF NOT EXISTS 'ra_app'@'%' IDENTIFIED BY '${APP_PASSWORD}';
GRANT SELECT, INSERT, UPDATE, DELETE ON \`ra_homolog\`.* TO 'ra_app'@'%';
CREATE USER IF NOT EXISTS 'ra_migracao'@'%' IDENTIFIED BY '${MIGRATION_PASSWORD}';
GRANT ALL PRIVILEGES ON \`ra_homolog\`.* TO 'ra_migracao'@'%';
CREATE USER IF NOT EXISTS 'ra_backup'@'%' IDENTIFIED BY '${BACKUP_PASSWORD}';
GRANT SELECT, SHOW VIEW, TRIGGER, EVENT, LOCK TABLES ON \`ra_homolog\`.* TO 'ra_backup'@'%';
GRANT ALL PRIVILEGES ON \`ra_homolog_restauracao\`.* TO 'ra_backup'@'%';
FLUSH PRIVILEGES;
SQL
