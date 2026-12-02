# Arquitetura — Sistema de Votação Eletrônica (VVPAT)

Versão: Etapa 0 (desenho, stack Node + Angular 22). Não é urna oficial TSE nem TSJE. Inspiração conceitual: urna eletrônica brasileira (fluxo de teclado, zerésima, BU, FIM) e voto impresso verificável da urna paraguaia.

## 1. Visão geral e objetivos

Sistema para eleição de chapas entre membros de uma organização (associação, sindicato, cooperativa, grêmio). Um membro autentica, vota uma vez (chapa, branco ou nulo), confere o papel impresso e só então o voto digital é gravado. O papel cai em urna física lacrada. O eleitor recebe comprovante de comparecimento, nunca o papel do voto.

Objetivos de segurança (nessa ordem de prioridade operacional):

| Objetivo | Definição operacional |
|---|---|
| **Sigilo** | Impossível, pelo banco e pelos logs, ligar um `membro` a um `voto`. Papel sem identificação. Comprovante sem conteúdo. |
| **Integridade** | Um eleitor, um voto efetivo. Nenhum voto digital sem papel `ACEITO` com o mesmo `hash_voto`. Tabelas críticas append-only. |
| **Auditabilidade** | Cadeia de hash em `audit_log` e em `voto_impresso`. Zerésima e BU com hash reproduzível. BU assinado. Conciliação papel × digital. |
| **VVPAT** | Conferência pelo eleitor antes da contabilização. Anulação limitada. Validador público sem dados do eleitor. |

Não-objetivos desta versão: certificação TSE/TSJE, HSM, votação 100% remota sem urna física, múltiplas seções federadas, apuração distribuída.

## 2. Stack

| Camada | Tecnologia |
|---|---|
| Backend | Node.js 24 LTS, NestJS, TypeScript strict, Passport JWT / Guards, Prisma + SQL migrations, class-validator |
| Frontend | Angular 22 (última estável: 22.2.x), standalone components, signals; Angular Material ou CSS próprio |
| Banco | PostgreSQL |
| Infra | Docker Compose (API, frontend, PostgreSQL) |
| Impressão | ESC/POS (térmica USB/rede) + `SimuladorAdapter` (PDF/tela) |
| Testes backend | Jest, Supertest, Testcontainers (`@testcontainers/postgresql`) |
| Testes frontend | Jasmine/Jest, Cypress |
| API | OpenAPI 3 / Swagger UI (`@nestjs/swagger`) |

## 3. Diagrama de componentes

```mermaid
flowchart LR
  subgraph clientes["Clientes"]
    URNA["Frontend urna<br/>modo quiosque"]
    ADMINUI["Painel ADMIN"]
    AUDUI["Painel AUDITOR"]
    PUB["Validador público / BU"]
  end

  subgraph api["API NestJS"]
    SEC["Guards JWT + RBAC"]
    VOTO["Módulo voto transacional"]
    VVPAT["Módulo VVPAT"]
    AUD["Auditoria / hash chain"]
    ADM["Admin / eleição / importação"]
    PORT["ImpressoraVotoPort"]
  end

  subgraph hw["Periféricos"]
    ESCPOS["EscPosAdapter"]
    SIM["SimuladorAdapter"]
    PRT["Impressora térmica"]
    FIS["Urna física lacrada"]
  end

  PG[(PostgreSQL)]

  URNA --> SEC
  ADMINUI --> SEC
  AUDUI --> SEC
  PUB --> SEC
  SEC --> VOTO
  SEC --> VVPAT
  SEC --> AUD
  SEC --> ADM
  VOTO --> VVPAT
  VVPAT --> PORT
  PORT --> ESCPOS
  PORT --> SIM
  ESCPOS --> PRT
  PRT -->|"corte / queda"| FIS
  VOTO --> PG
  VVPAT --> PG
  AUD --> PG
  ADM --> PG
```

Um processo de API + um PostgreSQL. A urna opera em modo quiosque (tela cheia, teclado da urna, sem barra de endereço para o eleitor). Painéis admin/auditor podem ser o mesmo SPA com rotas protegidas por perfil.

