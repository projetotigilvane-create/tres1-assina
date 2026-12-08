# Cria ou atualiza a tarefa diária do Windows que faz a cópia de segurança. Não precisa de administrador.
param([string]$Hora = '12:30')
$ErrorActionPreference = 'Stop'
$nome = 'Tres1 - Copia de seguranca'
$node = (Get-Command node.exe).Source
$usuario = [Security.Principal.WindowsIdentity]::GetCurrent().Name
$acao = New-ScheduledTaskAction -Execute "$env:SystemRoot\System32\wscript.exe" -WorkingDirectory $PSScriptRoot `
  -Argument "//B //Nologo //E:JScript `"$PSScriptRoot\rodar-oculto.js`" `"$node`" `"$PSScriptRoot\copiar.mjs`""
$quando = New-ScheduledTaskTrigger -Daily -At $Hora
$ajustes = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries `
  -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Hours 3)
$quem = New-ScheduledTaskPrincipal -UserId $usuario -LogonType Interactive -RunLevel Limited
Register-ScheduledTask -TaskName $nome -Action $acao -Trigger $quando -Settings $ajustes -Principal $quem -Force `
  -Description 'Copia o banco do Tres1 Assina para C:\Tres1-Copias. Ver C:\OpenSIGN\docs\COPIA.md.' | Out-Null
Write-Host "Pronto: a cópia de segurança vai rodar todo dia às $Hora." -ForegroundColor Green
