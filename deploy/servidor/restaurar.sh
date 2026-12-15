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
# DEFINER: os do dump (contas da 8543, que não existem aqui) são TROCADOS pela conta das migrações, `pulso_migracao`@`127.0.0.1`
# (revisão independente de 14/12/2026, M2). Assim os gatilhos da trilha ficam com o mesmo dono de uma instalação nova, e não
# com o root que restaura. Ensaiado num MySQL 8.4.13 descartável (14/12): com a troca, a conta do app grava, o UPDATE na trilha
# é barrado pelo gatilho e a conta das migrações consegue alterar a tabela e o gatilho.
# O ";" que o mysqldump deixa dentro do comentário do corpo dos gatilhos da trilha também sai, porque o MySQL recusaria
# restaurar com ele. É o mesmo tratamento do teste de restauração da 8543.
# Carga que falha no meio (M5): ANTES de mexer no pulso_homolog, a cópia é carregada num temporário (se falhar ali, o
# pulso_homolog nem foi tocado). Se ainda assim a carga no pulso_homolog falhar, a tela diz o estado e fica a marca
# /opt/pulso/segredos/CARGA-INCOMPLETA: só com ela a mesma carga pode recriar o banco pela metade (--retomar-incompleta).
# Nada de dado aparece: só nomes de tabelas, contagens e resumos sha256.
# =============================================================================
set -euo pipefail
cd /

