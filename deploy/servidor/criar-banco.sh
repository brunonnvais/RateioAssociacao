#!/usr/bin/env bash
# =============================================================================
# Pulso: cria o banco pulso_homolog e as três contas. Roda UMA vez, com sudo, depois que os segredos chegaram (o
# primeira-vez.sh chama este script).
#
#   sudo /opt/pulso/criar-banco.sh
#
# As três contas são as mesmas da 8543 (deploy/pacote-ti/mysql-init/01-pulso-homolog.sh):
# - pulso_app@'127.0.0.1': a aplicação, com SÓ SELECT/INSERT/UPDATE/DELETE. Sem DROP, ALTER nem TRIGGER, ela não consegue
#   apagar a trilha (TRUNCATE exige DROP) nem desligar os gatilhos que barram UPDATE/DELETE em audit_entries (E0, M2).
#   A senha é a PULSO_DB_PASSWORD do /opt/pulso/.env.
# - pulso_migracao@'127.0.0.1': DDL no pulso_homolog, usada SÓ pelo instalar.sh (prisma migrate deploy). A senha fica em
#   /opt/pulso/segredos/migracao.env (root), que o app não lê.
# - pulso_backup@localhost: a cópia de segurança (leitura do pulso_homolog). A senha fica em /opt/pulso/segredos/backup.cnf.
# A conta do app e a das migrações usam TCP em 127.0.0.1. Com skip-name-resolve, 127.0.0.1 NÃO casa com 'localhost'.
# As senhas são NOVAS, geradas pelo gerar-env-servidor.ps1: servidor novo não herda credencial da 8543.
# O root do MySQL entra só pelo socket (auth_socket), sem senha, e só de dentro da máquina.
# Nunca mostra uma senha: elas vão para o MySQL pela entrada padrão, não pela linha de comando.
# =============================================================================
set -euo pipefail
[[ $EUID -eq 0 ]] || { echo "Rode com sudo." >&2; exit 1; }

ENV_FILE=/opt/pulso/.env
MIGRACAO_ENV=/opt/pulso/segredos/migracao.env
BACKUP_CNF=/opt/pulso/segredos/backup.cnf
for f in "$ENV_FILE" "$MIGRACAO_ENV" "$BACKUP_CNF"; do [[ -s "$f" ]] || { echo "Falta $f." >&2; exit 1; }; done

value() { sed -n "s/^$1=//p" "$2" | head -1 | sed -E 's/^"(.*)"$/\1/'; }
APP_PASSWORD=$(value PULSO_DB_PASSWORD "$ENV_FILE")
MIGRATION_PASSWORD=$(value PULSO_DB_PASSWORD "$MIGRACAO_ENV")
BACKUP_PASSWORD=$(value password "$BACKUP_CNF")
[[ -n "$APP_PASSWORD" && -n "$MIGRATION_PASSWORD" && -n "$BACKUP_PASSWORD" ]] || { echo "Senha ausente nos segredos." >&2; exit 1; }
# Geradas em base64url (letras, números, "-" e "_"): nada que precise de escape no SQL.
[[ "$APP_PASSWORD$MIGRATION_PASSWORD$BACKUP_PASSWORD" =~ ^[A-Za-z0-9_-]+$ ]] || { echo "Senha fora do formato esperado (base64url)." >&2; exit 1; }

if mysql -N -e "SHOW DATABASES LIKE 'pulso_homolog'" | grep -qx pulso_homolog; then
  echo "O banco pulso_homolog já existe. Nada foi feito (este script não apaga nem recria)." >&2
  exit 1
fi

mysql <<SQL
CREATE DATABASE \`pulso_homolog\` CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;
CREATE USER 'pulso_app'@'127.0.0.1' IDENTIFIED BY '${APP_PASSWORD}';
GRANT SELECT, INSERT, UPDATE, DELETE ON \`pulso_homolog\`.* TO 'pulso_app'@'127.0.0.1';
CREATE USER 'pulso_migracao'@'127.0.0.1' IDENTIFIED BY '${MIGRATION_PASSWORD}';
GRANT ALL PRIVILEGES ON \`pulso_homolog\`.* TO 'pulso_migracao'@'127.0.0.1';
CREATE USER 'pulso_backup'@'localhost' IDENTIFIED BY '${BACKUP_PASSWORD}';
GRANT SELECT, SHOW VIEW, TRIGGER, EVENT, LOCK TABLES ON \`pulso_homolog\`.* TO 'pulso_backup'@'localhost';
FLUSH PRIVILEGES;
SQL
echo "Banco pulso_homolog criado, com as contas pulso_app e pulso_migracao (em 127.0.0.1) e pulso_backup (em localhost)."
