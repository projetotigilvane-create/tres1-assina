# Cópia de segurança do banco da nuvem

O banco e os PDFs ficam no MongoDB Atlas grátis, que não tem backup. Este computador guarda uma cópia por dia. Não usa Docker e não custa nada.

## Como funciona
- Todo dia às 12:30, sem abrir janela (tarefa do Windows "Tres1 - Copia de seguranca"). Se o computador estava desligado, roda quando ele ligar e você entrar no Windows.
- Para fazer uma agora: dois cliques em `FAZER-COPIA.cmd`.
- As cópias ficam em `C:\Tres1-Copias`. Ficam as 30 últimas; a mais velha só é apagada depois que uma nova foi feita e conferida.
- Para saber se está tudo bem: abra `C:\Tres1-Copias\ultima-copia.txt`. Deve dizer DEU CERTO e ter data recente. Olhe uma vez por semana: o programa não manda aviso quando falha.

## Cuidados
- **Computador desligado = sem cópia naquele dia.**
- **Sem a CONFIG, a cópia não abre.** O arquivo é cifrado com a MASTER_KEY, que está na CONFIG (em `.env.nuvem` neste computador e no Render). Se a MASTER_KEY for trocada, as cópias antigas só abrem com a CONFIG antiga: guarde-a.
- Leve a pasta `C:\Tres1-Copias` também para um pendrive ou para a nuvem de arquivos: se este computador estragar, as cópias daqui se perdem junto. Não guarde a CONFIG no mesmo lugar que as cópias.
- A cópia traz o banco (pessoas, documentos, trilha e PDFs). O código está no GitHub e as senhas na CONFIG.
- Com o banco cheio (512 MB), 30 cópias podem ocupar uns 15 GB.

## Restaurar (peça ajuda ao Claude)
O programa confere o arquivo inteiro antes de gravar e só aceita um banco **vazio**.

Em outro banco, para conferir (PowerShell, na pasta `C:\OpenSIGN\copia`; o endereço termina com o nome do banco):
```
$env:BANCO_DESTINO = 'mongodb://127.0.0.1:27017/conferir'
node restaurar.mjs C:\Tres1-Copias\ARQUIVO.copia
```

De volta para a nuvem, só em caso de perda: suspender o serviço no Render, deixar o banco `tres1` vazio no Atlas, e então:
```
node restaurar.mjs C:\Tres1-Copias\ARQUIVO.copia --confirmo-banco-da-nuvem
```
Usa o endereço da CONFIG; não precisa digitar senha. Depois, religar o Render. Se for um Atlas novo, restaurar primeiro com o endereço dele em `BANCO_DESTINO` e só depois trocar a CONFIG, mantendo a mesma MASTER_KEY (o `PREPARAR-NUVEM.cmd` cria uma chave nova se o `.env.nuvem` não tiver a linha `MASTER_KEY=`).

Em um computador novo: instalar o Node.js, baixar o projeto, criar `C:\OpenSIGN\.env.nuvem` com uma linha `CONFIG=` seguida do valor que está no Render, rodar `npm ci` na pasta `copia` e depois `powershell -ExecutionPolicy Bypass -File agendar.ps1` para voltar a ter a cópia diária.