## 4. Diagrama de sequência — voto com VVPAT

```mermaid
sequenceDiagram
  autonumber
  actor E as Eleitor
  participant F as Frontend urna
  participant A as API
  participant P as ImpressoraVotoPort
  participant DB as PostgreSQL
  participant U as Urna física

  Note over E,F: Mesário libera sessão (fluxo primário)<br/>ou eleitor faz login direto
  E->>F: CONFIRMA (tipo, número?)
  F->>A: POST /voto/iniciar + Idempotency-Key
  A->>DB: BEGIN SERIALIZABLE
  A->>DB: lock comparecimento FOR UPDATE (membro, eleição)
  alt já há comparecimento ou PENDENTE ativo
    A-->>F: 409 / 429
  else
    A->>DB: INSERT voto_impresso PENDENTE (hash chain)
    A->>DB: COMMIT
    A->>P: imprimir(VotoImpressoDTO)
    P-->>A: OK (papel visível)
    A-->>F: votoPendenteId, codigoValidacao, expiraEm (30s)
  end

  F->>E: CONFIRA SEU VOTO IMPRESSO (30s)

  alt ACEITO
    E->>F: Aceitar
    F->>A: POST /voto/{id}/aceitar
    A->>DB: BEGIN SERIALIZABLE
    A->>DB: INSERT voto (sem membro_id, bloco horário)
    A->>DB: INSERT comparecimento UNIQUE(eleicao, membro)
    A->>DB: INSERT voto_impresso ACEITO (mesmo hash_voto)
    A->>DB: audit_log "membro X votou" (sem conteúdo)
    A->>DB: COMMIT
    A->>P: cortarEDepositar()
    P->>U: papel ACEITO cai solto
    A-->>F: protocolo
    F->>E: FIM + comprovante de comparecimento
  else REJEITO ou timeout
    E->>F: Rejeitar / tempo esgotado
    F->>A: POST /voto/{id}/rejeitar
    A->>DB: INSERT voto_impresso ANULADO
    A->>DB: audit_log rejeição
    A->>P: anular()
    P->>U: papel ANULADO (compartimento separado)
    A-->>F: tentativasRestantes
    alt tentativas < N=2
      F->>E: refazer voto
    else
      F->>E: chama mesário
    end
  end
```

Regras duras do fluxo:

- `iniciar` **não** grava `voto` nem `comparecimento`.
- `aceitar` grava `voto` + `comparecimento` na **mesma transação**. Falha de impressora/corte após commit: ver AMEACAS (compensação operacional, não rollback silencioso do voto).
- Falha de impressão em `iniciar`: nenhum registro digital de voto; PENDENTE pode ser anulado; mesário acionado.

## 5. Modelo de dados

Convenções:

- UUIDv7 ou `BIGSERIAL` para PKs de alta escrita; UUIDv4 para códigos de validação não ordenáveis. **Decisão:** PK `UUID` (v7) nas tabelas de negócio; `codigo_validacao` é string CSPRNG (12 caracteres, alfabeto sem ambiguidade).
- `comparecimento` e `voto` **não têm FK entre si**. `voto` **não tem** `membro_id`.
- `audit_log`, `voto`, `comparecimento`, `voto_impresso` são **append-only** (trigger `BEFORE UPDATE OR DELETE` → `RAISE EXCEPTION`).
- Timestamps de voto: apenas bloco horário, nunca instante preciso.

### 5.1 `membro`

| Coluna | Tipo | Notas |
|---|---|---|
| id | UUID PK | |
| matricula | VARCHAR UNIQUE NOT NULL | identificador organizacional |
| nome | VARCHAR NOT NULL | |
| cpf_hash | BYTEA NOT NULL | hash do CPF + salt de aplicação |
| cpf_salt | BYTEA NOT NULL | salt por registro (ou salt global de aplicação documentado; **decisão:** salt por registro) |
| email | VARCHAR | opcional; necessário se OTP e-mail |
| telefone | VARCHAR | opcional; necessário se OTP SMS |
| senha_hash | VARCHAR NOT NULL | BCrypt custo 12 |
| ativo | BOOLEAN NOT NULL | |
| apto_votar | BOOLEAN NOT NULL | |
| data_filiacao | DATE | |
| criado_em | TIMESTAMPTZ | |

