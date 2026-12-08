# Junta as senhas do sistema em uma linha só (CONFIG) para colar no Render. Nada é enviado por este programa.
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
$Host.UI.RawUI.WindowTitle = 'PREPARAR A NUVEM (não feche)'
function Read-Env($arquivo) {
  $t = @{}
  foreach ($l in [IO.File]::ReadAllLines("$PSScriptRoot/$arquivo")) {
    if ($l -match '^([A-Za-z0-9_]+)=(.*)$') { $t[$Matches[1]] = $Matches[2].Trim().Trim('"').Trim("'") }
  }
  $t
}
function Read-Copiado($pedido, $formato, $erro) {
  while ($true) {
    Read-Host $pedido | Out-Null
    $v = ("$(Get-Clipboard -Raw)").Trim()
    if ($v -match $formato) { return $v }
    Write-Host "   $erro" -ForegroundColor Yellow
  }
}
Write-Host ''
Write-Host 'PREPARAR A NUVEM' -ForegroundColor Cyan
Write-Host ''
if (-not (Test-Path .env.email) -or -not (Test-Path .env.local)) { Write-Host 'Abra primeiro o LIGAR-EMAIL.cmd.' -ForegroundColor Red; exit 1 }
$local = Read-Env '.env.local'
$email = Read-Env '.env.email'
$antes = @{}
if (Test-Path .env.nuvem) { $antes = Read-Env '.env.nuvem' }

Write-Host 'Não precisa colar nada: o programa pega o que você copiou.'
$uri = ''
if ($antes['CONFIG']) {
  $guardada = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($antes['CONFIG'])) | ConvertFrom-Json
  $uri = $guardada.MONGODB_URI
  # Uma chave nova não abriria as cópias de segurança antigas.
  if ($guardada.MASTER_KEY) { $antes['MASTER_KEY'] = $guardada.MASTER_KEY }
}
if ($uri -and $uri -notmatch '[<>]') {
  Write-Host '1 de 2. O endereço do banco já está guardado.' -ForegroundColor Green
} else {
  $uri = Read-Copiado '1 de 2. No Atlas, copie o endereço de conexão (começa com mongodb+srv) e aperte Enter' '^mongodb\+srv://[^\s/@]+@[^\s/]+' 'O que está copiado não é o endereço do Atlas. Tente de novo.'
  Write-Host '   Endereço recebido.' -ForegroundColor Green
}
$p = [regex]::Match($uri, '^mongodb\+srv://([^:@/]+)(?::([^@]*))?@([^/?]+)')
$usuario = $p.Groups[1].Value; $servidor = $p.Groups[3].Value
# O Atlas às vezes entrega o endereço com <db_username> no lugar do nome.
if ($usuario -match '[<>]') {
  $usuario = [uri]::EscapeDataString((Read-Copiado 'Copie o NOME do usuário do banco (Username) e aperte Enter' '^(?!mongodb)[\w.-]{3,64}$' 'Isso não parece o nome do usuário. Tente de novo.'))
}
# A senha é sempre pedida: a que vem dentro do endereço pode ser antiga.
$senha = [uri]::EscapeDataString((Read-Copiado '2 de 2. Agora copie a SENHA NOVA do banco, criada no Atlas, e aperte Enter' '^(?!mongodb)\S{8,128}$' 'Isso não parece a senha. Copie só a senha e tente de novo.'))
Write-Host '   Senha recebida.' -ForegroundColor Green
$chave = $antes['MASTER_KEY']
if (-not $chave) {
  $b = New-Object byte[] 32
  $g = [Security.Cryptography.RandomNumberGenerator]::Create(); $g.GetBytes($b); $g.Dispose()
  $chave = -join ($b | ForEach-Object { $_.ToString('x2') })
}
$config = [ordered]@{
  APP_ID = 'opensign'; MASTER_KEY = $chave
  MONGODB_URI = "mongodb+srv://${usuario}:${senha}@$servidor/tres1?retryWrites=true&w=majority"
  DONO_EMAIL = $email['MP_SMTP_RELAY_OVERRIDE_FROM']
  SMTP_ENABLE = 'true'; SMTP_HOST = 'smtp-relay.brevo.com'; SMTP_PORT = '2525'
  SMTP_USERNAME = $email['MP_SMTP_RELAY_USERNAME']; SMTP_PASS = $email['MP_SMTP_RELAY_PASSWORD']
  SMTP_USER_EMAIL = $email['MP_SMTP_RELAY_OVERRIDE_FROM']
}
foreach ($n in 'PFX_BASE64', 'PASS_PHRASE', 'APP_NAME', 'appName', 'APP_EMAIL_ACCENT_COLOR') { if ($local[$n]) { $config[$n] = $local[$n] } }
$falta = 'PFX_BASE64', 'DONO_EMAIL', 'SMTP_USERNAME', 'SMTP_PASS' | Where-Object { -not $config[$_] }
if ($falta) { Write-Host "Faltou: $($falta -join ', '). Avise o Claude." -ForegroundColor Red; exit 1 }
$linha = [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes(($config | ConvertTo-Json -Compress)))
[IO.File]::WriteAllText("$PSScriptRoot/.env.nuvem", "MASTER_KEY=$chave`nCONFIG=$linha`n")
Set-Clipboard $linha
Write-Host ''
Write-Host 'PRONTO! A CONFIG está copiada.' -ForegroundColor Green
Write-Host 'No Render, clique no campo CONFIG e aperte Ctrl + V.'
Write-Host 'Ela contém as senhas: não cole em conversa, e-mail ou outro site.' -ForegroundColor Yellow
