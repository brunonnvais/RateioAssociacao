#!/bin/bash
# Executado UMA vez pelo container do MySQL na criação do volume.
# Cria o banco de Development e o de TESTE com usuários SEPARADOS:
# - o usuário de desenvolvimento só acessa o banco de desenvolvimento;
# - o usuário de teste só acessa o banco de teste e bancos descartáveis ra_test_* (integração e E2E);
# assim, mesmo um teste mal configurado não consegue tocar no banco de desenvolvimento.
set -euo pipefail

mysql -uroot -p"${MYSQL_ROOT_PASSWORD}" <<SQL
CREATE DATABASE IF NOT EXISTS \`${RA_DB_NAME}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;
CREATE DATABASE IF NOT EXISTS \`${RA_TEST_DB_NAME}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;

CREATE USER IF NOT EXISTS '${RA_DB_USER}'@'%' IDENTIFIED BY '${RA_DB_PASSWORD}';
GRANT ALL PRIVILEGES ON \`${RA_DB_NAME}\`.* TO '${RA_DB_USER}'@'%';

CREATE USER IF NOT EXISTS '${RA_TEST_DB_USER}'@'%' IDENTIFIED BY '${RA_TEST_DB_PASSWORD}';
GRANT ALL PRIVILEGES ON \`${RA_TEST_DB_NAME}\`.* TO '${RA_TEST_DB_USER}'@'%';
GRANT ALL PRIVILEGES ON \`ra\_test\_%\`.* TO '${RA_TEST_DB_USER}'@'%';

FLUSH PRIVILEGES;
SQL