Índices: UNIQUE(`matricula`); índice em `cpf_hash` (UNIQUE se a organização garantir CPF único).

### 5.2 `eleicao`

| Coluna | Tipo | Notas |
|---|---|---|
| id | UUID PK | |
| titulo | VARCHAR NOT NULL | |
| descricao | TEXT | |
| status | ENUM | CONFIGURADA, ABERTA, ENCERRADA, APURADA |
| inicio | TIMESTAMPTZ NOT NULL | |
| fim | TIMESTAMPTZ NOT NULL | |
| fuso | VARCHAR NOT NULL | IANA, ex. `America/Sao_Paulo` — base do bloco horário |
| hash_zeresima | VARCHAR | SHA-256 canônico após geração |
| criado_em | TIMESTAMPTZ | |

### 5.3 `chapa`

| Coluna | Tipo | Notas |
|---|---|---|
| id | UUID PK | |
| eleicao_id | UUID FK NOT NULL | |
| numero | INTEGER NOT NULL | |
| nome | VARCHAR NOT NULL | |
| slogan | VARCHAR | |
| foto_url | VARCHAR | |
| integrantes | JSONB | |

UNIQUE(`eleicao_id`, `numero`).

### 5.4 `comparecimento` (QUEM votou)

| Coluna | Tipo | Notas |
|---|---|---|
| id | UUID PK | |
| eleicao_id | UUID FK NOT NULL | |
| membro_id | UUID FK NOT NULL | |
| data_hora | TIMESTAMPTZ NOT NULL | instante real do aceite (comparecimento pode ser preciso) |
| ip | INET | da sessão da urna, não do eleitor doméstico no fluxo presencial |
| user_agent | VARCHAR | |
| protocolo | VARCHAR UNIQUE NOT NULL | comprovante de comparecimento |
| urna_fisica_id | UUID FK | seção/urna usada |
| sessao_id | UUID | sessão liberada pelo mesário, se houver |

**UNIQUE(`eleicao_id`, `membro_id`)** — barreira de duplo voto no banco.

Sem FK para `voto`. Sem `chapa_id`. Sem `hash_voto`.

### 5.5 `voto` (O QUE foi votado)

| Coluna | Tipo | Notas |
|---|---|---|
| id | UUID PK | |
| eleicao_id | UUID FK NOT NULL | |
| chapa_id | UUID FK NULL | NULL se BRANCO ou NULO |
| tipo | ENUM | CHAPA, BRANCO, NULO |
| hash_voto | VARCHAR NOT NULL | SHA-256 do payload canônico do voto (tipo, número/chapa, eleição, código de validação do papel ACEITO) |
| data_hora_arredondada | TIMESTAMP NOT NULL | `yyyy-MM-dd HH:00` no fuso da eleição, **sem** offset de segundos |
| urna_fisica_id | UUID FK | agregação por urna, não por pessoa |

Índice: (`eleicao_id`, `data_hora_arredondada`); (`eleicao_id`, `hash_voto`) UNIQUE.

**Proibido:** `membro_id`, `ip` do eleitor, `user_agent` do eleitor, timestamp com segundos, número sequencial de votação.

### 5.6 `voto_impresso` (cadeia append-only)

Mudança de status = **novo registro**, nunca UPDATE.

