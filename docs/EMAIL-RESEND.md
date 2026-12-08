# E-mail

## Para começar, sem domínio e sem custo: Brevo

O usuário não quer a verificação em duas etapas do Google, que o Gmail exige. O Brevo anuncia 300 e-mails por dia grátis, sem cartão.

1. Criar a conta em https://www.brevo.com e confirmar o e-mail.
2. Em "SMTP e API", gerar uma chave SMTP.
3. Neste computador: abrir o `LIGAR-EMAIL.cmd`. Em produção, no `.env.prod`: `SMTP_HOST=smtp-relay.brevo.com`, `SMTP_PORT=587`, `SMTP_USERNAME` (o login da página), `SMTP_PASS` (a chave) e `SMTP_USER_EMAIL` (o e-mail confirmado).

Situação: não testado com conta real. Não confirmado: se o Brevo pede celular no cadastro e se troca o endereço do remetente quando ele é um Gmail.

## Depois, com domínio próprio: Resend

O servidor já envia por SMTP, e o Resend aceita SMTP. Não é preciso programar.

1. No Resend, adicione um domínio seu e cadastre no DNS os registros que ele mostrar.
2. Quando o domínio aparecer como verificado, crie uma chave de API só de envio.
3. No `.env.prod` (que nunca vai para o git), troque as linhas de e-mail por:

```
SMTP_ENABLE=true
SMTP_HOST=smtp.resend.com
SMTP_PORT=465
SMTP_USERNAME=resend
SMTP_PASS=coloque_a_chave_aqui
SMTP_USER_EMAIL=assinatura@seudominio.com.br
```

`SMTP_USER_EMAIL` é o remetente e precisa ser do domínio verificado.

Situação: não testado com chave real.
