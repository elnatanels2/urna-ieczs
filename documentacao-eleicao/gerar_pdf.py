#!/usr/bin/env python3
"""Gera o PDF de explicação do sistema para a documentação da eleição."""

from html import escape
from pathlib import Path

RAIZ = Path(__file__).resolve().parents[1]
SAIDA = Path(__file__).resolve().parent / "sistema-votacao-explicacao.html"
VERSAO = "1.0.19"
DATA = "23 de novembro de 2026"

ANEXOS = [
    ("Anexo A — Tabelas do banco de dados", [
        "backend/db/001_init.sql",
        "backend/db/002_votacao_sim_nao.sql",
        "backend/db/003_integrantes.sql",
        "backend/db/limpar.sql",
    ]),
    ("Anexo B — Auditoria, criptografia e banco", [
        "backend/src/audit.ts",
        "backend/src/crypto.ts",
        "backend/src/crypto.spec.ts",
        "backend/src/db.service.ts",
    ]),
    ("Anexo C — Regras da votação (servidor)", [
        "backend/src/urna.service.ts",
        "backend/src/urna.controller.ts",
        "backend/src/main.ts",
        "backend/src/app.module.ts",
        "backend/src/app.controller.ts",
        "backend/src/app.service.ts",
        "backend/src/app.controller.spec.ts",
        "backend/test/app.e2e-spec.ts",
    ]),
    ("Anexo D — Telas da urna, do mesário e da auditoria", [
        "frontend/src/app/versao.ts",
        "frontend/src/app/api.ts",
        "frontend/src/app/app.routes.ts",
        "frontend/src/app/app.config.ts",
        "frontend/src/app/app.ts",
        "frontend/src/app/login.ts",
        "frontend/src/app/mesario.ts",
        "frontend/src/app/urna.ts",
        "frontend/src/app/paineis.ts",
        "frontend/src/main.ts",
    ]),
    ("Anexo E — Impressão do voto", [
        "frontend/src/app/impressao/cupons.ts",
        "frontend/src/app/impressao/assinatura.ts",
        "frontend/src/app/impressao/assinatura.spec.ts",
        "frontend/src/app/impressao/esc-pos-builder.ts",
        "frontend/src/app/impressao/esc-pos-builder.spec.ts",
        "frontend/src/app/impressao/impressora.service.ts",
        "frontend/src/app/impressao/impressora.config.ts",
        "frontend/src/qz-tray.d.ts",
    ]),
]


def bloco_codigo(rel: str) -> str:
    texto = (RAIZ / rel).read_text(encoding="utf-8")
    linhas = texto.splitlines()
    corpo = "\n".join(f"{n:4}  {linha}" for n, linha in enumerate(linhas, start=1))
    return (
        f'<section class="arquivo">'
        f"<h3>{escape(rel)}</h3>"
        f"<p class=\"meta\">{len(linhas)} linhas</p>"
        f"<pre>{escape(corpo)}</pre>"
        f"</section>"
    )