| Coluna | Tipo | Notas |
|---|---|---|
| id | UUID PK | |
| eleicao_id | UUID FK NOT NULL | |
| urna_fisica_id | UUID FK | |
| codigo_validacao | VARCHAR NOT NULL | CSPRNG; UNIQUE por eleição |
| hash_voto | VARCHAR NOT NULL | idêntico ao `voto.hash_voto` quando ACEITO |
| tipo | ENUM | CHAPA, BRANCO, NULO |
| chapa_numero | INTEGER NULL | |
| status | ENUM | PENDENTE, ACEITO, ANULADO |
| bloco_horario | TIMESTAMP NOT NULL | mesmo critério do voto (hora) |
| hash_anterior | VARCHAR NOT NULL | da cadeia **desta** `urna_fisica_id` + `eleicao_id` |
| hash_atual | VARCHAR NOT NULL | SHA-256(hash_anterior + payload canônico) |
| criado_em | TIMESTAMPTZ | instante interno; **não** impresso no papel |

UNIQUE(`eleicao_id`, `codigo_validacao`). Índice (`eleicao_id`, `urna_fisica_id`, `id`) para encadear.

Gênese da cadeia: registro sentinela na zerésima (`hash_anterior = 64 zeros` ou hash da zerésima).

Há no máximo um `PENDENTE` ativo por (`eleicao_id`, sessão de votação). O vínculo sessão↔PENDENTE vive em memória/tabela de sessão, **não** em `voto_impresso` (para não gravar `membro_id` ao lado do conteúdo). Tabela auxiliar:

### 5.7 `sessao_votacao` (efêmera)

| Coluna | Tipo | Notas |
|---|---|---|
| id | UUID PK | |
| eleicao_id | UUID NOT NULL | |
| membro_id | UUID NOT NULL | |
| urna_fisica_id | UUID | |
| mesario_id | UUID NULL | quem liberou |
| voto_impresso_pendente_id | UUID NULL | FK lógica, sem conteúdo de voto duplicado aqui |
| tentativas_rejeicao | INTEGER NOT NULL DEFAULT 0 | teto N=2 |
| idempotency_key | VARCHAR | UNIQUE por eleição quando presente |
| expira_em | TIMESTAMPTZ | inatividade + janela de conferência |
| status | ENUM | LIBERADA, EM_CONFERENCIA, ENCERRADA |

Append-only não é obrigatório nesta tabela (sessão pode ser atualizada), mas eventos vão para `audit_log`. Purge após ENCERRADA conforme retenção.

**Não** copiar tipo/chapa para `sessao_votacao`.

### 5.8 `audit_log`

| Coluna | Tipo | Notas |
|---|---|---|
| id | BIGSERIAL PK | ordem total da cadeia global |
| ts | TIMESTAMPTZ NOT NULL | |
| ator_id | UUID NULL | |
| perfil | VARCHAR | ELEITOR, MESARIO, ADMIN, AUDITOR, SISTEMA |
| acao | VARCHAR NOT NULL | |
| entidade | VARCHAR | |
| entidade_id | VARCHAR | |
| detalhes | JSONB | **sem** tipo/chapa/hash_voto |
| ip | INET | |
| hash_anterior | VARCHAR NOT NULL | |
| hash_atual | VARCHAR NOT NULL | SHA-256(hash_anterior + payload canônico) |

Payload canônico (ordem estável de campos, JSON sem espaços extras, UTF-8). Evento de voto aceito: `"membro {id} votou na eleição {id}"` — sem chapa.

### 5.9 `boletim_urna`

| Coluna | Tipo | Notas |
|---|---|---|
| id | UUID PK | |
| eleicao_id | UUID FK NOT NULL | |
| urna_fisica_id | UUID NULL | NULL = consolidado |
| gerado_em | TIMESTAMPTZ NOT NULL | |
| totais | JSONB NOT NULL | chapas, brancos, nulos, comparecimento, abstenção, papéis ACEITO/ANULADO |
| hash | VARCHAR NOT NULL | SHA-256 do JSON canônico de totais + eleição + urna |
| assinatura | BYTEA NOT NULL | ECDSA P-256 sobre o hash |
| algoritmo | VARCHAR NOT NULL | `ECDSA-P256-SHA256` |

### 5.10 `urna_fisica` e `lacre_urna`

