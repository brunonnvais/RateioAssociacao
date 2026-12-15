<#
.SINOPSE
  Pulso: baixa as copias de seguranca do CT105 para a estacao e confere o sha256 de cada uma (o do servidor contra o do
  arquivo baixado). So baixa as que ainda nao estao aqui. Nunca decifra nada e nunca mostra chave nem senha.

    .\deploy\servidor\baixar-backups.ps1            # baixa, confere e aplica a retencao local
    .\deploy\servidor\baixar-backups.ps1 -WhatIf    # so mostra o que faria (nada e baixado nem apagado)

  Roda todo dia pelo Agendador de Tarefas (agendar-baixar-backups.ps1). Regras (Etapa 4 de 14/12/2026):
  - cada .sql.gz.enc do servidor precisa do .hmac ao lado na lista; sem ele, a copia NAO e baixada e o resultado e ERRO;
  - o arquivo chega com o nome .parcial e so ganha o nome final depois de o sha256 conferir com o do servidor;
  - um arquivo que ja estava aqui tem o sha256 conferido de novo a cada rodada (corrompido = ERRO, nada e apagado);
  - retencao local: apaga as copias com mais de -DiasGuardar dias (pela data do nome), mas nunca as -MinimoLocal mais novas e
    nunca a "depois-mudanca" (a da mudanca de 08/12/2026);
  - um log curto (data, nome, comeco do sha256, resultado) em <Destino>\baixar-backups.log, sem segredo.
  Saida 0 = tudo conferido; 1 = algum ERRO (veja o log).
#>
[CmdletBinding(SupportsShouldProcess = $true)]
param(
  [string]$Servidor = 'pulso-hmg',
  [string]$Destino = (Join-Path $env:USERPROFILE 'pulso-backups\servidor'),
  [int]$DiasGuardar = 30,
  [int]$MinimoLocal = 14
)
$ErrorActionPreference = 'Stop'
$nomeValido = '^pulso_homolog-(\d{8})-\d{6}(-[a-z0-9.-]{1,40})?\.sql\.gz\.enc(\.hmac)?$'
$protegido = 'depois-mudanca'
$log = Join-Path $Destino 'baixar-backups.log'
$erros = 0

function Write-Registro([string]$texto) {
  $linha = '{0}  {1}' -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'), $texto
  Write-Host $linha
  if (-not $WhatIfPreference) { Add-Content -LiteralPath $log -Value $linha -Encoding utf8 }
}

if (-not $WhatIfPreference) { New-Item -ItemType Directory -Force $Destino | Out-Null }
Write-Registro "Inicio (servidor $Servidor, destino $Destino)."

# O deploy le a pasta das copias pelo sudo curto (sudoers-deploy): lista e sha256, nada mais.
$linhas = ssh -o BatchMode=yes $Servidor 'sudo /opt/pulso/listar-backups.sh'
if ($LASTEXITCODE -ne 0) { Write-Registro 'ERRO: nao consegui listar as copias no servidor.'; exit 1 }

$doServidor = @{}
foreach ($linha in $linhas) {
  $sha, $nome = "$linha".Trim() -split '\s+', 2
  if ($nome -and $nome -match $nomeValido -and $sha -match '^[0-9a-f]{64}$') { $doServidor[$nome] = $sha }
}
Write-Registro ("{0} arquivo(s) na lista do servidor." -f $doServidor.Count)

foreach ($nome in ($doServidor.Keys | Sort-Object)) {
  if ($nome -like '*.hmac') { continue }
  if (-not $doServidor.ContainsKey("$nome.hmac")) {
    Write-Registro "ERRO: $nome sem o .hmac no servidor; nao baixei."
    $erros++
    continue
  }
  foreach ($arquivo in @($nome, "$nome.hmac")) {
    $sha = $doServidor[$arquivo]
    $local = Join-Path $Destino $arquivo
    if (-not (Test-Path -LiteralPath $local)) {
      if (-not $PSCmdlet.ShouldProcess($arquivo, 'baixar do servidor')) { continue }
      $parcial = "$local.parcial"
      try {
        ssh -o BatchMode=yes $Servidor "sudo /opt/pulso/listar-backups.sh copiar $arquivo" | Out-Null
        if ($LASTEXITCODE -ne 0) { throw "o servidor nao preparou $arquivo" }
        scp -q -o BatchMode=yes "${Servidor}:/run/pulso-copia/$arquivo" $parcial
        if ($LASTEXITCODE -ne 0) { throw "falha no scp de $arquivo" }
        $baixado = (Get-FileHash -LiteralPath $parcial -Algorithm SHA256).Hash.ToLower()
        if ($baixado -ne $sha) { throw "sha256 diferente em $arquivo (servidor $($sha.Substring(0, 16)), baixado $($baixado.Substring(0, 16)))" }
        Move-Item -LiteralPath $parcial -Destination $local
        Write-Registro ("baixada  {0}  {1}" -f $sha.Substring(0, 16), $arquivo)
      } catch {
        Write-Registro "ERRO: $($_.Exception.Message)"
        $erros++
        Remove-Item -LiteralPath $parcial -Force -ErrorAction SilentlyContinue
      } finally {
        ssh -o BatchMode=yes $Servidor 'sudo /opt/pulso/listar-backups.sh limpar' | Out-Null
      }
      continue
    }
    $aqui = (Get-FileHash -LiteralPath $local -Algorithm SHA256).Hash.ToLower()
    if ($aqui -ne $sha) {
      Write-Registro "ERRO: sha256 diferente em $arquivo (servidor $($sha.Substring(0, 16)), aqui $($aqui.Substring(0, 16))). Nada foi apagado: confira e baixe de novo."
      $erros++
    } else {
      Write-Verbose ("ok  {0}  {1}" -f $sha.Substring(0, 16), $arquivo)
    }
  }
}

# Retencao local: so as copias (.enc) com data no nome; o .hmac sai junto.
$locais = Get-ChildItem -LiteralPath $Destino -File -ErrorAction SilentlyContinue |
  Where-Object { $_.Name -match $nomeValido -and $_.Name -notlike '*.hmac' } |
  Sort-Object Name -Descending
$limite = (Get-Date).Date.AddDays(-$DiasGuardar)
$posicao = 0
foreach ($copia in $locais) {
  $posicao++
  if ($posicao -le $MinimoLocal -or $copia.Name -match $protegido) { continue }
  $null = $copia.Name -match $nomeValido
  $data = [datetime]::ParseExact($Matches[1], 'yyyyMMdd', $null)
  if ($data -ge $limite) { continue }
  if ($PSCmdlet.ShouldProcess($copia.Name, "apagar (mais de $DiasGuardar dias)")) {
    Remove-Item -LiteralPath $copia.FullName, "$($copia.FullName).hmac" -Force -ErrorAction SilentlyContinue
    Write-Registro "apagada (retencao de $DiasGuardar dias)  $($copia.Name)"
  }
}

if ($erros -gt 0) { Write-Registro "FIM com $erros ERRO(s)."; exit 1 }
Write-Registro 'FIM: tudo conferido.'
exit 0
