# Sistema de votação eletrônica com voto impresso verificável

Documento de apresentação ao cliente final. Descreve o que o sistema faz, quem usa cada tela, o dia da eleição, a auditoria e a tecnologia que está rodando. Versão do produto: **1.0.5**.

Este sistema serve à eleição interna de uma organização (associação, igreja, cooperativa). Ele **não** é urna oficial do TSE nem do TSJE. A inspiração de uso é a urna brasileira (zerésima, boletim, encerramento) e o voto impresso conferido pelo eleitor antes de cair na urna física.

---

## 1. O que o sistema garante

| Garantia | O que o eleitor e a assembleia veem |
|---|---|
| **Sigilo** | O banco não consegue ligar uma pessoa ao conteúdo do voto. O papel não traz nome, CPF, matrícula nem horário exato. O comprovante que o eleitor leva para casa só prova que ele votou. |
| **Um voto por pessoa** | Depois que o voto é aceito, a mesma pessoa não vota de novo naquela eleição. Duas tentativas ao mesmo tempo resultam em um único voto. |
| **Conferência antes de contar** | O voto digital só é gravado depois que o eleitor confere o papel e digita o código impresso. Se rejeitar, o papel é anulado e o voto não entra na apuração. |
| **Trilha que não se apaga** | Logs, votos, comparecimentos, papéis e lacres não podem ser alterados nem apagados. Qualquer mudança de estado gera um registro novo. |
| **Apuração só depois da conferência** | A eleição só vira resultado oficial depois do encerramento e de uma conciliação entre papel e digital sem divergência em aberto. |

---

## 2. Quem usa o sistema

Há quatro papéis. Cada um entra por uma tela e só vê o que o seu perfil permite.

| Papel | Tela | O que faz |
|---|---|---|
| **Administrador** | `/admin` | Cadastra urnas, candidatos e usuários. Gera a zerésima, abre e encerra a eleição, acompanha o comparecimento e vê a apuração depois do boletim. |
| **Mesário** | `/mesario` | Escolhe a urna e libera o eleitor pelo CPF. A pessoa não precisa estar cadastrada antes: o sistema cria o eleitor na hora, sem devolver o CPF na resposta. |
| **Eleitor** | `/urna/IDENTIFICADOR` | Vota na cabine, depois que o mesário liberou aquela urna. Não faz login com senha na cabine. |
| **Auditor** | `/auditor` | Confere a cadeia de integridade, concilia os papéis com o registro digital e consulta o boletim. Não altera cadastro nem abre a eleição. |
| **Qualquer pessoa** | `/validar` | Informa o código do papel e o sistema responde se aquele voto impresso existe e qual é o conteúdo da cédula, sem dizer quem votou. |

O eleitor **não** entra pela tela de identificação. Se tentar login de eleitor, o sistema avisa que o voto acontece na urna, depois da liberação pelo mesário.

Ambiente de demonstração (trocar antes de uma eleição real):

| Papel | Login | Senha |
|---|---|---|
| Administrador | `admin` | `admin123` |
| Mesário | `mesario` | `mesario123` |
| Auditor | `auditor` | `auditor123` |
| Eleitores de exemplo | matrículas `1001`, `1002`, `1003` | `voto123` |

A urna de demonstração abre em `/urna/SECAO-1`.

---

## 3. O que se vota

Cada eleição tem uma lista de candidatos. Cada candidato tem um cargo:

- **Presbítero**
- **Diácono**
- **Chapa**

Para cada nome, o eleitor marca **SIM**, **NÃO** ou **BRANCO**. A cédula percorre um candidato de cada vez, depois mostra a revisão completa. Só então o eleitor confirma e o papel é gerado.

O administrador cadastra nome, cargo e foto (JPEG, PNG ou WebP, até 2 MB). Enquanto a eleição está **configurada**, candidatos e urnas podem ser incluídos ou removidos. Depois que a eleição abre, esse cadastro fecha.

---

## 4. A vida da eleição

A eleição passa por quatro estados. Não dá para pular etapa.

```text
CONFIGURADA  →  ABERTA  →  ENCERRADA  →  APURADA
   preparo        votação    fim dos votos   resultado oficial
```

### Configurada