| `urna_fisica` | Tipo | Notas |
|---|---|---|
| id | UUID PK | |
| eleicao_id | UUID FK NOT NULL | |
| identificador | VARCHAR NOT NULL | seção / número da urna |
| local | VARCHAR | |
| status | ENUM | CADASTRADA, LACRADA_PRE, EM_USO, LACRADA_POS, ABERTA_AUDITORIA |

UNIQUE(`eleicao_id`, `identificador`).

| `lacre_urna` | Tipo | Notas |
|---|---|---|
| id | UUID PK | |
| urna_fisica_id | UUID FK NOT NULL | |
| numero_lacre | VARCHAR NOT NULL | |
| acao | ENUM | COLOCAR, ROMPER, ABRIR |
| ator_id | UUID NOT NULL | |
| ts | TIMESTAMPTZ NOT NULL | |
| observacao | TEXT | |

Append-only. Espelhar cada linha em `audit_log`.

### 5.11 `conciliacao` e `relatorio_divergencia`

| `conciliacao` | Tipo | Notas |
|---|---|---|
| id | UUID PK | |
| eleicao_id | UUID FK NOT NULL | |
| modo | ENUM | COMPLETO, AMOSTRAGEM |
| percentual | NUMERIC | se amostragem |
| seed | VARCHAR | sorteio verificável; auditado |
| status | ENUM | EM_ANDAMENTO, OK, DIVERGENTE |
| criada_em | TIMESTAMPTZ | |
| auditor_id | UUID | |

| `item_conciliacao` | | papéis lidos |
|---|---|---|
| conciliacao_id | UUID | |
| codigo_validacao | VARCHAR | |
| tipo_lido | ENUM | |
| chapa_numero_lido | INTEGER | |

| `relatorio_divergencia` | | |
|---|---|---|
| id | UUID PK | |
| conciliacao_id | UUID FK | |
| eleicao_id | UUID | |
| codigos | JSONB | códigos envolvidos |
| descricao | TEXT | |
| bloqueia_apuracao | BOOLEAN NOT NULL DEFAULT TRUE | |
| decisao_admin | TEXT | obrigatória para desbloquear |
| decisor_id | UUID | |
| decidido_em | TIMESTAMPTZ | |

Apuração (`APURADA`) **bloqueada** enquanto houver divergência sem decisão auditada.

### 5.12 Relacionamento de sigilo (o que NÃO existe)

```
membro 1──* comparecimento *──1 eleicao
eleicao 1──* voto
eleicao 1──* voto_impresso
voto.hash_voto  ≈  voto_impresso.hash_voto (quando ACEITO)

NÃO EXISTE: voto.membro_id
NÃO EXISTE: FK voto ↔ comparecimento
NÃO EXISTE: audit_log.detalhes.chapa
NÃO EXISTE: papel com matrícula/nome/CPF/hora precisa/sequencial
```

## 6. Decisões de sigilo

1. **Transação única no aceite:** `INSERT voto` + `INSERT comparecimento` + novo `voto_impresso ACEITO` + `audit_log` commitam juntos. Isolamento `SERIALIZABLE` (ou `REPEATABLE READ` + `SELECT … FOR UPDATE` no comparecimento). Se um INSERT falhar, nada persiste.
2. **Bloco horário:** `data_hora_arredondada` e `bloco_horario` = truncar para a hora (`yyyy-MM-dd HH:00`) no `eleicao.fuso`. Comparecimento pode guardar instante real (necessário a comprovação); voto não.
3. **Embaralhamento na apuração:** leitura de `voto` com `ORDER BY hash_voto` (ou `random()` em snapshot de apuração), nunca `ORDER BY id` / `criado_em`. Exportação de votos sem ordem de inserção.
4. **audit_log sem conteúdo:** ação `VOTO_ACEITO` cita membro e eleição; não cita tipo, chapa, `hash_voto`, `codigo_validacao`.
5. **Papel:** nome/número da chapa ou BRANCO/NULO, código aleatório, QR (`hash_voto` + eleição + urna/seção). Sem matrícula, nome, CPF, horário preciso, sequencial. Queda solta (não rolo).
6. **Comprovante de comparecimento:** protocolo, data/hora, hash do comprovante, eleição. Sem chapa.
7. **Validador público:** `{ existe, tipo, status }` — sem eleitor, sem urna se isso reduzir k-anonimato em seções pequenas; **decisão:** devolve tipo e status, não devolve identificador de urna nem bloco horário.
8. **k-anonimato residual:** em seções com poucos votos no mesmo bloco horário, cruzar `comparecimento.data_hora` (hora) com papéis da urna ainda é um risco teórico — mitigado pelo bloco de 1h, queda solta e embaralhamento. Ver AMEACAS.

