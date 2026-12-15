<#
.SINOPSE
  Pulso: registra no Agendador de Tarefas do Windows a copia diaria das copias de seguranca do CT105 para esta estacao
  (baixar-backups.ps1). O Bruno roda UMA vez, no PowerShell dele (sem administrador):

    .\deploy\servidor\agendar-baixar-backups.ps1            # registra (ou atualiza) a tarefa
    .\deploy\servidor\agendar-baixar-backups.ps1 -WhatIf    # so mostra o que faria
    .\deploy\servidor\agendar-baixar-backups.ps1 -Remover   # tira a tarefa

  A tarefa "Pulso CT105 - copia diaria" roda todo dia as 07:30 (a copia do servidor e as 02:00), so com o Bruno logado
  (nenhuma senha fica guardada no Agendador) e, se o computador estava desligado na hora, roda assim que der. Ela usa a
  chave SSH do deploy que ja esta na estacao (~/.ssh/config, host pulso-hmg) e o sudo curto do servidor: nao pede senha.
  O script e copiado para %LOCALAPPDATA%\Pulso\ para a tarefa nao depender da branch que estiver aberta no repositorio.
  Resultado: <Destino>\baixar-backups.log (e o "Ultimo resultado" da tarefa: 0 = tudo conferido, 1 = algum ERRO).
#>
[CmdletBinding(SupportsShouldProcess = $true)]
param(
  [string]$Nome = 'Pulso CT105 - copia diaria',
  [string]$Horario = '07:30',
  [string]$Destino = (Join-Path $env:USERPROFILE 'pulso-backups\servidor'),
  [int]$DiasGuardar = 30,
  [switch]$Remover
)
$ErrorActionPreference = 'Stop'

if ($Remover) {
  if ($PSCmdlet.ShouldProcess($Nome, 'remover a tarefa agendada')) {
    Unregister-ScheduledTask -TaskName $Nome -Confirm:$false -ErrorAction SilentlyContinue
    Write-Host "Tarefa removida: $Nome"
  }
  return
}

$origem = Join-Path $PSScriptRoot 'baixar-backups.ps1'
if (-not (Test-Path -LiteralPath $origem)) { throw "Nao achei $origem." }
$pasta = Join-Path $env:LOCALAPPDATA 'Pulso'
$script = Join-Path $pasta 'baixar-backups.ps1'

$argumentos = '-NoProfile -NonInteractive -ExecutionPolicy Bypass -File "{0}" -Destino "{1}" -DiasGuardar {2}' -f $script, $Destino, $DiasGuardar
$acao = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument $argumentos
$gatilho = New-ScheduledTaskTrigger -Daily -At $Horario
$usuario = "$env:USERDOMAIN\$env:USERNAME"
$principal = New-ScheduledTaskPrincipal -UserId $usuario -LogonType Interactive -RunLevel Limited
$opcoes = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries `
  -ExecutionTimeLimit (New-TimeSpan -Hours 1) -MultipleInstances IgnoreNew

if ($PSCmdlet.ShouldProcess($Nome, "registrar: todo dia as $Horario, $script -> $Destino (retencao de $DiasGuardar dias)")) {
  New-Item -ItemType Directory -Force $pasta | Out-Null
  Copy-Item -LiteralPath $origem -Destination $script -Force
  Register-ScheduledTask -TaskName $Nome -Action $acao -Trigger $gatilho -Principal $principal -Settings $opcoes `
    -Description 'Pulso: baixa as copias de seguranca do CT105 e confere o sha256 (deploy/servidor/baixar-backups.ps1).' -Force | Out-Null
  $sha = (Get-FileHash -LiteralPath $script -Algorithm SHA256).Hash.ToLower()
  Write-Host "Tarefa registrada: $Nome (todo dia as $Horario, so com voce logado)."
  Write-Host ("Script: {0} (sha256 {1})" -f $script, $sha.Substring(0, 16))
  Write-Host "Para rodar agora e conferir: Start-ScheduledTask -TaskName '$Nome'; depois veja $Destino\baixar-backups.log"
}
