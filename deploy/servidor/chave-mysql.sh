#!/usr/bin/env bash
# =============================================================================
# Pulso — chave de assinatura do repositório da Oracle (MySQL) no CT105. Roda como root, ANTES de qualquer apt-get que
# leia o repo.mysql.com. Chamado pelo primeira-vez.sh (passo 0) e pelo preparar-servidor.sh; pode rodar quantas vezes for.
#
# Histórico (02/12/2026): a chave B7B3B788A8D3785C (MySQL Release Engineering) venceu em 22/10/2025 no arquivo
# RPM-GPG-KEY-mysql-2023; a Oracle renovou a MESMA chave até 23/10/2027 e a publicou em RPM-GPG-KEY-mysql-2025 (confere com
# o keyserver.ubuntu.com). Usar o arquivo antigo dá "EXPKEYSIG ... is not signed" no apt-get update.
#
# Regras: NUNCA desligar a verificação (trusted=yes, allow-insecure, --allow-unauthenticated). A chave baixada só é aceita
# se a impressão digital completa for a fixada abaixo E a chave e a subchave estiverem dentro da validade (com folga).
# Vencida ou diferente: para aqui, com mensagem, sem mexer em nada.
# =============================================================================
set -euo pipefail
[[ $EUID -eq 0 ]] || { echo "Rode com sudo." >&2; exit 1; }

URL=https://repo.mysql.com/RPM-GPG-KEY-mysql-2025
FPR=BCA43417C3B485DD128EC6D4B7B3B788A8D3785C
DESTINO=/etc/apt/keyrings/mysql.gpg
FOLGA_DIAS=30

if ! command -v curl >/dev/null 2>&1 || ! command -v gpg >/dev/null 2>&1; then
  # Servidor novo (ainda sem a lista da Oracle): o apt-get update só lê o Ubuntu.
  export DEBIAN_FRONTEND=noninteractive
  apt-get update -qq
  apt-get install -y --no-install-recommends ca-certificates curl gnupg
fi

W=$(mktemp -d); trap 'rm -rf "$W"' EXIT
export GNUPGHOME="$W/gnupg"; install -d -m 0700 "$GNUPGHOME"
curl -fsSL -m 30 -o "$W/chave.asc" "$URL" || { echo "PARADO: não consegui baixar $URL." >&2; exit 1; }

fpr=$(gpg --show-keys --with-colons "$W/chave.asc" 2>/dev/null | awk -F: '$1=="fpr"{print $10; exit}')
if [[ "$fpr" != "$FPR" ]]; then
  echo "PARADO: a chave em $URL não é a esperada (impressão digital $fpr, esperada $FPR). Nada foi alterado." >&2
  exit 1
fi

agora=$(date +%s); limite=$((agora + FOLGA_DIAS * 86400))
# Toda chave e subchave de assinatura: expiração vazia = nunca vence.
while IFS=: read -r tipo _ _ _ id _ expira _ _ _ _ uso _; do
  [[ "$tipo" == pub || "$tipo" == sub ]] || continue
  [[ "$uso" == *s* || "$tipo" == pub ]] || continue
  if [[ -n "$expira" ]]; then
    data=$(date -d "@$expira" +%d/%m/%Y)
    if (( expira <= agora )); then
      echo "PARADO: a chave da Oracle ($id) VENCEU em $data. A Oracle ainda não publicou a renovação em $URL." >&2
      echo "Nada foi instalado nem alterado. Não desligue a verificação: avise o Bruno (plano B em docs/homologacao/servidor-lustoza.md)." >&2
      exit 1
    fi
    (( expira > limite )) || echo "ATENÇÃO: a chave da Oracle ($id) vence em $data (menos de $FOLGA_DIAS dias)."
    echo "Chave da Oracle $id válida até $data."
  fi
done < <(gpg --show-keys --with-colons "$W/chave.asc" 2>/dev/null)

gpg --dearmor -o "$W/mysql.gpg" "$W/chave.asc"
install -d -m 0755 /etc/apt/keyrings
install -m 0644 -o root -g root "$W/mysql.gpg" "$DESTINO"
echo "Chave instalada em $DESTINO (impressão digital $FPR)."