## 7. Autenticação e RBAC

Perfis: `ELEITOR`, `MESARIO`, `ADMIN`, `AUDITOR`.

| Perfil | Pode | Não pode |
|---|---|---|
| ELEITOR | votar na sessão liberada ou via login direto; emitir comprovante próprio | ver parciais, logs, outros eleitores |
| MESARIO | liberar eleitor, tratar impressora, estouro de tentativas, registrar lacres operacionais | apurar, importar membros, ver conteúdo de voto |
| ADMIN | eleição, chapas, importação, abrir/encerrar, decisão de divergência | votar em nome de outrem sem trilha; ver parciais durante ABERTA |
| AUDITOR | leitura de logs, hashes, BUs, conciliação | mutar cadastros, abrir eleição, decidir divergência |

Fluxos de autenticação:

- **Presencial assistido (primário):** mesário autentica o eleitor (matrícula + conferência visual de documento) e chama `liberar sessão`. A urna não exige senha do eleitor na cabine (evita shoulder-surfing da senha). A sessão é amarrada à urna e expira por inatividade.
- **Login direto (suportado):** `POST /auth/login` com matrícula + CPF + senha **ou** OTP (e-mail/SMS, configurável por eleição/organização). Membro deve estar `ativo` e `apto_votar`.

Tokens:

- Access JWT: **15 minutos**, claims `sub`, `perfil`, `eleicaoId?`, `sessaoId?`, `urnaId?`.
- Refresh: **8 horas** ou fim do expediente, rotacionado, armazenado como hash no banco, revogável.
- Sessão de votação: expira por inatividade (**2 minutos** sem interação) e pela janela de conferência (30s) em `EM_CONFERENCIA`.

Senhas: **BCrypt custo 12** (`bcrypt` no Node). Argon2id (`argon2`) é mais resistente a GPU; nesta versão prioriza-se BCrypt por previsibilidade operacional e paridade com o desenho original. Reavaliar Argon2id se a API for exposta à internet com login direto em massa.

CPF: nunca em claro. `SHA-256(salt_registro || cpf_normalizado)` (apenas dígitos). Comparação em login: recalcular hash. Não usar o CPF como senha.

Proteções de borda: rate limit em `/auth/login` e `/voto/*`; bloqueio temporário após N falhas (ex.: 5 tentativas / 15 min); CORS restrito às origens do SPA; CSRF: SPA com JWT em memória (não cookie) **ou** cookie `SameSite=Strict` + header CSRF se houver cookies; headers CSP, `X-Frame-Options: DENY`, HSTS no TLS; validação `class-validator` nos DTOs; TLS obrigatório no Compose de produção (terminação no proxy).

## 8. Proteção contra duplo voto

Camadas (todas necessárias):

1. **UNIQUE(`eleicao_id`, `membro_id`)** em `comparecimento` — última linha de defesa.
2. **Lock:** transação `SERIALIZABLE` no `iniciar` e no `aceitar`; `SELECT comparecimento … FOR UPDATE` (e lock da sessão) antes de imprimir. Se já existe comparecimento → 409.
3. **Um PENDENTE por sessão:** segundo `iniciar` com PENDENTE vivo retorna o mesmo recurso se a `Idempotency-Key` coincidir; caso contrário 409.
4. **Header `Idempotency-Key`:** UNIQUE(`eleicao_id`, `idempotency_key`) na sessão. Replays do mesmo CONFIRMA não criam dois papéis.
5. Eleição deve estar `ABERTA` e dentro de `[inicio, fim]`.
6. Após `ACEITO`, sessão `ENCERRADA`; refresh da urna não reabre voto.

