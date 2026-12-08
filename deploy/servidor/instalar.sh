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
# =============================================================================
set -euo pipefail

PACOTE="${1:?informe o .tar.gz do pacote}"
APP_DIR=/opt/pulso
USUARIO=pulso
PORTA=5190
GUARDAR=3
MIGRACAO_ENV="$APP_DIR/segredos/migracao.env"

[[ $EUID -eq 0 ]] || { echo "Rode com sudo." >&2; exit 1; }
[[ -s "$PACOTE" ]] || { echo "Pacote vazio ou inexistente: $PACOTE" >&2; exit 1; }
[[ "$(realpath "$PACOTE")" == "$APP_DIR/releases/"* ]] || { echo "O pacote tem de estar em $APP_DIR/releases/." >&2; exit 1; }
[[ -s "$APP_DIR/.env" ]] || { echo "Falta $APP_DIR/.env (segredos)." >&2; exit 1; }
[[ -s "$MIGRACAO_ENV" ]] || { echo "Falta $MIGRACAO_ENV (conta das migrações)." >&2; exit 1; }

# O sha256 que veio da estação do Bruno é obrigatório: um pacote alterado no caminho não é instalado.
[[ -s "$PACOTE.sha256" ]] || { echo "Falta $PACOTE.sha256. Nada foi instalado." >&2; exit 1; }
( cd "$(dirname "$PACOTE")" && sha256sum -c --status "$(basename "$PACOTE").sha256" ) \
  || { echo "O sha256 do pacote não confere. Nada foi instalado." >&2; exit 1; }
echo "sha256 do pacote conferido."

NOVO="$APP_DIR/app.novo"
rm -rf "$NOVO"
install -d -m 0750 -o "$USUARIO" -g "$USUARIO" "$NOVO"

echo "== 1/5 Abrindo o pacote =="
tar -xzf "$PACOTE" -C "$NOVO"
[[ -f "$NOVO/src/server/index.js" ]] || { rm -rf "$NOVO"; echo "Pacote sem src/server/index.js. Não instalo." >&2; exit 1; }
[[ -d "$NOVO/prisma/migrations" ]] || { rm -rf "$NOVO"; echo "Pacote sem migrações. Não instalo." >&2; exit 1; }
chown -R root:"$USUARIO" "$NOVO"
chmod -R g-w,o-rwx "$NOVO"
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
# O scripts/db-migrate.js monta a URL do banco sem mostrá-la.
(
  set -a
  # shellcheck disable=SC1090
  . "$MIGRACAO_ENV"
  set +a
  cd "$NOVO"
  runuser -u "$USUARIO" -- node --env-file="$APP_DIR/.env" scripts/db-migrate.js
)

echo "== 3/5 Trocando a aplicação =="
systemctl stop pulso 2>/dev/null || true
rm -rf "$APP_DIR/app.anterior"
[[ -d "$APP_DIR/app" ]] && mv "$APP_DIR/app" "$APP_DIR/app.anterior"
mv "$NOVO" "$APP_DIR/app"
cp "$APP_DIR/app/VERSAO" "$APP_DIR/VERSAO"

echo "== 4/5 Subindo =="
systemctl enable pulso >/dev/null 2>&1 || true
systemctl start pulso

echo "== 5/5 Conferindo =="
for _ in $(seq 1 30); do
  if curl -fsS -o /dev/null "http://127.0.0.1:$PORTA/health/live"; then
    echo "No ar: /health/live respondeu. /api/ambiente: $(curl -fsS "http://127.0.0.1:$PORTA/api/ambiente")"
    systemctl --no-pager --lines=0 status pulso | head -4
    # Só os 3 pacotes mais novos ficam (o que acabou de subir é um deles).
    ls -1t "$APP_DIR"/releases/pulso-*.tar.gz 2>/dev/null | tail -n +$((GUARDAR + 1)) | while read -r velho; do
      rm -f "$velho" "$velho.sha256"
    done
    "$APP_DIR/medir-recursos.sh" || true
    exit 0
  fi
  sleep 2
done

echo "NÃO SUBIU em 60 s. Últimas linhas do log:" >&2
journalctl -u pulso -n 40 --no-pager >&2
echo >&2
echo "Para voltar à versão anterior (código): sudo $APP_DIR/instalar.sh <o pacote anterior em $APP_DIR/releases/>" >&2
exit 1
