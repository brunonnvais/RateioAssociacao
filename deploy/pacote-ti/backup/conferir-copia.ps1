# Pulso — conferência da cópia de segurança, de FORA do Docker (E9, item 5; revisão técnica de 07/11/2026, 2.7).
#
# Avisa quando a pasta das cópias não tem nenhuma cópia com menos de 26 h. Olha a data das PRÓPRIAS cópias
# (pulso_homolog-*.sql.gz.enc), e não só o pulso-copia-status.txt: se a estação ou o Docker estiverem desligados, o serviço
# de cópia não roda e não atualiza nada; esta conferência percebe mesmo assim. O ideal é rodá-la numa OUTRA máquina que veja
# a pasta (o servidor de arquivos, por exemplo), pelo Agendador de Tarefas ou pela ferramenta de monitoramento do TI.
#
# Uso:
#   powershell -NoProfile -ExecutionPolicy Bypass -File conferir-copia.ps1                 (lê a pasta do .env do pacote)
#   powershell -NoProfile -ExecutionPolicy Bypass -File conferir-copia.ps1 -Pasta \\servidor\copias-pulso
# Resultado (código de saída, para o Agendador de Tarefas ou o monitoramento):
#   0  OK        há cópia com menos de 26 h e a última tentativa não falhou
#   1  ALERTA    nenhuma cópia com menos de 26 h, pasta sem cópias, ou a última tentativa registrada falhou
#   2  ERRO      a pasta não foi encontrada ou não pôde ser lida (também é um alerta: confira a rede e a pasta)
# Nada de dado do banco aparece: só nomes de arquivo e horários.
param(
  [string]$Pasta = '',
  [int]$LimiteHoras = 0,
  [string]$ArquivoEnv = (Join-Path (Split-Path -Parent $PSScriptRoot) '.env')
)

$ErrorActionPreference = 'Stop'
try { [Console]::OutputEncoding = [System.Text.Encoding]::UTF8 } catch { } # acentos certos para quem lê a saída (monitoramento)

function Ler-Env([string]$caminho, [string]$chave) {
  if (-not (Test-Path -LiteralPath $caminho)) { return '' }
  foreach ($linha in Get-Content -LiteralPath $caminho -Encoding UTF8) {
    if ($linha -match ('^\s*' + [regex]::Escape($chave) + '\s*=\s*(.*?)\s*$')) {
      return $Matches[1].Trim('"').Trim("'")
    }
  }
  return ''
}

function Sair([int]$codigo, [string]$mensagem) {
  Write-Output ('{0} {1}' -f (Get-Date -Format 'dd/MM/yyyy HH:mm'), $mensagem)
  exit $codigo
}

if (-not $Pasta) { $Pasta = Ler-Env $ArquivoEnv 'PULSO_BACKUP_PASTA' }
if ($LimiteHoras -le 0) {
  $doEnv = Ler-Env $ArquivoEnv 'PULSO_BACKUP_ALERTA_HORAS'
  if ($doEnv -match '^[1-9][0-9]{0,2}$') { $LimiteHoras = [int]$doEnv } else { $LimiteHoras = 26 }
}
if (-not $Pasta) {
  Sair 2 'ERRO: pasta das cópias não informada (use -Pasta ou preencha PULSO_BACKUP_PASTA no .env do pacote).'
}

try {
  if (-not (Test-Path -LiteralPath $Pasta -PathType Container)) {
    Sair 2 ('ERRO: a pasta das cópias não foi encontrada: {0}' -f $Pasta)
  }
  $copias = @(Get-ChildItem -LiteralPath $Pasta -Filter 'pulso_homolog-*.sql.gz.enc' -File)
} catch {
  Sair 2 ('ERRO: não foi possível ler a pasta das cópias {0}: {1}' -f $Pasta, $_.Exception.Message)
}

if ($copias.Count -eq 0) {
  Sair 1 ('ALERTA: nenhuma cópia de segurança na pasta {0}.' -f $Pasta)
}

$maisNova = $copias | Sort-Object LastWriteTime -Descending | Select-Object -First 1
$idade = (Get-Date) - $maisNova.LastWriteTime
$horas = [math]::Floor($idade.TotalHours)
if ($idade.TotalSeconds -gt ($LimiteHoras * 3600)) {
  Sair 1 ('ALERTA: nenhuma cópia de segurança nas últimas {0} h (a mais nova, {1}, tem {2} h). Confira se a estação e o Docker estão ligados e veja: docker compose logs copia-seguranca' -f $LimiteHoras, $maisNova.Name, $horas)
}

# A última tentativa registrada pelo serviço (pulso-copia-status.txt): uma falha recente já é alerta, antes das 26 h.
$status = Join-Path $Pasta 'pulso-copia-status.txt'
if ((Ler-Env $status 'ultima_tentativa_resultado') -eq 'FALHA') {
  Sair 1 ('ALERTA: a última tentativa de cópia falhou ({0}); a mais nova, {1}, tem {2} h. Veja: docker compose logs copia-seguranca' -f (Ler-Env $status 'ultima_tentativa_em'), $maisNova.Name, $horas)
}

Sair 0 ('OK: cópia de segurança em dia (a mais nova, {0}, tem {1} h; limite {2} h).' -f $maisNova.Name, $horas, $LimiteHoras)