Teste obrigatório: duas requisições concorrentes de `aceitar` / dois `iniciar` — exatamente um comparecimento e no máximo um `voto`.

## 9. Hash chain

### 9.1 `audit_log`

```
hash_atual = SHA-256( hex(hash_anterior) || "|" || canonical(id, ts, ator_id, perfil, acao, entidade, entidade_id, detalhes, ip) )
```

Gênese: primeira linha com `hash_anterior = 0x00…00` (32 bytes). Verificador `GET /auditoria/verificar-integridade` percorre em ordem de `id` e aponta o **primeiro** elo quebrado.

### 9.2 `voto_impresso`

Cadeia **por** (`eleicao_id`, `urna_fisica_id`), para não misturar seções e para o verificador isolar adulteração.

```
hash_atual = SHA-256( hash_anterior || "|" || canonical(codigo_validacao, hash_voto, tipo, chapa_numero, status, bloco_horario) )
```

Inclusão de `criado_em` no canonical **é evitada** (relógio); o `id` UUID v7 não entra no papel.

### 9.3 `hash_voto`

```
hash_voto = SHA-256( canonical(eleicao_id, urna_fisica_id, tipo, chapa_numero|null, codigo_validacao) )
```

Papel QR e registro digital ACEITO devem coincidir. `codigo_validacao` entra no hash para unicidade sem identificar o eleitor.

## 10. Impressora — porta e adaptadores

```
ImpressoraVotoPort
  imprimir(VotoImpressoDTO) : ResultadoImpressao
  cortarEDepositar() : void
  anular() : void          // carimbo ANULADO + depósito separado
  status() : StatusImpressora  // ONLINE, SEM_PAPEL, PAPEL_PRESO, OFFLINE
```

- `EscPosAdapter`: USB/rede ESC/POS.
- `SimuladorAdapter`: PDF + tela de conferência (dev/testes/Cypress).

Política de falha: se `status() != ONLINE` ou `imprimir` falhar, **não** há voto digital; registra `audit_log`; aciona mesário. Não há retry automático que possa imprimir dois papéis para o mesmo PENDENTE sem nova conferência.

## 11. LGPD

| Princípio | Aplicação |
|---|---|
| Minimização | CPF só como hash; voto sem identificador; validador sem eleitor; logs de voto sem conteúdo |
| Finalidade | Dados de membro para elegibilidade e comprovação de comparecimento, não para perfilar voto |
| Consentimento | Termo na importação/cadastro e na tela de login/liberação: tratamento para a eleição |
| Acesso | ELEITOR vê só o próprio comprovante; AUDITOR vê logs; ADMIN não vê voto↔pessoa |
| Retenção | Após prazo definido pela organização (default sugerido: 2 anos após APURADA, ou conforme estatuto): anonimizar `membro` (nome/email/telefone), manter hashes e totais; sessões efêmeras purgadas em 24h após ENCERRADA |
| Titular | Exportação do próprio comparecimento (sem voto); correção cadastral via ADMIN auditado |
| Segurança | TLS, RBAC, append-only, sem PII no papel |

Base legal típica: execução de estatuto/contrato associativo + consentimento informado. A organização controladora define DPO e avisos; o software expõe ganchos (termo, retenção configurável em `eleicao`).

## 12. Estrutura de diretórios

```
urna-eletronica/
  backend/
    src/
      auth/
      eleicao/
      voto/
      vvpat/
      vvpat/impressora/     # ImpressoraVotoPort, EscPos, Simulador
      auditoria/
      admin/
    prisma/
      schema.prisma
      migrations/           # SQL (triggers append-only inclusos)
    test/
  frontend/                 # Angular 22, application builder
    src/app/urna
    src/app/admin
    src/app/auditor
    src/app/publico
    src/app/core            # auth, interceptors
  docker/
    docker-compose.yml
    api.Dockerfile
    frontend.Dockerfile
    nginx/                  # TLS / SPA
  docs/
    PROMPT-PRINCIPAL.md
    VVPAT.md
    CONTRATOS.md
    PLANO.md
    ARQUITETURA.md
    AMEACAS.md
```