1. O administrador cadastra as urnas (identificador e local, por exemplo `SECAO-1` / Sede).
2. Cadastra os candidatos e as fotos.
3. Gera a **zerésima**: um retrato com todos os candidatos em zero (sim, não e branco) e zero papéis. O sistema grava um hash SHA-256 desse retrato. A mesma lista, na mesma eleição, produz sempre o mesmo hash.
4. Cada urna física precisa estar **aberta e com mesário logado**. Sem isso, o sistema recusa abrir a eleição.

### Aberta

- O mesário libera eleitores.
- A urna aceita votos dentro do intervalo de início e fim da eleição.
- O painel de andamento mostra **comparecimento, aptos e abstenção**. Não mostra totais de sim, não ou branco enquanto a eleição está aberta.
- A zerésima na tela da urna só aparece enquanto ainda não existe nenhum voto.

### Encerrada

- O administrador confirma com a própria senha.
- Novos votos são recusados.
- Cada urna pode exibir o **boletim daquela seção** (totais só dos votos depositados nela).
- O auditor passa a ver os códigos dos papéis aceitos, para a conciliação.

### Apurada

A apuração só acontece se todas estas condições forem verdadeiras:

1. A eleição está encerrada.
2. Existe uma conciliação com status **OK**.
3. Não há relatório de divergência ainda bloqueando a apuração.
4. A quantidade de papéis **ACEITO** é igual à quantidade de comparecimentos.

O sistema então soma sim, não e branco por candidato, grava o **boletim de urna**, calcula o hash dos totais e assina esse hash com a chave da eleição. O status passa a **APURADA**. O boletim publicado inclui os totais, o hash, a assinatura e a chave pública, para qualquer um conferir a assinatura depois.

---

## 5. O dia da votação, passo a passo

```text
Mesário escolhe a urna e informa o CPF
        ↓
A urna daquela seção recebe a sessão (uma vez)
        ↓
Eleitor marca SIM / NÃO / BRANCO em cada candidato e confirma
        ↓
O sistema imprime o papel e AINDA NÃO grava o voto
        ↓
Eleitor lê o papel e digita o código (até 5 minutos)
        ↓
   Aceitou                          Rejeitou ou o tempo acabou
        ↓                                    ↓
Voto + comparecimento gravados        Papel ANULADO
juntos. Papel ACEITO.                 Voto digital não entra.
Eleitor recebe só o comprovante.     Pode refazer a cédula.
```

Detalhes que importam na cabine:

1. **Liberação.** O mesário autentica com login e senha, escolhe a urna e informa o CPF (11 dígitos). Se o CPF ainda não existir, o sistema cria o eleitor na hora. Se a pessoa já votou, a liberação é recusada. A urna fica perguntando se há alguém liberado; quando há, recebe o acesso **uma única vez**.
2. **Cédula.** O eleitor percorre os candidatos. Teclado da tela: `1` sim, `2` não, `0` branco, confirma e corrige.
3. **Papel pendente.** Ao confirmar, a API cria um registro de voto impresso com status **PENDENTE** e devolve o código de validação (12 caracteres, sem letras ambíguas como O, I, 0 e 1). O voto contado e o comparecimento **ainda não existem**.
4. **Conferência.** A tela mostra “CONFIRA SEU VOTO IMPRESSO” com as linhas do papel (escolha, nome e cargo) e pede o código. A janela dura **5 minutos**.
5. **Aceite.** O código digitado tem de ser exatamente o do papel. Na mesma transação o sistema grava o voto, cada escolha (sim, não ou branco), o comparecimento e um novo registro de papel com status **ACEITO**. O eleitor recebe um protocolo. Esse comprovante traz protocolo, data e hora e um hash do comprovante. **Não traz o voto.**
6. **Rejeição.** O papel ganha um registro **ANULADO** (carimbo “ANULADO” no simulador). Nada é somado. A sessão volta a ficar liberada para a pessoa refazer.

O eleitor nunca leva o papel do voto. O papel fica na urna. Isso impede que o voto seja mostrado a terceiros em troca de benefício.

Se a mesma confirmação for reenviada com a mesma chave de idempotência e o papel ainda estiver dentro do prazo, o sistema devolve o mesmo papel. Uma segunda confirmação diferente, com papel ainda pendente, é recusada. Assim um clique duplo não imprime dois votos.

---

## 6. Sigilo: o que fica separado de propósito

Há duas informações que nunca se encontram na mesma tabela:

- **Quem votou** — tabela de comparecimento: pessoa, horário real, protocolo, urna, sessão.
- **O que foi votado** — tabela de voto e tabela de escolhas: eleição, candidato, sim/não/branco, hash do voto, hora arredondada.

Não existe coluna de pessoa no voto. Não existe chave ligando o voto ao comparecimento. O log de “voto aceito” registra apenas “este membro votou nesta eleição”. Não registra candidato, escolha, código nem hash do voto.

Outras proteções em uso:

- CPF nunca é gravado em claro. O sistema guarda um hash SHA-256 do CPF com um sal próprio daquela pessoa.
- Senha com bcrypt, custo 12.
- O horário do voto é truncado para a hora cheia no fuso da eleição (`America/Sao_Paulo`), no formato `aaaa-mm-dd HH:00:00`. O comparecimento pode guardar o instante exato, porque o comprovante precisa dele.
- A listagem de códigos aceitos, usada na auditoria, sai ordenada pelo hash do voto, não pela ordem em que as pessoas chegaram.
- O código do papel é aleatório. Não deriva do CPF nem da matrícula.
- O validador público devolve se o código existe, o status (pendente, aceito ou anulado) e o texto da cédula impressa. Não devolve nome, CPF nem protocolo de comparecimento.

---

## 7. Auditoria

A auditoria responde a quatro perguntas, cada uma com um mecanismo próprio.

### 7.1 A trilha foi adulterada?

Toda ação importante entra no `audit_log`: login, falha de login, liberação da urna, zerésima, abertura, encerramento, voto aceito, papel anulado, lacre, conciliação, decisão de divergência e apuração.

Cada linha carrega o hash da linha anterior. O hash atual é SHA-256 de `hash anterior + conteúdo canônico da linha` (identificador, instante, ator, perfil, ação, entidade, detalhes e IP). A primeira linha parte de 64 zeros.

O auditor aperta **Verificar cadeia**. O sistema relê todas as linhas em ordem. Se alguém alterar um detalhe ou trocar um elo, a resposta aponta o **primeiro** registro quebrado e o motivo (`elo anterior quebrado` ou `hash atual não confere`). Se estiver íntegra, informa quantos registros foram conferidos.

O banco recusa `UPDATE` e `DELETE` nessa tabela. A trilha só cresce.

### 7.2 O papel e o digital são o mesmo voto?

Cada urna tem a sua própria cadeia de papéis, separada das outras seções. Cada papel (pendente, aceito ou anulado) é um registro novo. Mudar o status **não** edita o registro antigo.

O hash do voto é SHA-256 de:

```text
eleição | urna | resumo da cédula | código de validação
```

O resumo da cédula lista cada candidato e a escolha, em ordem estável. O papel aceito e o voto digital guardam o **mesmo** hash. O primeiro elo da cadeia da urna usa o hash da zerésima.

### 7.3 Os papéis da urna física batem com o sistema?

Depois do encerramento, o auditor concilia. Há dois modos:

- **Completo:** todo código aceito no sistema precisa aparecer na leitura, com a mesma assinatura impressa (as linhas “SIM — Nome (cargo)”). Código a mais ou texto diferente vira divergência.
- **Amostragem:** o sistema confere só os códigos que o auditor informou. A semente do sorteio fica registrada na trilha.

Se houver divergência, nasce um relatório com os códigos envolvidos e a apuração fica **bloqueada**. Só o administrador desbloqueia, registrando uma decisão por escrito. Essa decisão também entra na trilha. Sem uma conciliação **OK**, a apuração não abre.

No painel atual, **Conciliar papéis** lê os códigos aceitos e envia a conferência completa. **Induzir divergência** altera de propósito o texto do primeiro papel, para mostrar ao cliente que o bloqueio funciona.

### 7.4 O boletim publicado é o que foi apurado?

O boletim guarda os totais em JSON, o hash SHA-256 desses totais e uma assinatura **ECDSA P-256** (algoritmo `ECDSA-P256-SHA256`). A chave pública sai junto na consulta do boletim. Quem tiver o boletim e a chave pública confere a assinatura sem precisar confiar na tela.

A chave privada nasce na primeira execução e fica em arquivo PEM (`data/keys` ou a pasta indicada por `KEY_DIR`). Nesta versão não há cofre de hardware (HSM). A chave deve ser guardada com o mesmo cuidado de um lacre.

### Lacres