USO="Uso: restaurar.sh testar|carregar <cópia> [--confirmo] [--sha256 <64 hex>] [--recriar-instalado] [--retomar-incompleta]"
[[ $# -ge 2 ]] || { echo "$USO" >&2; exit 1; }
MODO="$1"
COPIA="$2"
shift 2
KEY=/opt/pulso/segredos/backup_key
MARCA=/opt/pulso/segredos/CARGA-INCOMPLETA
DB=pulso_homolog
TEMP=pulso_homolog_restauracao
DEFINER='`pulso_migracao`@`127.0.0.1`'

CONFIRMO=0; RECRIAR=0; RETOMAR=0; SHA=''
while [[ $# -gt 0 ]]; do
  case "$1" in
    --confirmo) CONFIRMO=1 ;;
    --recriar-instalado) RECRIAR=1 ;;
    --retomar-incompleta) RETOMAR=1 ;;
    --sha256)
      [[ $# -ge 2 && "$2" =~ ^[0-9a-f]{64}$ ]] || { echo "--sha256 precisa de 64 caracteres hexadecimais (minúsculos)." >&2; exit 1; }
      SHA="$2"; shift ;;
    *) echo "Opção desconhecida: $1" >&2; echo "$USO" >&2; exit 1 ;;
  esac
  shift
done

[[ $EUID -eq 0 ]] || { echo "Rode com sudo." >&2; exit 1; }
[[ "$MODO" == testar || "$MODO" == carregar ]] || { echo "$USO" >&2; exit 1; }
[[ -f "$COPIA" && ! -L "$COPIA" && -s "$COPIA" ]] || { echo "Cópia não encontrada (ou é um link): $COPIA" >&2; exit 1; }
[[ -s "$KEY" ]] || { echo "Falta a chave da cópia em $KEY." >&2; exit 1; }

ARQUIVO_SHA=$(sha256sum "$COPIA" | cut -c1-64)
if [[ -s "$COPIA.hmac" ]]; then
  mac_key() { printf 'pulso-backup-hmac|' | cat - "$KEY" | sha256sum | cut -d' ' -f1; }
  ESPERADO=$(tr -d '[:space:]' < "$COPIA.hmac")
  ATUAL=$(openssl dgst -sha256 -mac HMAC -macopt "hexkey:$(mac_key)" -r "$COPIA" | cut -d' ' -f1)
  [[ "$ESPERADO" == "$ATUAL" ]] || { echo "CÓPIA RECUSADA: o HMAC não confere. Nada foi decifrado." >&2; exit 2; }
  echo "HMAC conferido: $(basename "$COPIA") (sha256 do arquivo $ARQUIVO_SHA)"
elif [[ -n "$SHA" ]]; then
  [[ "$SHA" == "$ARQUIVO_SHA" ]] || { echo "CÓPIA RECUSADA: o sha256 não confere com o medido na origem. Nada foi decifrado." >&2; exit 2; }
  echo "sha256 conferido com o da origem: $(basename "$COPIA") ($ARQUIVO_SHA)"
else
  echo "CÓPIA RECUSADA: sem .hmac ao lado. Para uma cópia da 8543, informe --sha256 com o resumo medido lá." >&2
  exit 2
fi

carregar_em() { # banco de destino
  openssl enc -d -aes-256-cbc -pbkdf2 -iter 200000 -pass "file:$KEY" -in "$COPIA" | gunzip \
    | sed -E "s#DEFINER=\`[^\`]+\`@\`[^\`]+\`#DEFINER=$DEFINER#g; s#; \*/;;\$# */;;#" \
    | mysql "$1"
}

recriar() { mysql -e "DROP DATABASE IF EXISTS \`$1\`; CREATE DATABASE \`$1\` CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci"; }

# Revisão de 14/12 (B7): o temporário sai em qualquer saída, inclusive se o conferir-banco.sh falhar.
apagar_temp() { mysql -e "DROP DATABASE IF EXISTS \`$TEMP\`" 2>/dev/null || true; }
trap apagar_temp EXIT

if [[ "$MODO" == testar ]]; then
  recriar "$TEMP"
  if ! carregar_em "$TEMP"; then
    echo "RESTAURAÇÃO FALHOU (veja acima). O temporário foi apagado." >&2
    exit 2
  fi
  /opt/pulso/conferir-banco.sh "$TEMP"
  echo "RESTAURAÇÃO DE TESTE OK. O banco temporário foi apagado."
  exit 0
fi

(( CONFIRMO )) || { echo "Carregar no $DB exige --confirmo." >&2; exit 1; }
if systemctl is-active --quiet pulso; then echo "Pare o serviço antes: sudo systemctl stop pulso" >&2; exit 1; fi

if (( RETOMAR )); then
  [[ -f "$MARCA" ]] || { echo "RECUSADO: --retomar-incompleta só vale depois de uma carga que falhou no meio (falta $MARCA)." >&2; exit 1; }
  echo "Retomando a carga que ficou pela metade ($(cat "$MARCA"))."
else
  [[ ! -f "$MARCA" ]] || { echo "RECUSADO: uma carga anterior ficou pela metade ($(cat "$MARCA")). Use --retomar-incompleta." >&2; exit 1; }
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
  fi
fi

# M5: primeiro num temporário. Se a cópia não carrega, o pulso_homolog nem foi tocado.
echo "Ensaio da carga num banco temporário ($TEMP)..."
recriar "$TEMP"
carregar_em "$TEMP" || { echo "A CÓPIA NÃO CARREGOU NO TEMPORÁRIO. O $DB não foi tocado." >&2; exit 2; }
apagar_temp
echo "Ensaio OK. Carregando no $DB."

printf '%s %s\n' "$(date '+%d/%m/%Y %H:%M')" "$(basename "$COPIA")" > "$MARCA"
chmod 600 "$MARCA"
avisar_incompleta() {
  echo >&2
  echo "ESTADO: a carga no $DB FALHOU DEPOIS de recriá-lo: o banco está PELA METADE e o serviço continua parado." >&2
  echo "Não suba o serviço. Para recomeçar a mesma carga:" >&2
  echo "  sudo /opt/pulso/restaurar.sh carregar $COPIA --confirmo${SHA:+ --sha256 $SHA} --retomar-incompleta" >&2
}
# As permissões das contas são por nome do banco (mysql.db) e continuam valendo depois do DROP/CREATE.
recriar "$DB"
echo "O $DB foi recriado vazio."
if ! carregar_em "$DB"; then avisar_incompleta; exit 2; fi
echo "Cópia carregada no $DB."
if ! /opt/pulso/conferir-banco.sh "$DB"; then avisar_incompleta; exit 2; fi
rm -f "$MARCA"
