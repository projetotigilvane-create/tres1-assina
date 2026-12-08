# Liga o envio real de e-mails pelo Brevo (grátis). A chave fica só neste computador, no .env.email (fora do git).
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
Write-Host ''
Write-Host 'LIGAR O ENVIO DE E-MAILS (BREVO)' -ForegroundColor Cyan
Write-Host ''
$formato = '^[^\s@]+@[^\s@]+\.[^\s@]+$'
$email = ''; $login = ''
while (-not $email -or -not $login) {
  if (-not $email) { $pergunta = '1 de 3. O SEU e-mail, o mesmo que você usa para entrar no Brevo' }
  else { $pergunta = '2 de 3. O login do Brevo, que termina em @smtp-brevo.com' }
  $valor = (Read-Host $pergunta).Trim().ToLower()
  if ($valor -notmatch $formato) { Write-Host '   Isso não é um e-mail completo. Tente de novo.' -ForegroundColor Yellow }
  elseif ($valor -like '*@smtp-brevo.com') {
    $login = $valor
    Write-Host '   Login do Brevo anotado.' -ForegroundColor Green
  }
  elseif (-not $email) { $email = $valor; Write-Host '   Seu e-mail anotado.' -ForegroundColor Green }
  else { Write-Host '   Esse não é o login. Ele termina em @smtp-brevo.com.' -ForegroundColor Yellow }
}
Write-Host '3 de 3. A chave SMTP. Não precisa colar: o programa pega sozinho o que você copiou.'
$senha = ''
while (-not $senha) {
  Read-Host '   No Brevo, clique em copiar a chave. Depois volte aqui e aperte Enter' | Out-Null
  $copiado = ("$(Get-Clipboard -Raw)").Trim()
  if ($copiado -match '^[\w-]{40,200}$') { $senha = $copiado }
  else { Write-Host '   O que está copiado não é a chave. Copie a chave no Brevo e tente de novo.' -ForegroundColor Yellow }
}
Write-Host "   Chave recebida ($($senha.Length) letras)." -ForegroundColor Green

Write-Host 'Testando no Brevo...'
try {
  [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
  $smtp = New-Object Net.Mail.SmtpClient('smtp-relay.brevo.com', 587)
  $smtp.EnableSsl = $true
  $smtp.Credentials = New-Object Net.NetworkCredential($login, $senha)
  $smtp.Send($email, $email, 'Tres1 Assina: envio de e-mails ligado', 'Se você recebeu esta mensagem, o envio está funcionando.')
} catch {
  Write-Host 'O Brevo não aceitou. Nada foi mudado.' -ForegroundColor Red
  Write-Host $_.Exception.Message
  exit 1
}
$linhas = @(
  'MP_SMTP_RELAY_HOST=smtp-relay.brevo.com', 'MP_SMTP_RELAY_PORT=587', 'MP_SMTP_RELAY_STARTTLS=true',
  'MP_SMTP_RELAY_AUTH=plain', "MP_SMTP_RELAY_USERNAME=$login", "MP_SMTP_RELAY_PASSWORD=$senha",
  "MP_SMTP_RELAY_OVERRIDE_FROM=$email", 'MP_SMTP_RELAY_ALL=true', 'MP_SMTP_RELAY_FWD_SMTP_ERRORS=true',
  'MP_SMTP_RELAY_BLOCKED_RECIPIENTS=@teste\.local>?$'
)
try { Set-Clipboard -Value ' ' } catch {} # tira a chave da memória de copiar
[IO.File]::WriteAllText("$PSScriptRoot\.env.email", ($linhas -join "`n") + "`n")
docker compose -f docker-compose.local.yml up -d email
if ($LASTEXITCODE -ne 0) { Write-Host 'Senha certa, mas o Docker não respondeu. Abra o Docker Desktop e repita.' -ForegroundColor Red; exit 1 }
Write-Host ''
Write-Host 'PRONTO! Envio ligado. Veja no seu e-mail a mensagem de teste (olhe também o Spam).' -ForegroundColor Green