Cada urna pode registrar lacre: **colocar**, **romper** ou **abrir**, com o número do lacre e quem fez. O registro é append-only e espelhado na trilha. A demonstração já nasce com o lacre `LACRE-001`.

---

## 8. Funcionalidades por tela

### Administração (`/admin`)

| Aba | Função |
|---|---|
| Urnas | Cadastra e remove seções enquanto a eleição está configurada. |
| Eleição | Mostra situação, comparecimento e aptos. Mostra se cada urna está aberta, fechada, logada e qual mesário está nela. Gera zerésima, abre a eleição e encerra com senha. |
| Candidatos | Inclui nome, cargo e foto. Remove enquanto a eleição está configurada. |
| Apuração | Depois do boletim, mostra comparecimento e o gráfico de sim, não e branco por candidato. |
| Usuários | Lista administradores e mesários. Cria login, troca senha e ativa ou desativa. |

Também existem, na API, importação de membros por CSV, registro de lacre e decisão de divergência.

### Mesário (`/mesario`)

Login próprio. Escolhe a urna cadastrada, informa o CPF e libera. A liberação vai só para a urna escolhida.

### Urna (`/urna/IDENTIFICADOR`)

- Tela de espera até o mesário liberar.
- Zerésima pública da seção (título, hash, candidatos zerados, nome da máquina, IPs e data/hora) enquanto não há voto.
- Cédula candidato a candidato, revisão e confirmação.
- Conferência do papel simulado e digitação do código.
- Fim com comprovante de comparecimento, sem o conteúdo do voto.
- Depois do encerramento, boletim só daquela urna.

Cada computador de seção abre o endereço da máquina que hospeda o sistema, no caminho da sua urna. Exemplo: `http://192.168.0.10:4200/urna/SECAO-1`. O identificador é o mesmo cadastrado pelo administrador e o mesmo que o mesário escolhe.

### Auditoria (`/auditor`)

Verificar cadeia, conciliar papéis, induzir divergência (demonstração) e abrir o boletim.

### Validador (`/validar`)

Consulta pública pelo código impresso. Não exige login.

---

## 9. Como está rodando por baixo

Três processos. O navegador nunca fala com o banco.

```text
Navegador (Angular)
    → API (NestJS, porta 3000)
        → PostgreSQL 16 (porta 5432)
        → arquivos locais: chaves do boletim e fotos
```

Em desenvolvimento, nesta máquina:

- Frontend: `http://127.0.0.1:4200` (Angular). Outros computadores da mesma rede usam o IP que o terminal do Angular mostra.
- API: porta 3000. O Angular encaminha as chamadas `/api` para essa porta.
- Banco: PostgreSQL 16, base `urna`, usuário `urna`.

Com Docker Compose (`docker compose up --build`):

| Serviço | Imagem | Porta publicada | Função |
|---|---|---|---|
| `db` | `postgres:16-alpine` | 5432 | Banco, volume `pgdata` |
| `api` | Node 24 Alpine, build do Nest | 3000 | API. `DATABASE_URL` aponta para `db`. Chaves em `/app/data/keys` |
| `frontend` | build Node 24 e entrega por Nginx 1.27 | 8080 | Site estático |

A API sobe, aplica os scripts SQL (`001_init.sql` e `002_votacao_sim_nao.sql`) e, se o banco estiver vazio, cria a eleição de demonstração, os usuários, os candidatos e a urna `SECAO-1`.

O caminho do voto usa transação com isolamento **SERIALIZABLE** e um cadeado por eleitor (`pg_advisory_xact_lock`), para duas confirmações simultâneas não gerarem dois votos. A cadeia de auditoria e a cadeia de papéis também usam cadeado, para a ordem dos hashes não se cruzar.

A “impressora” desta versão é um **simulador em memória**: ao iniciar o voto, a API monta as linhas do papel e a tela da urna as mostra. Se a variável `IMPRESSORA_STATUS` não for `ONLINE`, o voto nem começa (resposta 503) e nada é gravado. O desenho prevê uma impressora térmica ESC/POS no lugar desse simulador; o contrato da tela de conferência permanece o mesmo.

Login devolve dois tokens JWT:

- Acesso, válido por **15 minutos**, com o identificador da pessoa, o perfil e, na urna, a sessão.
- Atualização, válido por **8 horas**, guardado só como hash. Dá para emitir um acesso novo sem pedir a senha de novo.

