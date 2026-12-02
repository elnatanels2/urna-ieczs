# Roteiro de vídeo — votar só pelo teclado

Texto para uma IA montar o vídeo. Público: eleitor que nunca usou a urna. Frases curtas, uma ação por cena. A imagem de cada cena está em `docs/roteiro-voto-teclado/`.

O eleitor não digita senha, CPF nem o código do papel. Só usa estas teclas:

| Tecla | O que faz |
|---|---|
| `1` | SIM |
| `2` | NÃO |
| `0` | BRANCO |
| `Enter` | Confirma a escolha, depois a lista inteira e, no papel, confirma que o impresso está certo |
| `.` | Apaga a escolha ainda não confirmada. Na lista final, recomeça do primeiro. No papel, recusa o impresso e deixa votar de novo |
| `3` a `9` | Não fazem nada |

A urna fala em português: “Qual sua opção para esse candidato?”, “Confirme o seu voto. Verifique se o seu voto está correto.”, “Valide se o seu voto foi impresso.” e “Deposite na urna.”

O código e o protocolo que aparecem nos prints são de uma passagem de demonstração. No vídeo, trate-os como exemplo.

## Caminho principal

Use estas cenas nesta ordem. Cerca de 8 a 12 segundos cada.

### 1. Espere a liberação

Imagem: `docs/roteiro-voto-teclado/01-espera.png`

Narração: Você não digita senha. Fique na frente da tela. O mesário libera a urna com o seu CPF. Quando o primeiro candidato aparecer, é a sua vez.

Legenda na tela: Espere o mesário.

### 2. Um candidato por vez

Imagem: `docs/roteiro-voto-teclado/02-candidato.png`

Narração: A urna mostra uma pessoa por vez. Olhe a foto, o nome e o cargo. Ela pergunta: qual a sua opção para esse candidato?

Legenda na tela: Olhe o nome e o cargo.

### 3. Tecla 1, SIM

Imagem: `docs/roteiro-voto-teclado/03-sim.png`

Narração: Aperte a tecla 1 para votar SIM. O botão verde acende. Confira se é isso mesmo.

Legenda na tela: 1 = SIM

### 4. Enter passa para o próximo

Imagem: `docs/roteiro-voto-teclado/08-proximo.png`

Narração: Aperte Enter para confirmar. Esse voto desce para a lista de confirmados. A urna mostra o próximo nome.

Legenda na tela: Enter confirma

### 5. Tecla 2, NÃO

Imagem: `docs/roteiro-voto-teclado/04-nao.png`

Narração: Aperte a tecla 2 para votar NÃO. O botão vermelho acende. Depois aperte Enter.

Legenda na tela: 2 = NÃO

### 6. Tecla 0, BRANCO

Imagem: `docs/roteiro-voto-teclado/05-branco.png`

Narração: Aperte a tecla 0 para votar BRANCO, quando você não quer escolher aquele nome. O botão branco acende. Depois aperte Enter.

Legenda na tela: 0 = BRANCO

### 7. Chapa

Imagem: `docs/roteiro-voto-teclado/06-chapa.png`

Narração: Na chapa, a tela mostra as pessoas juntas. O voto é um só para a chapa inteira. De novo: 1 sim, 2 não ou 0 branco. Depois Enter.

Legenda na tela: A chapa recebe um voto só

### 8. Confira a lista

Imagem: `docs/roteiro-voto-teclado/09-revisao.png`

Narração: No fim, leia a lista. Cada nome está com SIM, NÃO ou BRANCO. Se estiver certo, aperte Enter. A urna imprime o seu voto.

Legenda na tela: Leia tudo. Enter imprime.

### 9. Olhe o papel

Imagem: `docs/roteiro-voto-teclado/11-impresso.png`

Narração: Segure o papel e compare com a tela. Os nomes e os votos têm que ser os mesmos. Se estiver certo, aperte Enter. Você tem alguns minutos.

Legenda na tela: Papel igual à tela? Enter.

### 10. Deposite na urna

Imagem: `docs/roteiro-voto-teclado/12-fim.png`

Narração: A tela escreve FIM. Coloque o papel na urna. Esse comprovante não mostra em quem você votou. Ele só prova que você votou.

Legenda na tela: Deposite o papel na urna.

## Se errou

Encaixe estes trechos onde a narração avisar. Cerca de 6 segundos cada.

### Errou antes do Enter

Imagem: `docs/roteiro-voto-teclado/07-rejeita.png`

Narração: Se a escolha acendeu e você ainda não apertou Enter, aperte a tecla ponto. A escolha apaga. Escolha de novo com 1, 2 ou 0.

Legenda na tela: Ponto apaga a escolha

### Quer refazer a lista inteira

Imagem: `docs/roteiro-voto-teclado/10-corrige.png`

Narração: Na lista final, a tecla ponto recomeça do primeiro candidato. Nada foi impresso ainda.

Legenda na tela: Ponto recomeça do início

### O papel não bate com a tela

Imagem: `docs/roteiro-voto-teclado/13-recusa.png`

Narração: Se o papel estiver diferente da tela, aperte ponto. Esse papel não entra na apuração. A urna volta ao primeiro candidato e você vota de novo.

Legenda na tela: Papel errado? Ponto, e vote outra vez
