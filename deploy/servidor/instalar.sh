#!/usr/bin/env bash
# =============================================================================
# Pulso: instala no CT105 o pacote que chegou por scp. É chamado pelo enviar.ps1, e também serve à mão:
#
#   sudo /opt/pulso/instalar.sh /opt/pulso/releases/pulso-AAAAMMDD-HHMMSS-<commit>.tar.gz
#
# VOLTAR À VERSÃO ANTERIOR = rodar este mesmo script com o pacote anterior, que continua em releases/. As migrações só
# acrescentam: com as novas já aplicadas, o "migrate deploy" do pacote antigo não tem nada a fazer, e a versão anterior volta
# sem mexer em dado. Restaurar o BANCO é outra coisa (restaurar.sh) e só com ordem do Bruno.
# Guarda os 3 pacotes mais novos em releases/.
#
# Códigos de saída (o enviar.ps1 usa para dizer o que ficou no ar):
#   1 = recusado antes de mexer em qualquer coisa (pacote, sha256, segredos)
#   3 = a migração falhou: a aplicação NÃO foi trocada, a versão de antes continua no ar
#   4 = a versão nova foi trocada e não subiu: a de antes está em /opt/pulso/app.anterior
# Revisão independente de 14/12/2026: A1 (pacote só com arquivos e pastas, aberto sem dono nem modo do pacote; VERSAO só se
# for arquivo comum), M1 (migração com o usuário próprio pulso-migracao, que o app não enxerga), B1 (sha256 do PRÓPRIO
# pacote), B2 (status sem abortar por SIGPIPE) e B3 (códigos de saída acima).
# =============================================================================
set -euo pipefail

PACOTE="${1:?informe o .tar.gz do pacote}"
APP_DIR=/opt/pulso
USUARIO=pulso
MIGRADOR=pulso-migracao
PORTA=5190
GUARDAR=3
MIGRACAO_ENV="$APP_DIR/segredos/migracao.env"

[[ $EUID -eq 0 ]] || { echo "Rode com sudo." >&2; exit 1; }
[[ -f "$PACOTE" && ! -L "$PACOTE" && -s "$PACOTE" ]] || { echo "Pacote vazio, inexistente ou link: $PACOTE" >&2; exit 1; }
[[ "$(realpath "$PACOTE")" == "$APP_DIR/releases/"* ]] || { echo "O pacote tem de estar em $APP_DIR/releases/." >&2; exit 1; }
[[ -s "$APP_DIR/.env" ]] || { echo "Falta $APP_DIR/.env (segredos)." >&2; exit 1; }
[[ -s "$MIGRACAO_ENV" ]] || { echo "Falta $MIGRACAO_ENV (conta das migrações)." >&2; exit 1; }
id -u "$MIGRADOR" >/dev/null 2>&1 \
  || { echo "Falta o usuário $MIGRADOR (revisão de 14/12): rode antes o preparar-servidor.sh. Nada foi instalado." >&2; exit 1; }

# O sha256 que veio da estação do Bruno é obrigatório: um pacote alterado no caminho não é instalado. Compara o resumo do
# PRÓPRIO pacote com o 1º campo do .sha256 (o "sha256sum -c" conferia o arquivo nomeado DENTRO do .sha256; B1).
[[ -f "$PACOTE.sha256" && ! -L "$PACOTE.sha256" && -s "$PACOTE.sha256" ]] || { echo "Falta $PACOTE.sha256. Nada foi instalado." >&2; exit 1; }
ESPERADO=$(head -1 "$PACOTE.sha256" | cut -d' ' -f1 | tr 'A-F' 'a-f')
ATUAL=$(sha256sum "$PACOTE" | cut -d' ' -f1)
[[ "$ESPERADO" =~ ^[0-9a-f]{64}$ && "$ESPERADO" == "$ATUAL" ]] || { echo "O sha256 do pacote não confere. Nada foi instalado." >&2; exit 1; }
echo "sha256 do pacote conferido."
bash "$APP_DIR/conferir-pacote.sh" "$PACOTE" || exit 1

NOVO="$APP_DIR/app.novo"
rm -rf "$NOVO"
# Do root enquanto abre: o app (usuário pulso) não pode pôr nada aqui antes do chown (o código daqui roda na migração).
install -d -m 0700 -o root -g root "$NOVO"

echo "== 1/5 Abrindo o pacote =="
# Sem o dono e o modo de dentro do pacote: tudo nasce do root, e o chown/chmod abaixo decide.
tar --no-same-owner --no-same-permissions -xzf "$PACOTE" -C "$NOVO"
# De novo depois de abrir (defesa em profundidade): nada além de arquivos e pastas.
if [[ -n "$(find "$NOVO" ! -type f ! -type d -print -quit)" ]]; then
  rm -rf "$NOVO"; echo "PACOTE RECUSADO: apareceu algo que não é arquivo nem pasta. Não instalo." >&2; exit 1
