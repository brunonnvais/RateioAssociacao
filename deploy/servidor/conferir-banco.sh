#!/usr/bin/env bash
# =============================================================================
# Pulso: conferência de um banco. Para cada tabela, mostra a contagem de linhas e um sha256 do conteúdo (todas as colunas,
# na ordem da chave primária). No fim, mostra o total de linhas e um sha256 geral. NENHUM dado aparece: só nomes de tabelas,
# números e resumos. Dois bancos com o mesmo conteúdo dão os mesmos resumos. É assim que a 8543, o CT105 e a cópia de teste
# na estação são comparados na mudança. Copiado do PeopleFlow (deploy/servidor/conferir-banco.sh), com a mesma lógica.
#
#   conferir-banco.sh <banco>
#
# Fala com o MySQL pelo comando "mysql", com as opções de MYSQL_OPTS (vazio = root pelo socket, no CT105). Na 8543 (dentro
# do container do banco, sem mostrar a senha):
#   docker compose exec -T mysql bash -c \
#     'export MYSQL_PWD="$(cat /segredos/mysql_root_password)"; MYSQL_OPTS=-uroot bash -s pulso_homolog' < conferir-banco.sh
# =============================================================================
set -euo pipefail
BANCO="${1:?informe o banco}"
[[ "$BANCO" =~ ^[a-z0-9_]{1,64}$ ]] || { echo "Nome de banco inválido." >&2; exit 1; }
read -r -a OPTS <<< "${MYSQL_OPTS:-}"
q() { mysql "${OPTS[@]}" -N -B -e "$1"; }

# Monta, para cada tabela, um SELECT que devolve três colunas: a tabela, a contagem e o sha256 de todas as linhas. Cada linha
# vira o sha256 das suas colunas, separadas por 0x1F, com NULL marcado como \N. As linhas entram na ordem da chave primária.
SQL=$(q "SET SESSION group_concat_max_len = 1048576;
SELECT CONCAT(
  'SELECT ''', t.table_name, ''', COUNT(*), IFNULL(SHA2(GROUP_CONCAT(SHA2(CONCAT_WS(0x1F,',
  (SELECT GROUP_CONCAT(CONCAT('IFNULL(CAST(\`', c.column_name, '\` AS CHAR), ''\\\\N'')') ORDER BY c.ordinal_position SEPARATOR ',')
     FROM information_schema.columns c WHERE c.table_schema = t.table_schema AND c.table_name = t.table_name),
  '), 256) ORDER BY ',
  IFNULL((SELECT GROUP_CONCAT(CONCAT('\`', k.column_name, '\`') ORDER BY k.ordinal_position SEPARATOR ',')
     FROM information_schema.key_column_usage k
     WHERE k.table_schema = t.table_schema AND k.table_name = t.table_name AND k.constraint_name = 'PRIMARY'),
   (SELECT GROUP_CONCAT(CONCAT('\`', c.column_name, '\`') ORDER BY c.ordinal_position SEPARATOR ',')
     FROM information_schema.columns c WHERE c.table_schema = t.table_schema AND c.table_name = t.table_name)),
  ' SEPARATOR ''''), 256), ''vazia'') FROM \`', t.table_schema, '\`.\`', t.table_name, '\`;')
FROM information_schema.tables t
WHERE t.table_schema = '$BANCO' AND t.table_type = 'BASE TABLE'
ORDER BY t.table_name")

[[ -n "$SQL" ]] || { echo "O banco $BANCO não tem tabelas." >&2; exit 1; }
SAIDA=$(mysql "${OPTS[@]}" -N -B -e "SET SESSION group_concat_max_len = 1073741824; $SQL")

printf '%-34s %9s  %s\n' TABELA LINHAS 'SHA256 (16 primeiros)'
TOTAL=0
while IFS=$'\t' read -r tabela linhas resumo; do
  printf '%-34s %9s  %s\n' "$tabela" "$linhas" "${resumo:0:16}"
  TOTAL=$((TOTAL + linhas))
done <<< "$SAIDA"
TABELAS=$(wc -l <<< "$SAIDA")
GERAL=$(printf '%s\n' "$SAIDA" | sha256sum | cut -c1-64)
echo "---"
echo "banco $BANCO: $TABELAS tabelas, $TOTAL linhas, sha256 geral $GERAL"
