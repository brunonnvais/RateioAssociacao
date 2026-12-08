#!/usr/bin/env bash
# =============================================================================
# Pulso: restauração de uma cópia de segurança. Serve para cópias da 8543 e do CT105, que têm o mesmo formato. Com sudo.
#
#   sudo /opt/pulso/restaurar.sh testar <cópia.sql.gz.enc> [--sha256 <64 hex>]
#       Restaura num banco TEMPORÁRIO (pulso_homolog_restauracao), mostra as contagens e o sha256 por tabela
#       (conferir-banco.sh) e apaga o temporário. Não toca no pulso_homolog e pode rodar com o sistema no ar.
#
#   sudo /opt/pulso/restaurar.sh carregar <cópia.sql.gz.enc> --confirmo [--sha256 <64 hex>] [--recriar-instalado]
#       Carrega a cópia NO pulso_homolog. Só com o serviço parado e o banco VAZIO (a mudança da 8543 para cá). Recusa se o
#       pulso_homolog tiver dado. Restaurar por cima de um banco em uso é outra decisão, só com ordem do Bruno, e é feita
#       apagando e recriando o banco à mão.
#
# Integridade, antes de decifrar qualquer coisa:
#   - cópia do CT105: o .hmac ao lado tem de conferir (cópia alterada, corrompida ou sem .hmac é recusada);
#   - cópia da 8543, que não tem .hmac: exige --sha256 com o resumo do arquivo medido NA 8543, e ele tem de conferir.
# Os DEFINER do dump saem, porque as contas da 8543 não existem aqui: os gatilhos são recriados com a conta que restaura (root).
# O ";" que o mysqldump deixa dentro do comentário do corpo dos gatilhos da trilha também sai, porque o MySQL recusaria
# restaurar com ele. É o mesmo tratamento do teste de restauração da 8543.
# Nada de dado aparece: só nomes de tabelas, contagens e resumos sha256.
# =============================================================================
set -euo pipefail
cd /

MODO="${1:-}"
COPIA="${2:-}"
shift 2 2>/dev/null || true
KEY=/opt/pulso/segredos/backup_key
DB=pulso_homolog
TEMP=pulso_homolog_restauracao

CONFIRMO=0; RECRIAR=0; SHA=''
while [[ $# -gt 0 ]]; do
  case "$1" in
    --confirmo) CONFIRMO=1 ;;
    --recriar-instalado) RECRIAR=1 ;;
    --sha256) SHA="${2:-}"; shift ;;
    *) echo "Opção desconhecida: $1" >&2; exit 1 ;;
  esac
  shift
done

[[ $EUID -eq 0 ]] || { echo "Rode com sudo." >&2; exit 1; }
[[ "$MODO" == testar || "$MODO" == carregar ]] || { echo "Uso: restaurar.sh testar|carregar <cópia> [--confirmo] [--sha256 <hex>]" >&2; exit 1; }
[[ -s "$COPIA" ]] || { echo "Cópia não encontrada: $COPIA" >&2; exit 1; }
[[ -s "$KEY" ]] || { echo "Falta a chave da cópia em $KEY." >&2; exit 1; }

ARQUIVO_SHA=$(sha256sum "$COPIA" | cut -c1-64)
if [[ -s "$COPIA.hmac" ]]; then
  mac_key() { printf 'pulso-backup-hmac|' | cat - "$KEY" | sha256sum | cut -d' ' -f1; }
  ESPERADO=$(tr -d '[:space:]' < "$COPIA.hmac")
  ATUAL=$(openssl dgst -sha256 -mac HMAC -macopt "hexkey:$(mac_key)" -r "$COPIA" | cut -d' ' -f1)
  [[ "$ESPERADO" == "$ATUAL" ]] || { echo "CÓPIA RECUSADA: o HMAC não confere. Nada foi decifrado." >&2; exit 2; }
  echo "HMAC conferido: $(basename "$COPIA") (sha256 do arquivo $ARQUIVO_SHA)"
elif [[ "$SHA" =~ ^[0-9a-f]{64}$ ]]; then
  [[ "$SHA" == "$ARQUIVO_SHA" ]] || { echo "CÓPIA RECUSADA: o sha256 não confere com o medido na origem. Nada foi decifrado." >&2; exit 2; }
  echo "sha256 conferido com o da origem: $(basename "$COPIA") ($ARQUIVO_SHA)"
else
  echo "CÓPIA RECUSADA: sem .hmac ao lado. Para uma cópia da 8543, informe --sha256 com o resumo medido lá." >&2
  exit 2
fi

carregar_em() { # banco de destino
  openssl enc -d -aes-256-cbc -pbkdf2 -iter 200000 -pass "file:$KEY" -in "$COPIA" | gunzip \
    | sed -E 's#/\*!50017 DEFINER=`[^`]+`@`[^`]+`\*/##g; s/DEFINER=`[^`]+`@`[^`]+`//g; s#; \*/;;$# */;;#' \
    | mysql "$1"
}

if [[ "$MODO" == testar ]]; then
  mysql -e "DROP DATABASE IF EXISTS \`$TEMP\`; CREATE DATABASE \`$TEMP\` CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci"
  if ! carregar_em "$TEMP"; then
    mysql -e "DROP DATABASE IF EXISTS \`$TEMP\`"
    echo "RESTAURAÇÃO FALHOU (veja acima). O temporário foi apagado." >&2
    exit 2
  fi
  /opt/pulso/conferir-banco.sh "$TEMP"
  mysql -e "DROP DATABASE \`$TEMP\`"
  echo "RESTAURAÇÃO DE TESTE OK. O banco temporário foi apagado."
  exit 0
fi

(( CONFIRMO )) || { echo "Carregar no $DB exige --confirmo." >&2; exit 1; }
if systemctl is-active --quiet pulso; then echo "Pare o serviço antes: sudo systemctl stop pulso" >&2; exit 1; fi
TABELAS=$(mysql -N -e "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema='$DB'")
if [[ "$TABELAS" != 0 ]]; then
  # A instalação (enviar.ps1) cria as tabelas das migrações. Esse banco "recém-instalado" não tem dado da 8543 e pode ser
  # recriado vazio, mas só com --recriar-instalado e só se NENHUMA tabela, fora as que a instalação preenche, tiver linha.
  (( RECRIAR )) || { echo "O $DB já tem $TABELAS tabelas. Não carrego por cima. Se for o banco recém-instalado, acrescente --recriar-instalado." >&2; exit 1; }
  DA_INSTALACAO="'_prisma_migrations'"
  COM_DADO=$(mysql -N -e "SELECT table_name FROM information_schema.tables WHERE table_schema='$DB' AND table_type='BASE TABLE' AND table_name NOT IN ($DA_INSTALACAO)" \
    | while read -r t; do n=$(mysql -N -e "SELECT COUNT(*) FROM \`$DB\`.\`$t\`"); [[ "$n" == 0 ]] || echo "$t=$n"; done)
  if [[ -n "$COM_DADO" ]]; then
    echo "RECUSADO: o $DB tem dado além da instalação ($(echo $COM_DADO)). Nada foi apagado. Só com ordem do Bruno." >&2
    exit 1
  fi
  # As permissões das contas são por nome do banco (mysql.db) e continuam valendo depois do DROP/CREATE.
  mysql -e "DROP DATABASE \`$DB\`; CREATE DATABASE \`$DB\` CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci"
  echo "O $DB recém-instalado (sem dado da 8543) foi recriado vazio."
fi
carregar_em "$DB"
echo "Cópia carregada no $DB."
/opt/pulso/conferir-banco.sh "$DB"