## 13. Relatórios e apuração

- **Zerésima:** gerada em CONFIGURADA, antes de ABERTA. Totais zero (chapas, branco, nulo, papéis). Hash canônico gravado em `eleicao.hash_zeresima` e na cadeia de `voto_impresso` (sentinela). Reproduzível: mesmo input → mesmo hash.
- **Andamento (ADMIN):** comparecimento e abstenção estimada. **Proibido** totalizar `voto` enquanto `ABERTA`.
- **Encerramento:** `ENCERRADA`, bloqueio de `iniciar`/`aceitar`, lacre pós-votação.
- **Conciliação:** obrigatória antes de `APURADA`. Divergência bloqueia.
- **BU:** totais após conciliação OK (ou decisão admin). Hash + assinatura ECDSA P-256. Publicação `{ totais, hash, assinatura }`.
- **Chave de assinatura:** arquivo montado ou variável de ambiente (PEM). Sem HSM nesta versão. Rotação documentada; chave pública no validador do BU.

Leitura para totais: `SELECT tipo, chapa_id, count(*) FROM voto WHERE eleicao_id = ? GROUP BY 1,2` sobre snapshot; aplicação embaralha apenas listagens item a item, não os agregados.

## 14. Decisões técnicas explícitas (defaults)

| Tema | Decisão |
|---|---|
| Runtime backend | Node.js 24 LTS + NestJS + TypeScript. Substitui Java/Spring Boot do rascunho inicial. |
| ORM / migrations | Prisma com migrations SQL (triggers e `SERIALIZABLE` no Postgres, não só no ORM). |
| Hash de senha | BCrypt custo 12 (`bcrypt`). Não Argon2 nesta versão. Trade-off: menos resistência a força bruta offline se o DB vazar; operação simples. |
| Frontend | Angular 22 (22.2.x na época do desenho), standalone + signals. |
| Bloco de horário | Truncar para a hora (`yyyy-MM-dd HH:00`) no fuso da eleição. |
| Rejeições VVPAT | N = 2; na 3ª tentativa (estouro) chama mesário; não grava voto. |
| Conferência | 30 segundos; timeout = rejeição/anulação. |
| Assinatura do BU | ECDSA P-256 + SHA-256. |
| Isolamento | Um processo de API + um PostgreSQL. Urna em modo quiosque. Sem cluster nesta versão (evita relógio/ordem de cadeia distribuída). |
| Fluxo primário | Presencial assistido (mesário libera). Login direto do eleitor suportado. |
| Idempotência | Header `Idempotency-Key` em `POST .../voto/iniciar`. |
| Isolamento SQL | `SERIALIZABLE` no caminho crítico de voto; fallback documentado: `FOR UPDATE` em comparecimento + UNIQUE. |
| JWT | Access 15 min; refresh ~8 h, rotacionado, hash no banco. |
| OTP | Opcional; TOTP/e-mail/SMS fora do núcleo VVPAT; se habilitado, OTP de uso único, 5 min, rate limit. |
| Papel ANULADO | Compartimento separado; entra na conciliação como ANULADO, não soma no BU de votos válidos. |
| Parciais | Endpoint de totais de voto recusa status ≠ ENCERRADA/APURADA. |

## 15. Critérios de aceite de arquitetura (rastreáveis ao plano)

- SQL não permite juntar eleitor ao conteúdo do voto.
- Duplo voto impossível sob concorrência.
- UPDATE/DELETE em tabelas append-only falham no banco.
- Todo `voto` tem `voto_impresso` ACEITO com o mesmo `hash_voto`.
- Zerésima e BU com hash reproduzível; BU verificável com chave pública.
- Conciliação detecta divergência induzida.
- Auditor aponta o primeiro elo adulterado da cadeia.
