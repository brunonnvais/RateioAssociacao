<#
.SINOPSE
  Pulso: gera AQUI os segredos do CT105, em C:\Users\bsnovais\.segredos\pulso-servidor\ (fora do Git). Nunca mostra um
  valor na tela.

.DESCRICAO
  - Senhas NOVAS (servidor novo nao herda credencial da 8543):
      conta do app (pulso_app), conta das migracoes (pulso_migracao), conta da copia (pulso_backup) e a assinatura da
      sessao (PULSO_JWT_SECRET). Consequencia: todos entram de novo depois da mudanca.
  - COPIADA da 8543, sem mostrar: backup_key, a cifra das copias. A copia da 8543 so restaura no CT105 com a mesma chave.
    E lida do volume "pulso-homologacao_segredos" por um container descartavel (so leitura), direto para arquivo.
  - Configuracao da 8543 mantida: PULSO_HOMOLOG_AUTOAPROVACAO=1 (DA-83, so homologacao) e o logo padrao.
  - PULSO_TRUST_PROXY comeca em "loopback" e o limite de login por IP em 0: sem o IP do proxy do firewall, todo mundo
    chegaria com o mesmo IP. Os dois sao ajustados depois do primeiro acesso pelo endereco publico, com o IP medido com ss.
  Recusa sobrescrever uma pasta existente: trocar uma senha aqui sem trocar no banco derruba o sistema.

    .\deploy\servidor\gerar-env-servidor.ps1 -Endereco https://pulso.gruposerbom.com.br
#>
[CmdletBinding()]
param(
  [Parameter(Mandatory)][ValidatePattern('^https://[a-z0-9.-]+$')][string]$Endereco,
  [string]$Pasta = 'C:\Users\bsnovais\.segredos\pulso-servidor',
  [string]$Volume = 'pulso-homologacao_segredos'
)
$ErrorActionPreference = 'Stop'
if (Test-Path $Pasta) { throw "$Pasta ja existe. Nada foi feito (trocar senha aqui sem trocar no banco derruba o sistema)." }

function Novo-Segredo([int]$bytes) {
  $buffer = New-Object byte[] $bytes
  [System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($buffer)
  return [Convert]::ToBase64String($buffer).TrimEnd('=').Replace('+', '-').Replace('/', '_')
}
function Do-Volume([string]$nome) {
  # Container descartavel, volume so leitura, sem rede. O valor vai do container direto para a variavel, nunca para a tela.
  $valor = docker run --rm --network none -v "${Volume}:/s:ro" mysql:8.4.11 cat "/s/$nome"
  if ($LASTEXITCODE -ne 0 -or -not $valor) { throw "Nao consegui ler $nome do volume $Volume." }
  return ($valor | Out-String).Trim()
}

$backupKey = Do-Volume 'backup_key' # antes de criar a pasta: se falhar, nada fica pela metade
New-Item -ItemType Directory -Path $Pasta | Out-Null

$linhas = @(
  '# Pulso - homologacao no CT105 da Lustoza. Gerado pelo gerar-env-servidor.ps1. NUNCA no Git, nunca no chat.',
  'PULSO_ENV=homologacao',
  'PULSO_HTTP_PORT=5190',
  'PULSO_BIND_HOST=0.0.0.0',
  "PULSO_PUBLIC_ORIGIN=$Endereco",
  '# IP do proxy do firewall da Lustoza, como o CT105 o ve (medido com ss no primeiro acesso). Ate la: loopback e limite 0.',
  'PULSO_TRUST_PROXY=loopback',
  'PULSO_LOGIN_LIMITE_POR_IP=0',
  'PULSO_HOMOLOG_AUTOAPROVACAO=1',
  'PULSO_LOG_LEVEL=info',
  'CHECKPOINT_DISABLE=1',
  'PULSO_DB_HOST=127.0.0.1',
  'PULSO_DB_PORT=3306',
  'PULSO_DB_NAME=pulso_homolog',
  'PULSO_DB_USER=pulso_app',
  "PULSO_DB_PASSWORD=$(Novo-Segredo 32)",
  "PULSO_JWT_SECRET=$(Novo-Segredo 48)"
)
$utf8 = New-Object System.Text.UTF8Encoding $false
[System.IO.File]::WriteAllText((Join-Path $Pasta 'pulso.env'), (($linhas -join "`n") + "`n"), $utf8)
[System.IO.File]::WriteAllText((Join-Path $Pasta 'migracao.env'), "PULSO_DB_USER=pulso_migracao`nPULSO_DB_PASSWORD=$(Novo-Segredo 32)`n", $utf8)
[System.IO.File]::WriteAllText((Join-Path $Pasta 'backup_key'), $backupKey, $utf8)
[System.IO.File]::WriteAllText((Join-Path $Pasta 'backup.cnf'), "[client]`nuser=pulso_backup`npassword=$(Novo-Segredo 32)`n", $utf8)

# Acesso so do usuario atual (como o 600 do Linux).
icacls $Pasta /inheritance:r /grant:r "${env:USERNAME}:(OI)(CI)F" | Out-Null
Write-Host "Segredos gerados em $Pasta (nenhum valor mostrado): pulso.env, migracao.env, backup_key, backup.cnf." -ForegroundColor Green
