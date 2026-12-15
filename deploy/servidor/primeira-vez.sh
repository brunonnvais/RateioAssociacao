#!/usr/bin/env bash
# =============================================================================
# Pulso: os passos de root do CT105. Roda com a senha do deploy (sudo com senha), digitada pelo Bruno no PowerShell dele:
#
#   ssh -t pulso-hmg "sudo sh -c 'install -m 0700 -D /tmp/pulso-servidor/primeira-vez.sh /root/pulso-primeira-vez.sh && echo SHA256 \(/root/pulso-primeira-vez.sh\) = <sha256 deste script> | sha256sum -c --quiet && bash /root/pulso-primeira-vez.sh <resumo dos scripts>'"
#
# A linha pronta, com os dois valores, sai do "node deploy/servidor/resumo-scripts.mjs", na estação. Ela copia ESTE script
# para o /root e confere o sha256 da cópia ANTES de rodá-la; a cópia confere o resto da pasta pelo resumo.
#
# Antes, o Claude, da estação, com a chave do deploy e sem senha:
#   scp -r deploy/servidor pulso-hmg:/tmp/pulso-servidor
#   os 4 segredos para ~deploy/entrada/ (pasta 700): pulso.env, migracao.env, backup_key, backup.cnf (só na 1ª vez)
#   node deploy/servidor/resumo-scripts.mjs   → a linha acima, com os dois resumos calculados NA ESTAÇÃO
#
# Revisão independente de 14/12/2026 (M3): /tmp/pulso-servidor e ~deploy/entrada são do deploy, e quem tem a chave dele (sem
# senha) poderia trocar um script ou pôr um link no lugar de um segredo antes desta rodada com sudo. Por isso:
#   - os scripts são COPIADOS para uma pasta do root (só arquivos comuns), o resumo deles é conferido com o da estação, e a
#     rodada continua DE LÁ (o deploy não mexe mais neles);
#   - a pasta de chegada dos segredos passa a ser do root (700) durante a rodada, e cada segredo tem de ser arquivo comum
#     (nunca link) antes do install e do shred; no fim, a pasta volta para o deploy.
#
# Faz, em ordem:
#   0. a chave da Oracle (chave-mysql.sh). Se estiver vencida ou diferente da fixada, PARA aqui, antes de tudo
#   A. preparar-servidor.sh: fuso, MySQL 8.4, Node 24, usuário pulso, pastas, systemd e o cron das 02:00
#   -  portão: de B em diante, só com o MySQL 8.4 instalado e respondendo
#   B. os segredos nos lugares certos (dono e modo); as cópias de chegada são apagadas com shred
#   C. criar-banco.sh: pulso_homolog VAZIO e as três contas
#   D. sudoers-deploy, validado com visudo -c antes. Depois disso, o enviar.ps1 instala sem senha
# PODE RODAR DE NOVO: cada passo vê o que já está feito e segue; nada é sobrescrito nem recriado. Em estado ambíguo (ex.:
# um .env no lugar E outro chegando), PARA sem mexer em nada.
# Nenhum valor de senha ou chave aparece na tela.
# =============================================================================
set -euo pipefail
[[ $EUID -eq 0 ]] || { echo "Rode com sudo." >&2; exit 1; }

# ---- M3: rodar só da cópia do root, com o resumo conferido ----
if [[ "${PULSO_COPIA_CONFERIDA:-}" != 1 ]]; then
  RESUMO="${1:-}"
  [[ "$RESUMO" =~ ^[0-9a-f]{64}$ ]] \
    || { echo "Uso: sudo bash primeira-vez.sh <resumo dos scripts> (node deploy/servidor/resumo-scripts.mjs, na estação)." >&2; exit 1; }
  ORIGEM=/tmp/pulso-servidor
  [[ -d "$ORIGEM" && ! -L "$ORIGEM" ]] || { echo "PARADO: $ORIGEM não é uma pasta comum. Nada foi feito." >&2; exit 1; }
  COPIA=$(mktemp -d /root/pulso-servidor.XXXXXX)
  find "$ORIGEM" -maxdepth 1 -type f -printf '%f\n' | while read -r nome; do cp -P -- "$ORIGEM/$nome" "$COPIA/$nome"; done
  if [[ -n "$(find "$COPIA" -mindepth 1 ! -type f -print -quit)" ]]; then
    rm -rf "$COPIA"; echo "PARADO: há algo que não é arquivo comum entre os scripts. Nada foi feito." >&2; exit 1
  fi
  CONFERIDO=$(cd "$COPIA" && find . -maxdepth 1 -type f -printf '%f\n' | LC_ALL=C sort \
    | while read -r nome; do printf '%s  %s\n' "$(sha256sum < "$nome" | cut -c1-64)" "$nome"; done | sha256sum | cut -c1-64)
  if [[ "$CONFERIDO" != "$RESUMO" ]]; then
    rm -rf "$COPIA"; echo "PARADO: o resumo dos scripts não confere com o da estação. Nada foi feito." >&2; exit 1
  fi
  echo "Scripts conferidos (${RESUMO:0:16}…): a rodada continua da cópia do root."
  PULSO_COPIA_CONFERIDA=1 bash "$COPIA/primeira-vez.sh" || { codigo=$?; rm -rf "$COPIA"; exit "$codigo"; }
  rm -rf "$COPIA"
  exit 0
fi