fi
[[ -f "$NOVO/src/server/index.js" ]] || { rm -rf "$NOVO"; echo "Pacote sem src/server/index.js. Não instalo." >&2; exit 1; }
[[ -d "$NOVO/prisma/migrations" ]] || { rm -rf "$NOVO"; echo "Pacote sem migrações. Não instalo." >&2; exit 1; }
[[ -f "$NOVO/VERSAO" && ! -L "$NOVO/VERSAO" ]] || { rm -rf "$NOVO"; echo "Pacote sem o arquivo VERSAO. Não instalo." >&2; exit 1; }
chown -R root:"$USUARIO" "$NOVO"
chmod -R g-w,o-rwx "$NOVO"
chmod 0750 "$NOVO"
cat "$NOVO/VERSAO"
# A versão aparece nas telas e no /api/ambiente (PULSO_VERSION). É a do pacote, só com os caracteres que a configuração aceita.
VERSAO=$(sed -n 's/^versao=//p' "$NOVO/VERSAO" | head -1 | tr '/' '-' | tr -c 'A-Za-z0-9._\n-' '-' | cut -c1-80)
if [[ -n "$VERSAO" ]]; then
  if grep -q '^PULSO_VERSION=' "$APP_DIR/.env"; then sed -i "s#^PULSO_VERSION=.*#PULSO_VERSION=$VERSAO#" "$APP_DIR/.env"
  else echo "PULSO_VERSION=$VERSAO" >> "$APP_DIR/.env"; fi
fi

echo "== 2/5 Migrações (prisma migrate deploy, e nada mais) =="
# Antes de trocar a aplicação: a migração só acrescenta, e a versão antiga continua funcionando com a tabela nova.
# Nunca "migrate dev" nem "db push": eles alteram o banco por conta própria a partir do schema (perda de dado).
# A conta é a das migrações (DDL), lida de um arquivo só de root e passada pelo ambiente. O --env-file NÃO sobrescreve uma
# variável que já está no ambiente, então PULSO_DB_USER e PULSO_DB_PASSWORD do .env do app não valem aqui.
# M1 (revisão de 14/12): o processo da migração roda com o usuário pulso-migracao, e não com o pulso. Com o mesmo usuário, a
# aplicação no ar conseguiria ler o ambiente da migração em /proc (e com ele a senha da conta DDL). O pulso-migracao lê o
# código (grupo pulso) e uma cópia do .env numa pasta só dele, apagada no fim.
TRABALHO=$(mktemp -d /run/pulso-migracao.XXXXXX)
limpar_trabalho() { rm -rf "$TRABALHO"; }
trap limpar_trabalho EXIT
install -m 0400 -o "$MIGRADOR" -g root "$APP_DIR/.env" "$TRABALHO/app.env"
chown "$MIGRADOR" "$TRABALHO"
chmod 0700 "$TRABALHO"
# O scripts/db-migrate.js monta a URL do banco sem mostrá-la.
# Dentro de um "if", o set -e não vale: cada passo é encadeado com && para o primeiro erro parar a migração.
if ! (
  set -a
  # shellcheck disable=SC1090
  . "$MIGRACAO_ENV" && set +a \
    && cd "$NOVO" \
    && HOME="$TRABALHO" runuser -u "$MIGRADOR" -- node --env-file="$TRABALHO/app.env" scripts/db-migrate.js
); then
  rm -rf "$NOVO"
  echo "A MIGRAÇÃO FALHOU. A aplicação não foi trocada: a versão de antes continua no ar." >&2
  exit 3
fi
limpar_trabalho

echo "== 3/5 Trocando a aplicação =="
systemctl stop pulso 2>/dev/null || true
rm -rf "$APP_DIR/app.anterior"
[[ -d "$APP_DIR/app" ]] && mv "$APP_DIR/app" "$APP_DIR/app.anterior"
mv "$NOVO" "$APP_DIR/app"
install -m 0644 -o root -g root "$APP_DIR/app/VERSAO" "$APP_DIR/VERSAO"

echo "== 4/5 Subindo =="
systemctl enable pulso >/dev/null 2>&1 || true
systemctl start pulso || true  # se não subir, o passo 5 diz (saída 4)

echo "== 5/5 Conferindo =="
for _ in $(seq 1 30); do
  if curl -fs -o /dev/null "http://127.0.0.1:$PORTA/health/live"; then
    echo "No ar: /health/live respondeu. /api/ambiente: $(curl -fsS "http://127.0.0.1:$PORTA/api/ambiente")"
    # B2: o head fecha o pipe cedo; com pipefail, o SIGPIPE do systemctl abortaria um script que já subiu.
    systemctl --no-pager --lines=0 status pulso | head -4 || true
    # Só os 3 pacotes mais novos ficam (o que acabou de subir é um deles).
    ls -1t "$APP_DIR"/releases/pulso-*.tar.gz 2>/dev/null | tail -n +$((GUARDAR + 1)) | while read -r velho; do
      rm -f "$velho" "$velho.sha256"
    done || true
    "$APP_DIR/medir-recursos.sh" || true
    exit 0
  fi
  sleep 2
done

echo "NÃO SUBIU em 60 s. Últimas linhas do log:" >&2
journalctl -u pulso -n 40 --no-pager >&2 || true
echo >&2
echo "A versão anterior está em $APP_DIR/app.anterior. Para voltar: sudo $APP_DIR/instalar.sh <o pacote anterior em $APP_DIR/releases/>" >&2
exit 4
