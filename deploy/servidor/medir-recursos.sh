#!/usr/bin/env bash
# Pulso: memória, swap e disco do CT105, e quanto cada serviço usa. Avisa quando passar de 80%; acima disso, pedimos ao
# Henrique mais memória ou disco. Só leitura.
set -uo pipefail
LIMITE=80
read -r _ mem_total _ _ _ _ mem_disp < <(free -m | awk '/^Mem:/')
read -r _ swap_total swap_usada _ < <(free -m | awk '/^Swap:/')
mem_pct=$(( (mem_total - mem_disp) * 100 / mem_total ))
disco_pct=$(df --output=pcent / | tail -1 | tr -dc '0-9')
disco=$(df -h --output=used,size / | tail -1 | awk '{print $1" de "$2}')
servico() { systemctl show "$1" -p MemoryCurrent --value 2>/dev/null | awk '{ if ($1 ~ /^[0-9]+$/) printf "%d MB", $1/1048576; else print "—" }'; }
echo "$(date '+%d/%m/%Y %H:%M') memória ${mem_pct}% ($((mem_total - mem_disp)) de ${mem_total} MB em uso) · swap ${swap_usada} de ${swap_total} MB · disco ${disco_pct}% (${disco})"
echo "  pulso $(servico pulso) · mysql $(servico mysql)"
[[ $mem_pct -le $LIMITE ]] || echo "  ATENÇÃO: memória acima de ${LIMITE}%."
[[ $disco_pct -le $LIMITE ]] || echo "  ATENÇÃO: disco acima de ${LIMITE}%."
[[ $mem_pct -le $LIMITE && $disco_pct -le $LIMITE ]]