Cinco falhas de login da mesma matrícula geram bloqueio temporário (HTTP 429). Senha errada entra na trilha como `LOGIN_FALHA`, sem gravar a senha.

---

## 10. Stack

| Camada | Tecnologia em uso |
|---|---|
| Interface | Angular 22 (componentes standalone e signals), Angular Material, Tailwind CSS 4 |
| Linguagem da interface | TypeScript 6 |
| API | Node.js 24, NestJS 12, TypeScript estrito, ESM |
| HTTP | Express (adaptador do Nest) |
| Banco | PostgreSQL 16, driver `pg` (SQL direto, sem ORM) |
| Autenticação | JWT (`jsonwebtoken`) e bcryptjs custo 12 |
| Criptografia | SHA-256 e ECDSA P-256 (`node:crypto`) |
| Testes da API | Vitest e Supertest |
| Lint da API | oxlint |
| Entrega | Docker Compose, Nginx 1.27 no frontend, Node 24 Alpine na API |
| Impressão nesta versão | Simulador em memória, exibido na tela da urna |

O frontend é uma única aplicação. A rota decide a tela: identificação, mesário, urna, administração, auditoria ou validador.

---

## 11. O que cada tabela guarda

| Tabela | Papel | Pode ser alterada? |
|---|---|---|
| `membro` | Pessoas, perfil, hash do CPF, senha | Sim (cadastro) |
| `eleicao` | Título, status, período, fuso, hash da zerésima | Sim (status) |
| `candidato` | Nome, cargo, ordem, foto | Sim, enquanto configurada |
| `urna_fisica` | Seção e local | Sim, enquanto configurada |
| `sessao_votacao` | Liberação do mesário, tentativa e prazo de conferência. Não guarda a cédula | Sim (é sessão temporária) |
| `voto_impresso` | Cada estado do papel, código, hash e cadeia | Não. Status novo = linha nova |
| `voto` | O voto contado, sem pessoa | Não |
| `voto_escolha` | Sim, não ou branco de cada candidato daquele voto | Não |
| `comparecimento` | Quem votou, protocolo, horário real. Sem a cédula | Não |
| `audit_log` | Trilha encadeada | Não |
| `lacre_urna` | Colocar, romper, abrir | Não |
| `boletim_urna` | Totais, hash e assinatura | Inclusão na apuração |
| `conciliacao` / `item_conciliacao` | Leitura dos papéis | Registro da conferência |
| `relatorio_divergencia` | Códigos divergentes e a decisão do administrador | A decisão preenche o relatório |
| `refresh_token` | Hash do token de atualização | Pode ser revogado |

O gatilho do banco se chama `bloquear_mutacao`. Em `audit_log`, `voto`, `voto_escolha`, `comparecimento`, `voto_impresso` e `lacre_urna`, qualquer atualização ou exclusão falha com a mensagem de que a tabela é append-only.

---

## 12. Roteiro sugerido para a apresentação

1. **Zerésima.** Entrar como administrador, mostrar candidatos em zero e o hash. Abrir a urna e mostrar a mesma zerésima na seção.
2. **Liberar e votar.** No mesário, liberar um CPF na `SECAO-1`. Na urna, marcar sim, não e branco, confirmar e mostrar o papel na tela.
3. **Rejeitar uma vez.** Mostrar que o voto não entrou e que a pessoa pode refazer.
4. **Aceitar.** Digitar o código, mostrar o comprovante sem o conteúdo do voto e o andamento só com comparecimento.
5. **Sigilo.** Explicar, com o desenho da seção 6, que “quem votou” e “o que votou” não se ligam.
6. **Encerrar.** Senha do administrador. Mostrar o boletim da urna.
7. **Auditoria.** Verificar a cadeia (íntegra). Conciliar os papéis (OK). Induzir uma divergência e mostrar o bloqueio. Conciliar de novo em OK.
8. **Apuração.** Mostrar totais, hash e assinatura. Validar um código de papel na tela pública.

---

## 13. Limites desta versão

- Não é certificação eleitoral oficial.
- Uma API e um PostgreSQL. Não há várias seções federadas nem apuração distribuída.
- A impressão real em térmica ESC/POS está prevista no desenho; o que roda hoje é o simulador na tela.
- A chave do boletim é um arquivo PEM, sem HSM.
- Não há votação remota pelo celular. O voto acontece na urna da seção, com o mesário liberando o CPF.
