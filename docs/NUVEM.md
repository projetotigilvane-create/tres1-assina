# Pôr o sistema na internet sem Docker (Render + MongoDB Atlas + Brevo)

Um serviço só no Render entrega as telas e o servidor (`/api`). O banco e os PDFs ficam no Atlas (512 MB no plano grátis). Os e-mails saem pelo Brevo na porta 2525, porque o Render grátis bloqueia 25, 465 e 587.

1. Atlas (https://www.mongodb.com/atlas): criar conta, cluster **Free**, usuário do banco com senha gerada, e liberar o acesso de rede (o Render grátis não tem IP próprio).
2. GitHub: repositório com a branch `nossa-versao`. A licença AGPL exige que quem usa o sistema pela internet possa obter o código.
3. Neste computador: `PREPARAR-NUVEM.cmd` junta as senhas em uma linha (CONFIG) e copia. Guarda em `.env.nuvem`, fora do git. Manter a mesma MASTER_KEY.
4. Render (https://render.com): New > Blueprint > escolher o repositório > colar a CONFIG. Lê o `render.yaml`.
5. Abrir o endereço com `/addadmin` no fim e criar o dono com o e-mail do Brevo (só ele é aceito, `DONO_EMAIL`). O sistema manda um código para esse e-mail; sem o código ninguém vira dono.

Se Atlas, GitHub ou Render pedirem cartão: parar.

## Ensaio de 2026-12-08, neste computador
- Montagem do zero, 28 de 28 testes e caminho completo no navegador, com 512 MB de memória e PDFs no banco.
- Com 0,1 de processador (o do plano grátis): liga em 105 s; cadastrar e assinar funcionam, mas devagar (um teste com cadastro, envio, entrada e assinatura levou 62 s).
- Não verificado: contas reais no Atlas e no Render, e envio do Brevo pela porta 2525 a partir do Render.

## Limites do plano grátis do Render
- Dorme após 15 minutos sem visitas. `nuvem.mjs` visita o próprio endereço a cada 10 minutos. São 750 horas por mês, o bastante para um serviço só. O Render pode reiniciar a qualquer momento.
- 5 GB de saída por mês; sem cartão, ao passar disso ele suspende até o mês seguinte.
- O próprio Render avisa para não usar em produção. O plano que não dorme custa US$ 7 por mês (preço visto em 2026-12-08).