ENTRADA=/home/deploy/entrada
APP_DIR=/opt/pulso
AQUI=$(cd "$(dirname "$0")" && pwd)
CHEGANDO=("$ENTRADA/pulso.env" "$ENTRADA/migracao.env" "$ENTRADA/backup_key" "$ENTRADA/backup.cnf")
NO_LUGAR=("$APP_DIR/.env" "$APP_DIR/segredos/migracao.env" "$APP_DIR/segredos/backup_key" "$APP_DIR/segredos/backup.cnf")

# ---- Conferência antes de mexer em qualquer coisa ----
for f in preparar-servidor.sh chave-mysql.sh sudoers-deploy mysql-pulso.cnf criar-banco.sh instalar.sh conferir-pacote.sh \
  backup.sh rotacao-copias.sh restaurar.sh conferir-banco.sh medir-recursos.sh listar-backups.sh; do
  [[ -s "$AQUI/$f" ]] || { echo "PARADO: falta $AQUI/$f. Nada foi feito." >&2; exit 1; }
done
# M3: a pasta de chegada fica do root durante a rodada (o deploy não troca nada nela) e volta para o deploy no fim.
if [[ -e "$ENTRADA" ]]; then
  [[ -d "$ENTRADA" && ! -L "$ENTRADA" ]] || { echo "PARADO: $ENTRADA não é uma pasta comum. Nada foi feito." >&2; exit 1; }
  chown root:root "$ENTRADA"
  chmod 0700 "$ENTRADA"
  devolver_entrada() { chown deploy:deploy "$ENTRADA" 2>/dev/null || true; }
  trap devolver_entrada EXIT
  for f in "${CHEGANDO[@]}"; do
    # Arquivo comum, sem link simbólico e sem link físico (o shred apagaria o conteúdo do outro nome também).
    [[ ! -e "$f" && ! -L "$f" ]] || [[ -f "$f" && ! -L "$f" && "$(stat -c %h "$f")" == 1 ]] \
      || { echo "PARADO: $f não é um arquivo comum (link?). Nada foi feito." >&2; exit 1; }
  done
fi
chegando=0; no_lugar=0
for f in "${CHEGANDO[@]}"; do [[ -s "$f" ]] && chegando=$((chegando + 1)); done
for f in "${NO_LUGAR[@]}"; do [[ -s "$f" ]] && no_lugar=$((no_lugar + 1)); done
if ! { (( chegando == 4 && no_lugar == 0 )) || (( chegando == 0 && no_lugar == 4 )); }; then
  echo "PARADO: segredos em estado misto (chegando: $chegando de 4 em $ENTRADA; no lugar: $no_lugar de 4 em $APP_DIR)." >&2
  echo "Nada foi feito. Chame o Claude: não dá para saber qual vale sem olhar." >&2
  exit 1
fi

echo "######## 0. Chave da Oracle ########"
bash "$AQUI/chave-mysql.sh"

echo "######## A. Preparação ########"
bash "$AQUI/preparar-servidor.sh"

# ---- Portão: daqui em diante, só com o MySQL 8.4 no ar ----
mysqladmin ping --silent 2>/dev/null || { echo "PARADO: o MySQL não responde. B, C e D não rodaram." >&2; exit 1; }
versao=$(mysql -N -e 'SELECT VERSION()')
[[ "$versao" == 8.4.* ]] || { echo "PARADO: MySQL $versao (esperado 8.4.x). B, C e D não rodaram." >&2; exit 1; }
echo "MySQL $versao respondendo."

echo "######## B. Segredos ########"
if (( chegando == 4 )); then
  install -m 0600 -o pulso -g pulso "$ENTRADA/pulso.env" "$APP_DIR/.env"
  install -m 0600 -o root -g root "$ENTRADA/migracao.env" "$APP_DIR/segredos/migracao.env"
  install -m 0600 -o root -g root "$ENTRADA/backup_key" "$APP_DIR/segredos/backup_key"
  install -m 0600 -o root -g root "$ENTRADA/backup.cnf" "$APP_DIR/segredos/backup.cnf"
  shred -u "${CHEGANDO[@]}"
else
  echo "Os segredos já estavam no lugar (rodada anterior); nada mudou."
fi
ls -l "$APP_DIR/.env" "$APP_DIR/segredos/"

echo "######## C. Banco vazio ########"
conta() { mysql -N -e "SELECT COUNT(*) FROM mysql.user WHERE user='$1' AND host='$2'"; }
if mysql -N -e "SHOW DATABASES LIKE 'pulso_homolog'" | grep -qx pulso_homolog; then
  [[ "$(conta pulso_app 127.0.0.1)" == 1 && "$(conta pulso_migracao 127.0.0.1)" == 1 && "$(conta pulso_backup localhost)" == 1 ]] \
    || { echo "PARADO: o pulso_homolog existe, mas falta alguma das três contas. D não rodou." >&2; exit 1; }
  echo "O pulso_homolog e as três contas já existiam (rodada anterior); nada mudou."
else
  "$APP_DIR/criar-banco.sh"
fi

echo "######## D. sudo do deploy (lista curta, sem senha) ########"
# O deploy lê o log do serviço sem sudo (journalctl -u pulso): grupo systemd-journal, só leitura dos logs.
usermod -aG systemd-journal deploy
visudo -c -f "$AQUI/sudoers-deploy"
install -m 0440 -o root -g root "$AQUI/sudoers-deploy" /etc/sudoers.d/90-deploy-pulso
visudo -c

echo
echo "PRIMEIRA VEZ CONCLUÍDA. Próximo passo (sem senha, pelo Claude): enviar.ps1 com o pacote."
