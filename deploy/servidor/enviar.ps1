<#
.SINOPSE
  Pulso: monta o pacote AQUI (num container Linux) e instala no CT105 da Lustoza.

.DESCRICAO
  O CT105 tem 1 GB de memoria e 1 CPU: nada e compilado la. O pacote sai de um commit gravado (git archive), e o que
  viaja e o .tar.gz pronto, com o sha256 ao lado. O instalar.sh confere o sha256 antes de abrir o pacote.

    .\deploy\servidor\enviar.ps1 -Versao checkpoint/e9.5-approved
    .\deploy\servidor\enviar.ps1 -Pacote dist\servidor\pulso-...tar.gz   # reenviar um pacote ja montado

  Antes de rodar: ninguem usando a tela nos 10 minutos anteriores, e uma copia de seguranca com rotulo
  (ssh pulso-hmg 'sudo /opt/pulso/backup.sh antes-<versao>'), baixada com o baixar-backups.ps1.
  VOLTAR: ssh pulso-hmg 'sudo /opt/pulso/instalar.sh /opt/pulso/releases/<pacote anterior>'
#>
[CmdletBinding()]
param(
  [string]$Servidor = 'pulso-hmg',
  [string]$Versao = 'HEAD',
  [string]$Pacote = ''
)

$ErrorActionPreference = 'Continue' # quem decide e o $LASTEXITCODE (o docker escreve o progresso no stderr)
$raiz = Resolve-Path (Join-Path $PSScriptRoot '..\..') -ErrorAction Stop
Set-Location $raiz

if (-not $Pacote) {
  Write-Host "== 1/3 Montando o pacote ($Versao) ==" -ForegroundColor Cyan
  node deploy/servidor/montar-pacote.mjs --versao $Versao
  if ($LASTEXITCODE -ne 0) { throw 'A montagem falhou. Nada foi enviado.' }
  $Pacote = (Get-ChildItem dist\servidor\pulso-*.tar.gz | Sort-Object LastWriteTime -Descending | Select-Object -First 1).FullName
}

if (-not (Test-Path $Pacote)) { throw "Pacote nao encontrado: $Pacote" }
if (-not (Test-Path "$Pacote.sha256")) { throw "Falta o $Pacote.sha256 (o instalar.sh confere o pacote por ele)." }
$nome = Split-Path $Pacote -Leaf
$mb = [math]::Round((Get-Item $Pacote).Length / 1MB, 1)

Write-Host "== 2/3 Enviando $nome ($mb MB) ==" -ForegroundColor Cyan
scp $Pacote "$Pacote.sha256" "${Servidor}:/opt/pulso/releases/"
if ($LASTEXITCODE -ne 0) { throw 'Falha no scp. Nada foi instalado.' }

Write-Host '== 3/3 Instalando no servidor ==' -ForegroundColor Cyan
ssh $Servidor "sudo /opt/pulso/instalar.sh /opt/pulso/releases/$nome"
$codigo = $LASTEXITCODE
if ($codigo -eq 0) {
  Write-Host "No ar: $nome" -ForegroundColor Green
  Write-Host "  Log: ssh $Servidor 'journalctl -u pulso -f'" -ForegroundColor DarkGray
} else {
  # Revisao de 14/12/2026 (B3): o instalar.sh diz pelo codigo o que ficou no ar.
  switch ($codigo) {
    3 { $estado = 'A migracao falhou: a aplicacao NAO foi trocada, a versao de antes continua no ar.' }
    4 { $estado = 'A versao nova nao subiu: a de antes esta em /opt/pulso/app.anterior (volte com o pacote anterior de releases/).' }
    default { $estado = 'Recusado antes de mexer em qualquer coisa (pacote, sha256 ou segredos): nada mudou no ar.' }
  }
  Write-Host "A instalacao falhou (codigo $codigo). $estado" -ForegroundColor Red
  exit $codigo
}
