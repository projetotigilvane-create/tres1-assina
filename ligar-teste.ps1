# Abre o sistema para outras pessoas testarem, por um endereço grátis e temporário da Cloudflare (sem conta, sem cartão).
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
$Host.UI.RawUI.WindowTitle = 'TESTE COM OUTRAS PESSOAS (não feche)'
try { Start-Transcript "$env:TEMP/tres1-teste.txt" -Force | Out-Null } catch {} # para descobrir o motivo se algo falhar
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
function Invoke-Compose { $ErrorActionPreference = 'Continue'; & docker compose -f docker-compose.local.yml -f docker-compose.teste.yml @args 2>&1 | ForEach-Object { "$_" } }
function Stop-Teste {
  Invoke-Compose rm -s -f tunel web | Out-Null
  $env:ENDERECO = ''
  Invoke-Compose up -d server | Out-Null
}
function Test-Endereco($url) {
  try { (Invoke-WebRequest $url -UseBasicParsing -TimeoutSec 10).StatusCode -eq 200 } catch { $false }
}
Write-Host ''
Write-Host 'TESTE COM OUTRAS PESSOAS' -ForegroundColor Cyan
Write-Host ''
& { $ErrorActionPreference = 'Continue'; docker info 2>&1 | Out-Null }
if ($LASTEXITCODE -ne 0) { Write-Host 'Abra o Docker Desktop, espere ficar verde e abra este programa de novo.' -ForegroundColor Red; exit 1 }
if (-not (Test-Path .env.email)) {
  Write-Host 'Falta ligar o e-mail. Sem ele, as pessoas não recebem o código para entrar.' -ForegroundColor Red
  Write-Host 'Abra primeiro o LIGAR-EMAIL.cmd e depois volte aqui.'
  exit 1
}
if (-not (Test-Path apps/OpenSign/build/index.html)) { Write-Host 'As telas prontas não foram encontradas. Avise o Claude.' -ForegroundColor Red; exit 1 }
Write-Host 'Enquanto estiver ligado, quem tiver o endereço abre o sistema que está neste computador.'
do { $resposta = (Read-Host 'Deseja abrir para teste? Digite S (sim) ou N (não) e aperte Enter').Trim() } until ($resposta -match '^(s|sim|n|nao|não)$')
if ($resposta -match '^n') { Write-Host 'Nada foi aberto.'; exit 0 }

try {
  Write-Host 'Ligando (a primeira vez demora mais)...'
  Invoke-Compose up -d mongo email web | Out-Null
  Invoke-Compose up -d --force-recreate tunel | Out-Null
  $endereco = $null
  for ($i = 0; $i -lt 60 -and -not $endereco; $i++) {
    Start-Sleep 2
    $achado = [regex]::Match((Invoke-Compose logs --no-color tunel | Out-String), 'https://[a-z0-9]+(-[a-z0-9]+)+\.trycloudflare\.com')
    if ($achado.Success) { $endereco = $achado.Value }
  }
  if (-not $endereco) { throw 'A Cloudflare não deu um endereço. Confira a internet e tente de novo em alguns minutos.' }
  $env:ENDERECO = $endereco
  Invoke-Compose up -d server | Out-Null
  $pronto = $false
  for ($i = 0; $i -lt 60 -and -not $pronto; $i++) { Start-Sleep 3; $pronto = Test-Endereco "$endereco/api/app/health" }
  if (-not $pronto) { throw "O endereço $endereco não respondeu." }
} catch {
  Write-Host "Não deu certo: $($_.Exception.Message)" -ForegroundColor Red
  Stop-Teste
  exit 1
}
try { Set-Clipboard $endereco } catch {}
Start-Process $endereco
Write-Host ''
Write-Host 'PRONTO! Mande este endereço (já está copiado, é só colar):' -ForegroundColor Green
Write-Host ''
Write-Host "   $endereco" -ForegroundColor Yellow
Write-Host ''
Write-Host 'Deixe esta janela, o Docker e o computador ligados durante o teste.'
Write-Host 'O endereço muda cada vez que você liga: links enviados antes param de abrir.'
Write-Host ''
try { do { $fim = (Read-Host 'Para desligar, digite DESLIGAR e aperte Enter').Trim() } until ($fim -eq 'desligar') } finally { Write-Host 'Desligando...'; Stop-Teste; Write-Host 'Desligado. Ninguém de fora abre mais.' }