def main() -> None:
    anexos = []
    for titulo, arquivos in ANEXOS:
        partes = [f'<h2 class="anexo">{escape(titulo)}</h2>']
        for rel in arquivos:
            partes.append(bloco_codigo(rel))
        anexos.append("\n".join(partes))

    html = f"""<!DOCTYPE html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<title>Sistema de votação — explicação e auditoria</title>
<style>
  @page {{
    size: A4;
    margin: 16mm 14mm 18mm 14mm;
  }}
  * {{ box-sizing: border-box; }}
  body {{
    font-family: "Palatino Linotype", Palatino, "Times New Roman", serif;
    font-size: 11.5pt;
    line-height: 1.45;
    color: #1a1a1a;
    margin: 0;
  }}
  h1 {{ font-size: 22pt; line-height: 1.2; margin: 0 0 8px; }}
  h2 {{ font-size: 15pt; margin: 22px 0 8px; page-break-after: avoid; }}
  h3 {{ font-size: 12.5pt; margin: 16px 0 6px; page-break-after: avoid; }}
  p {{ margin: 0 0 8px; }}
  ul, ol {{ margin: 0 0 10px; padding-left: 1.2em; }}
  li {{ margin: 0 0 4px; }}
  table {{
    width: 100%;
    border-collapse: collapse;
    margin: 8px 0 14px;
    font-size: 10pt;
    page-break-inside: avoid;
  }}
  th, td {{
    border: 1px solid #bbb;
    padding: 4px 6px;
    vertical-align: top;
    text-align: left;
  }}
  th {{ background: #f3f1ea; }}
  .capa {{
    min-height: 250mm;
    display: flex;
    flex-direction: column;
    justify-content: center;
    page-break-after: always;
  }}
  .capa p {{ font-size: 13pt; }}
  .olho {{ letter-spacing: 0.08em; text-transform: uppercase; font-size: 10pt; color: #555; }}
  .nota {{
    border-left: 3px solid #333;
    padding: 6px 10px;
    margin: 10px 0 14px;
    background: #f7f6f2;
    font-size: 10.5pt;
  }}
  .anexo {{ page-break-before: always; }}
  .arquivo h3 {{
    font-family: "Helvetica Neue", Helvetica, Arial, sans-serif;
    font-size: 10pt;
    margin-bottom: 0;
  }}
  .meta {{
    font-family: "Helvetica Neue", Helvetica, Arial, sans-serif;
    font-size: 8.5pt;
    color: #555;
    margin: 0 0 4px;
  }}
  pre {{
    font-family: "SF Mono", Menlo, Consolas, monospace;
    font-size: 7pt;
    line-height: 1.25;
    white-space: pre-wrap;
    word-break: break-word;
    background: #fafafa;
    border: 1px solid #ddd;
    padding: 6px 8px;
    margin: 0 0 14px;
  }}
</style>
</head>
<body>

<section class="capa">
  <p class="olho">Documentação da eleição</p>
  <h1>Como funciona o sistema de votação, e como a auditoria confere o resultado</h1>
  <p>Texto para quem não trabalha com informática. Em seguida, as tabelas e o código-fonte completo, do jeito que o programa está escrito.</p>
  <p>Versão do sistema: {VERSAO}<br>Data deste documento: {DATA}</p>
  <p>Este arquivo explica o programa. Ele não substitui a ata da eleição, a zerésima impressa, os papéis depositados na urna nem o boletim final.</p>
</section>

<h2>1. O que este documento entrega</h2>
<p>Há duas peças para anexar à documentação da eleição:</p>
<ul>
  <li>Este PDF. A primeira parte conta, em linguagem comum, o que o programa faz e como a auditoria funciona. A segunda parte reproduz as tabelas do banco e todo o código do programa.</li>
  <li>Um arquivo compactado (zip) com os mesmos códigos-fonte, para quem precisar abrir os arquivos no computador.</li>
</ul>
<p>O programa é uma urna eletrônica com voto impresso. A pessoa vota na tela, confere um papel, e só então o voto entra na conta. O papel cai na urna física. No fim, um auditor compara o papel com o registro do computador.</p>

<div class="nota">
  O anexo copia o código como ele está no projeto, versão {VERSAO}. Senhas de exemplo que porventura apareçam no código servem só para teste de instalação. Na eleição real, as senhas das pessoas e a chave de assinatura do boletim são outras, guardadas fora deste documento.
</div>

<h2>2. As quatro funções</h2>
<table>
  <tr><th>Quem</th><th>O que faz</th><th>O que não faz</th></tr>
  <tr><td>Eleitor</td><td>Vota na tela da urna, depois de o mesário liberar. Lê o papel e confirma ou rejeita.</td><td>Não leva o papel do voto para casa. Não vê o resultado enquanto a votação está aberta.</td></tr>
  <tr><td>Mesário</td><td>Confere a pessoa, libera a urna e acompanha a seção. Registra lacre quando isso for feito pelo painel.</td><td>Não escolhe o voto da pessoa. Não vê em quem ela votou.</td></tr>
  <tr><td>Administrador</td><td>Cadastra a eleição, os candidatos e as urnas. Gera a zerésima, abre e encerra a votação, e publica a apuração.</td><td>Não apura se a conferência dos papéis estiver pendente ou divergente sem uma decisão escrita.</td></tr>
  <tr><td>Auditor</td><td>Lê o diário de bordo, verifica se a corrente de registros está intacta e confere papel com computador.</td><td>Não altera voto. A verificação só lê.</td></tr>
</table>
<p>Cada pessoa entra com o próprio login. O programa recusa um eleitor que tente abrir a tela de administrador ou de auditor.</p>

<h2>3. O dia da votação, passo a passo</h2>
<ol>
  <li><strong>Antes de abrir.</strong> O administrador cadastra a eleição, os candidatos e cada urna (o computador da seção). Gera a zerésima: um comprovante de que, naquele instante, todos os candidatos estão com zero voto e ainda não há papel na urna. Sem essa zerésima, e sem as urnas ligadas, a votação não abre.</li>
  <li><strong>Abertura.</strong> O administrador abre a eleição. A partir daí o painel mostra só quantas pessoas já votaram. Não mostra placar.</li>
  <li><strong>Na porta da seção.</strong> O mesário identifica o eleitor e libera aquela urna. A tela da urna acende para essa pessoa.</li>
  <li><strong>O voto na tela.</strong> A pessoa marca sim, não ou branco em cada candidato e confirma. Nesse momento o voto ainda não entra na conta.</li>
  <li><strong>O papel.</strong> Sai um papel com a cédula, um código aleatório de validação e uma marca digital do conteúdo. A pessoa tem cinco minutos para ler. O papel não traz nome, matrícula, CPF nem hora exata.</li>
  <li><strong>Confirmação.</strong> Se o papel está igual à tela, a pessoa informa o código impresso e aceita. Aí sim o computador grava três coisas juntas: o voto (sem o nome de quem votou), o comparecimento (a pessoa votou, sem dizer em quem) e um segundo registro do papel, agora como aceito. O papel é depositado na urna.</li>
  <li><strong>Rejeição.</strong> Se o papel não confere, a pessoa rejeita. O papel fica anulado, o voto não entra, e ela pode tentar de novo. O diário de bordo registra que houve rejeição, sem dizer o conteúdo do voto.</li>
  <li><strong>Comprovante.</strong> Quem votou recebe só um protocolo de comparecimento. Esse papel prova que a pessoa votou. Não prova em quem votou.</li>
  <li><strong>Encerramento.</strong> O administrador encerra a eleição com a própria senha. Códigos dos papéis aceitos só podem ser lidos depois disso.</li>
  <li><strong>Conferência.</strong> O auditor compara cada papel aceito com o registro digital. Se bater, a apuração pode sair. Se não bater, a apuração fica bloqueada até o administrador registrar, por escrito, o que decidiu. Essa decisão também entra no diário.</li>
  <li><strong>Boletim.</strong> A apuração soma os votos, grava um boletim com um resumo numérico (um hash) e uma assinatura digital. Qualquer alteração posterior no texto do boletim faz a assinatura deixar de bater.</li>
</ol>

<h2>4. O que o sigilo protege</h2>
<p>O programa separa duas perguntas que não podem ser juntadas: “quem votou?” e “em quem votou?”.</p>
<ul>
  <li>A lista de comparecimento guarda a pessoa, a hora, a urna e um protocolo. Não guarda o voto.</li>
  <li>A tabela de votos guarda a escolha e um identificador do voto. Não guarda o nome, a matrícula nem o CPF.</li>
  <li>Não existe ligação de banco entre o voto e a pessoa. Apagar ou editar uma das tabelas para “inventar” essa ligação é bloqueado: essas tabelas não aceitam alteração nem exclusão.</li>
  <li>A hora do voto é arredondada para o bloco da hora (por exemplo, 14:00), para não ordenar as pessoas pela fila.</li>
  <li>O diário de bordo, quando registra “voto aceito”, diz que aquela pessoa votou naquela eleição. Não grava chapa, sim, não, código do papel nem o hash do voto.</li>
  <li>O validador público, se alguém digitar o código de um papel, responde se aquele código existe e se está aceito ou anulado. Não diz quem votou.</li>
</ul>
<p>Isso é de propósito. A organização consegue provar o conjunto dos votos e provar que uma pessoa compareceu. Não consegue provar o voto individual de uma pessoa. Foto do papel na cabine, ou alguém olhando a fila de uma seção muito pequena, continuam sendo cuidados de procedimento, não do programa.</p>

<h2>5. A auditoria, por inteiro</h2>
<p>Auditoria aqui não é uma planilha à parte. São quatro travas que trabalham juntas: um diário que se encadeia, tabelas que não se apagam, uma corrente dos papéis presa na zerésima, e a conferência humana do papel com o computador.</p>

<h3>5.1 O diário de bordo</h3>
<p>Cada fato importante vira uma linha na tabela <em>audit_log</em>. A linha recebe um número de ordem, a data e a hora, quem fez (quando há uma pessoa logada), o perfil dessa pessoa, o nome do fato, e um texto curto do que ocorreu. Também guarda o endereço de rede, quando existe.</p>
<p>Cada linha carrega dois selos:</p>
<ul>
  <li><strong>Selo anterior.</strong> Cópia do selo da linha de cima. A primeira linha usa 64 zeros, porque não há linha anterior.</li>
  <li><strong>Selo atual.</strong> Uma impressão digital (SHA-256) feita em cima do selo anterior mais o texto fixo da própria linha: número, hora, pessoa, perfil, fato, entidade e detalhe.</li>
</ul>
<p>O efeito é o de um caderno costurado. Se alguém mudar uma vírgula numa linha antiga, o selo daquela linha deixa de bater. Se alguém apagar uma linha do meio, o “selo anterior” da linha seguinte aponta para um selo que não existe mais. O auditor não precisa adivinhar onde foi a mexida: a verificação percorre o caderno do começo ao fim e para no primeiro elo quebrado.</p>
<p>Duas gravações ao mesmo tempo não se atravessam. Antes de escrever, o programa pede uma trava exclusiva (um cadeado de número fixo no banco). Só uma linha nasce por vez, sempre depois da anterior.</p>
<p>O texto que entra no selo fica guardado na própria linha, no campo chamado canônico. A verificação recalcula o selo com esse texto. Não depende de remontar a frase depois.</p>

<h3>5.2 O que o diário registra</h3>
<table>
  <tr><th>Fato</th><th>Quando acontece</th></tr>
  <tr><td>SEED</td><td>Carga inicial de dados de instalação, se ela rodar.</td></tr>
  <tr><td>LOGIN e LOGIN_FALHA</td><td>Entrada correta ou tentativa recusada.</td></tr>
  <tr><td>ELEICAO_CRIADA</td><td>Nova eleição cadastrada.</td></tr>
  <tr><td>CANDIDATO_CRIADO, CANDIDATO_ATUALIZADO, CANDIDATOS_REORDENADOS, CANDIDATO_REMOVIDO</td><td>Mudança na lista de candidatos, antes da votação.</td></tr>
  <tr><td>IMPORTACAO_MEMBROS</td><td>Carga da lista de eleitores. O diário guarda a marca do arquivo, não a lista de CPFs.</td></tr>
  <tr><td>USUARIO_CRIADO e USUARIO_ATUALIZADO</td><td>Conta de mesário ou administrador criada, senha trocada ou conta desativada. A senha em si não entra no diário.</td></tr>
  <tr><td>URNA_CADASTRADA, URNA_REMOVIDA, URNA_ABERTA, URNA_LIBERADA</td><td>Cadastro da urna, retirada, abertura na seção e liberação de um eleitor.</td></tr>
  <tr><td>ZERESIMA</td><td>Emissão da zerésima, com o selo dela.</td></tr>
  <tr><td>ELEICAO_ABERTA e ELEICAO_ENCERRADA</td><td>Abertura e fechamento. O encerramento pede de novo a senha do administrador.</td></tr>
  <tr><td>LACRE</td><td>Colocar, romper ou abrir um lacre numerado. O número do lacre fica no detalhe.</td></tr>
  <tr><td>VOTO_ACEITO</td><td>A pessoa confirmou o papel. O detalhe diz só que o membro votou na eleição. Não diz a escolha.</td></tr>
  <tr><td>VOTO_IMPRESSO_ANULADO</td><td>A pessoa rejeitou o papel. O detalhe diz que houve rejeição e quantas tentativas já ocorreram. Não diz a escolha.</td></tr>
  <tr><td>CONCILIACAO</td><td>O auditor conferiu papéis. Fica o resultado (ok ou divergente), o modo e, se houver, a semente do sorteio.</td></tr>
  <tr><td>DECISAO_DIVERGENCIA</td><td>O administrador escreveu o que decidiu sobre uma divergência.</td></tr>
  <tr><td>APURACAO</td><td>Boletim gerado, com o selo numérico do boletim.</td></tr>
</table>
<p>Quem lê esse diário é o perfil auditor, pela tela de auditoria. A leitura não altera o caderno.</p>

<h3>5.3 Como o auditor confere o diário</h3>
<p>Na tela do auditor existe o comando de verificar a cadeia. O programa lê todas as linhas em ordem e faz três testes em cada uma:</p>
<ol>
  <li>O selo anterior da linha é igual ao selo atual da linha de cima (ou aos 64 zeros, na primeira).</li>
  <li>Recalcula a impressão digital com o selo anterior e o texto canônico guardado.</li>
  <li>Compara com o selo atual gravado.</li>
</ol>
<p>Se tudo fecha, a resposta é que a cadeia está íntegra, com a quantidade de registros. Se algo foi alterado, a resposta diz o número da primeira linha com problema e o motivo: “elo anterior quebrado” ou “selo atual não confere”.</p>
<p>Essa verificação pode ser feita em qualquer fase, inclusive com a votação ainda aberta. Ela olha o diário. Não revela votos.</p>

<h3>5.4 Tabelas que não se reescrevem</h3>
<p>O banco recusa atualização e exclusão nestas tabelas. Uma tentativa de mudar ou apagar uma linha é interrompida com a mensagem de que a tabela só recebe inclusão:</p>
<ul>
  <li><strong>audit_log</strong> — o diário de bordo.</li>
  <li><strong>voto</strong> — cada voto contabilizado.</li>
  <li><strong>voto_escolha</strong> — o sim, o não ou o branco de cada candidato naquele voto.</li>
  <li><strong>comparecimento</strong> — quem já votou. Também impede a mesma pessoa de votar duas vezes na mesma eleição.</li>
  <li><strong>voto_impresso</strong> — cada estado do papel. Pendente, aceito e anulado são linhas novas. O programa não edita a linha anterior.</li>
  <li><strong>lacre_urna</strong> — cada ato de lacre. O lacre não é um carimbo que se apaga; é uma sequência de fatos.</li>
</ul>
<p>Uma pessoa com acesso direto ao banco ainda poderia tentar inserir uma linha falsa. A corrente de selos denuncia inserção no meio e alteração do passado, desde que exista uma cópia anterior da corrente (por exemplo, a exportação que o auditor guardar fora do computador da eleição). O programa detecta a quebra. Ele não impede, sozinho, um operador que controle ao mesmo tempo o banco, a chave de assinatura e a urna física.</p>

<h3>5.5 A zerésima</h3>
<p>A zerésima é o marco zero. O programa monta uma lista dos candidatos, cada um com zero sim, zero não e zero branco, e zero papéis. Tira a impressão digital dessa lista e grava o resultado na eleição. O fato ZERESIMA entra no diário com esse selo.</p>
<p>A votação só abre se esse selo existir, se houver ao menos um candidato e se cada urna da eleição estiver aberta e com o mesário presente na tela.</p>

<h3>5.6 A corrente dos papéis</h3>
<p>Além do diário geral, cada urna tem a própria corrente de papéis. Toda vez que um papel nasce (pendente), é aceito ou é anulado, o programa:</p>
<ol>
  <li>Trava aquela urna, para dois votos não gravarem o mesmo elo ao mesmo tempo.</li>
  <li>Pega o selo do último papel daquela urna. Se ainda não houver papel, usa o selo da zerésima.</li>
  <li>Monta um texto fixo: código de validação, marca do voto, resumo da cédula, situação (pendente, aceito ou anulado) e o bloco de hora.</li>
  <li>Calcula o selo novo e grava uma linha nova. A linha velha permanece.</li>
</ol>
<p>Assim, o primeiro papel fica amarrado na zerésima, e cada papel seguinte fica amarrado no anterior. Trocar o conteúdo de um papel no meio da corrente quebra o selo, do mesmo modo que no diário.</p>
<p>O código de validação tem 12 caracteres sorteados. A pessoa precisa digitá-lo para aceitar. Isso amarra o “aceito” ao papel que ela está vendo, e não a outro.</p>

<h3>5.7 O que entra na conta, e o que não entra</h3>
<p>Papel pendente não é voto. Papel anulado não é voto. Só o aceite grava o voto e o comparecimento, na mesma operação do banco. Se a operação falha no meio, nada disso fica pela metade: ou os três registros nascem juntos (voto, escolhas e comparecimento, mais a linha “aceito” do papel), ou nenhum fica valendo.</p>
<p>A mesma pessoa não consegue dois votos. O banco recusa um segundo comparecimento da mesma pessoa na mesma eleição, e o programa segura uma trava com o nome da pessoa durante o aceite.</p>
<p>Enquanto a eleição está aberta, o painel de andamento conta comparecimentos. Não conta votos por candidato. A apuração recusa rodar antes do encerramento.</p>

<h3>5.8 Conferência do papel com o computador</h3>
<p>Depois do encerramento, o auditor confronta a lista. Para cada papel aceito, o computador tem um código e uma assinatura curta do que foi impresso (a cédula em texto estável). O auditor informa os códigos e as assinaturas lidas nos papéis.</p>
<p>No modo completo, os dois lados precisam ser iguais: todo papel aceito no computador tem de aparecer na leitura, com a mesma assinatura, e nenhum código extra pode aparecer só no papel. No modo amostragem, a conferência olha o conjunto sorteado; a semente do sorteio fica registrada no diário, para outra pessoa repetir o mesmo sorteio.</p>
<p>Qualquer diferença gera um relatório de divergência e bloqueia a apuração. O bloqueio só sai se o administrador registrar a decisão. O programa guarda o texto, quem decidiu e quando. Não “conserta” o voto sozinho.</p>
<p>Na apuração, o programa ainda exige três condições ao mesmo tempo: eleição encerrada, nenhuma divergência bloqueando, e uma conciliação com resultado ok. Também confere se a quantidade de papéis aceitos é igual à quantidade de comparecimentos. Se os números divergem, o boletim não sai.</p>

<h3>5.9 O boletim assinado</h3>
<p>O boletim reúne o título da eleição, os totais de cada candidato (sim, não e branco), o comparecimento, a quantidade de papéis aceitos e o resumo por urna. Desse texto sai uma impressão digital. Uma chave privada, guardada fora do código, assina essa impressão. O algoritmo registrado é ECDSA com a curva P-256 e SHA-256.</p>
<p>Quem recebe o boletim pode usar a chave pública, publicada junto com ele, para verificar se aquele texto é o que foi assinado. Mudou um número, a verificação falha.</p>

<h3>5.10 Lacres</h3>
<p>Colocar, romper ou abrir um lacre numerado grava uma linha que não se apaga e um fato no diário, com o número do lacre e quem fez. O lacre físico continua sendo um objeto da seção. O programa registra o ato; não substitui olhar o lacre na urna.</p>

<h3>5.11 O que a auditoria não promete</h3>
<p>O sistema é feito para ser conferível. Não é feito para ser impossível de atacar se várias pessoas com poder máximo combinarem o golpe ao mesmo tempo: quem manda no banco, quem guarda a chave de assinatura, quem troca a urna física e quem monta a lista de eleitores. A defesa, nesse caso, é o procedimento: cópia do diário para fora do computador, lacre visto por mais de uma pessoa, eleitor lendo o próprio papel, e lista de membros conferida pela organização.</p>
<p>O arquivo <em>limpar.sql</em>, reproduzido no anexo, apaga votos, papéis, comparecimento e o próprio diário, e devolve a eleição para a fase de configuração. Ele existe para ensaio. Não faz parte do rito de uma eleição já realizada. Usá-lo depois do voto destrói a corrente que este documento descreve.</p>

<h2>6. As tabelas, em linguagem comum</h2>
<p>O anexo A traz a definição técnica. Aqui, o que cada tabela guarda.</p>
<table>
  <tr><th>Tabela</th><th>Para que serve</th></tr>
  <tr><td>membro</td><td>Pessoas: eleitor, mesário, administrador e auditor. A senha fica embaralhada. O CPF, quando usado, fica como marca irreversível, não como número legível.</td></tr>
  <tr><td>eleicao</td><td>A eleição: título, período, situação (configurada, aberta, encerrada ou apurada) e o selo da zerésima.</td></tr>
  <tr><td>candidato</td><td>Quem está na cédula, o cargo e a ordem. Pode guardar a composição (integrantes).</td></tr>
  <tr><td>chapa</td><td>Estrutura antiga de chapa, ainda presente na criação do banco.</td></tr>
  <tr><td>urna_fisica</td><td>Cada computador de seção: identificador, local e situação.</td></tr>
  <tr><td>lacre_urna</td><td>Histórico de lacres. Só entra linha nova.</td></tr>
  <tr><td>sessao_votacao</td><td>A vez daquela pessoa na urna: liberada, em conferência do papel, ou encerrada. Não guarda a escolha.</td></tr>
  <tr><td>voto_impresso</td><td>Cada papel, em cada estado, com código, marca do voto, cédula, bloco de hora e os dois selos da corrente.</td></tr>
  <tr><td>comparecimento</td><td>Quem votou, quando, em qual urna, com protocolo. Uma vez por pessoa.</td></tr>
  <tr><td>voto</td><td>O voto contabilizado, sem nome de eleitor, com a marca e o bloco de hora.</td></tr>
  <tr><td>voto_escolha</td><td>Para cada voto, a escolha em cada candidato: sim, não ou branco.</td></tr>
  <tr><td>audit_log</td><td>O diário de bordo encadeado.</td></tr>
  <tr><td>boletim_urna</td><td>O resultado publicado, o selo e a assinatura.</td></tr>
  <tr><td>conciliacao e item_conciliacao</td><td>A conferência do auditor e cada código lido no papel.</td></tr>
  <tr><td>relatorio_divergencia</td><td>A lista do que não bateu, e a decisão do administrador, se houver.</td></tr>
  <tr><td>refresh_token</td><td>A credencial renovável de quem está logado. Guarda só a marca do token, e pode ser revogada.</td></tr>
</table>

<h2>7. Onde está cada parte do programa</h2>
<p>O anexo reproduz o texto integral. Este mapa diz onde olhar.</p>
<table>
  <tr><th>Arquivo</th><th>O que contém</th></tr>
  <tr><td>backend/src/audit.ts</td><td>Gravação do diário e a verificação que aponta o primeiro elo quebrado.</td></tr>
  <tr><td>backend/src/crypto.ts</td><td>Impressão digital, código aleatório do papel, selo da zerésima, selo do voto, selo do boletim e assinatura.</td></tr>
  <tr><td>backend/src/urna.service.ts</td><td>As regras: abrir, votar, aceitar, rejeitar, lacres, conciliação e apuração. A corrente dos papéis está na função de encadear.</td></tr>
  <tr><td>backend/src/urna.controller.ts</td><td>As portas de entrada. Cada uma exige o perfil certo.</td></tr>
  <tr><td>backend/db/001_init.sql e 002_votacao_sim_nao.sql</td><td>Criação das tabelas e a trava que impede apagar ou alterar o que já foi escrito.</td></tr>
  <tr><td>frontend/src/app/urna.ts</td><td>A tela em que a pessoa vota e confere o papel.</td></tr>
  <tr><td>frontend/src/app/mesario.ts</td><td>A tela do mesário.</td></tr>
  <tr><td>frontend/src/app/paineis.ts</td><td>Os painéis de administrador e de auditor, inclusive o botão de verificar a cadeia.</td></tr>
  <tr><td>frontend/src/app/impressao/</td><td>O texto que sai na impressora e a assinatura do cupom.</td></tr>
  <tr><td>frontend/src/app/versao.ts</td><td>O número {VERSAO}, o mesmo que aparece no rodapé do menu.</td></tr>
</table>

<h2>8. Como usar o zip</h2>
<p>O arquivo compactado ao lado deste PDF contém os mesmos códigos, em pastas. Serve para arquivar junto da ata. Não é um programa pronto para instalar sozinho: faltam, de propósito, as pastas de bibliotecas baixadas e as chaves da eleição. Quem for reinstalar usa o procedimento de instalação do projeto, com senhas novas.</p>

{"".join(anexos)}

</body>
</html>
"""
    SAIDA.write_text(html, encoding="utf-8")
    print(SAIDA)


if __name__ == "__main__":
    main()
