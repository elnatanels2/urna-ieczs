# Modelo de ameaças — Sistema de Votação Eletrônica (VVPAT)

Método: **STRIDE** (spoofing, tampering, repudiation, information disclosure, denial of service, elevation of privilege). Onde o ativo é dado pessoal ou sigilo do voto, complementar com **LINDDUN** (linkability, identifiability, non-repudiation indesejada, detectability, disclosure of information, unawareness, non-compliance).

Premissa: adversário pode ser eleitor, mesário, admin, auditor, operador de TI, fornecedor da impressora, ou atacante de rede. O software **não** é urna oficial TSE/TSJE. Não há HSM. Chaves ECDSA em arquivo montado ou variável de ambiente.

Legenda de residual: **baixo** (mitigação de desenho suficiente para o escopo associativo), **médio** (requer procedimento + confiança em pessoas), **alto** (limitação consciente desta versão).

---

## Fora de escopo

- Certificação, homologação ou equivalência jurídica com urna TSE ou TSJE.
- Resistência a Estado-nação, TEMPEST, side-channel físico da impressora, ou extração de chave de hardware.
- HSM, assinatura com cartão de juiz eleitoral, biometria TSE.
- Disponibilidade geo-redundante e cadeia de hash distribuída entre nós.
- Votação 100% remota sem urna física (o README menciona recibo como alternativa futura; **não** está neste desenho).
- Garantia de que o binário em produção é o auditado (supply chain): recomenda-se hash da imagem Docker no audit_log de abertura; não implementa SLSA completo.

---

## Hipóteses de abuso (cenários compostos)

1. Admin importa CSV com “laranjas”, vota na cabine com mesário conivente, e tenta apurar ignorando divergência de papéis.
2. Dois `POST /voto/aceitar` em paralelo no mesmo membro (aba duplicada / Cypress mal escrito / cliente buggy).
3. Observador correlaciona ordem de entrada na seção com ordem dos papéis se a impressora entregar em rolo.
4. Eleitor fotografa o papel na janela e vende a foto; ou exige o papel (“compra de voto”).
5. Impressora “oficial” substituída por dispositivo que imprime chapa A e grava digital B.
6. Operador altera linha de `audit_log` no psql e espera que ninguém rode o verificador.
7. JWT de mesário reutilizado após o expediente para liberar eleitores fantasmas.
8. XSS no quiosque injeta `aceitar` automático antes do eleitor ler o papel.
9. Validador público enumerado para montar o mapa completo de códigos e tipos (não quebra sigilo pessoa↔voto, mas antecipa o BU).
10. Lacre fotografado no Instagram; urna física trocada por urna com papéis pré-impressos.

---

## Ameaças

### T1 — Duplo voto / corrida concorrente

| Campo | Conteúdo |
|---|---|
| STRIDE | Elevation / Tampering |
| Ator | Eleitor (duas abas), cliente malicioso, bug do frontend, mesário repetindo liberar |
| Impacto | Um membro, dois votos digitais ou dois papéis ACEITO. Distorce o resultado. |
| Mitigação | UNIQUE(`eleicao_id`,`membro_id`) em `comparecimento`; transação SERIALIZABLE; `SELECT … FOR UPDATE` do comparecimento/sessão **antes** de imprimir; um PENDENTE por sessão; `Idempotency-Key`; eleição ABERTA; sessão ENCERRADA após ACEITO. Teste de concorrência obrigatório. |
| Residual | **Baixo** no banco. **Médio** se o UNIQUE for “esquecido” na migration — o desenho exige o constraint como aceite da etapa 1. Dois papéis PENDENTE órfãos por retry de impressão: mitigar com idempotência + mesário anulando papel extra (não vira voto). |

### T2 — Ligação eleitor ↔ voto (timing, ordem, logs, papel)

| Campo | Conteúdo |
|---|---|
| STRIDE / LINDDUN | Information disclosure / Linkability / Identifiability |
| Ator | DBA, admin, auditor curioso, observador da fila, analista de logs |
| Impacto | Quebra do sigilo: saber em quem o membro votou. |
| Mitigação | Sem FK e sem `membro_id` em `voto`. Transação única não cria chave compartilhável. Timestamp do voto só em bloco de 1 hora. Apuração embaralha (`ORDER BY hash_voto`). `audit_log` de aceite sem tipo/chapa/`hash_voto`/`codigo_validacao`. Papel sem PII, sem hora precisa, sem sequencial. Queda solta (não rolo). Validador público sem urna e sem bloco. `sessao_votacao` não armazena tipo/chapa. IP no comparecimento é o da urna, não identifica chapa. |
| Residual | **Médio.** Seção pequena + poucos votos no mesmo bloco horário + observação da ordem de entrada ainda permite inferência estatística (k-anonimato baixo). DBA com acesso no instante da transação (WAL, `pg_stat_activity`, replicação lógica) pode correlacionar INSERTs simultâneos de `voto` e `comparecimento`. Mitigação residual: papel de DBA restrito, sem replicação lógica para destinos não confiáveis, auditoria de sessão postgres, não emitir logs SQL de parâmetros no caminho de voto. **Não** resolvido por schema. |

### T3 — Adulteração de `audit_log`, `voto`, `comparecimento`, `voto_impresso`

| Campo | Conteúdo |
|---|---|
| STRIDE | Tampering / Repudiation |
| Ator | DBA, admin com psql, backup restaurado seletivamente, ransomware interno |
| Impacto | Apagar votos, inserir votos, reescrever história, esconder importação fraudulenta. |
| Mitigação | Triggers PostgreSQL `BEFORE UPDATE OR DELETE` nas quatro tabelas (+ `lacre_urna`). Hash chain em `audit_log` (global) e `voto_impresso` (por urna). Verificador aponta o primeiro elo. Exportação CSV/JSON com hash do arquivo. Zerésima ancora a cadeia. BU assinado. Conciliação papel × digital. |
| Residual | **Médio.** Quem controla o banco **e** a chave de assinatura **e** a urna física pode reconstruir cadeias e papéis. Trigger não impede `INSERT` forjado (a cadeia quebra ou exige recomputar todos os hashes seguintes — detectável se houver cópia externa da cadeia). Sem HSM, a chave de BU pode assinar boletins falsos. Recomendação operacional: dump periódico da cadeia para mídia do auditor (offline). |

### T4 — Compra de voto via papel

| Campo | Conteúdo |
|---|---|
| STRIDE | Information disclosure / Elevation (coerção) |
| Ator | Comprador de voto, cabalista, o próprio eleitor |
| Impacto | Voto comprovável a terceiro; coerção. |
| Mitigação | Eleitor **não recebe** o papel do voto. Janela transparente; não toca. Corte e queda na urna. Só comprovante de comparecimento (sem chapa). Código de validação no papel **dentro** da urna; validador público após o depósito não prova *quem* votou. N rejeições limitado (2) + mesário — impede “imprimir até sair a chapa combinada e recusar as outras” de forma ilimitada. |
| Residual | **Médio.** Foto da janela (celular na cabine) prova o papel. Mitigação física: proibir celular, mesário na organização da cabine — **fora do software**. Rejeições (N=2) ainda permitem até 2 tentativas de “mostrar” chapas diferentes. Timeout força anulação, não entrega papel. |

### T5 — Impressora maliciosa ou falha (offline, sem papel, preso)

| Campo | Conteúdo |
|---|---|
| STRIDE | Tampering / Denial of service / Information disclosure |
| Ator | Fornecedor, técnico, malware no spooler, desgaste físico |
| Impacto | Voto digital sem papel; papel sem voto; voto impresso ≠ tela; DoS da seção; vazamento serial da impressora. |
| Mitigação | Porta `ImpressoraVotoPort`. `iniciar` só após `status()==ONLINE`. Falha em `imprimir` → não grava voto/comparecimento; audit_log; mesário. Papel PENDENTE visível **antes** do aceite. Eleitor é o verificador humano (VVPAT). `aceitar` só se PENDENTE válido. `hash_voto` no QR = registro. Simulador apenas em perfil `dev`/`test`. Corte/depósito após commit: se `cortarEDepositar` falhar, estado `ACEITO` já existe — mesário registra incidente, **não** apaga o voto; papel preso é tratado como evidência (anular fisicamente se não depositado e reconciliar). Dois papéis: o extra ANULADO na conciliação. |
| Residual | **Médio/alto** para impressora que imprime A e responde OK enquanto a tela mostra A — o eleitor detecta se olhar. Impressora que imprime B quando a tela mostra A: eleitor deve rejeitar. Se o eleitor não olha, VVPAT não ajuda. Firmware malicioso fora de controle. Sem atestação de hardware. |

### T6 — Admin malicioso: parciais ou apuração com divergência

| Campo | Conteúdo |
|---|---|
| STRIDE | Elevation / Tampering / Information disclosure |
| Ator | ADMIN, ou AUDITOR conivente |
| Impacto | Pressão sobre chapas durante a votação (boca de urna interna); homologar resultado divergente do papel. |
| Mitigação | Painel de andamento **só comparecimento**, nunca `COUNT(voto)` com status ABERTA. API de totais recusa ABERTA. Apuração exige ENCERRADA + conciliação OK **ou** `relatorio_divergencia` com decisão textual do ADMIN, `decisor_id`, audit_log. AUDITOR executa conciliação; ADMIN decide; separação de papéis. Sem perfil único “superuser” de aplicação. |
| Residual | **Médio.** ADMIN + DBA + mesário colados contornam o processo. Decisão sobre divergência é política, não matemática: o software obriga o registro, não a correção. Parciais ainda possíveis se alguém consultar SQL cru — RBAC do banco (role da API sem SELECT agregado de voto até ENCERRADA) é recomendação da etapa devops: view `voto` revogada para o papel `app_runtime` enquanto flag da eleição for ABERTA é complexa; aceite mínimo: a API não expõe. Residual de DBA permanece. |

### T7 — Replay de tokens / CSRF / XSS na urna

| Campo | Conteúdo |
|---|---|
| STRIDE | Spoofing / Elevation / Tampering |
| Ator | Script no quiosque, aba maliciosa, rede local, extensão de browser |
| Impacto | Voto no lugar do eleitor; aceite automático do papel; sessão de mesário reutilizada. |
| Mitigação | JWT curto (15 min) em memória (não `localStorage` se possível; se persistir, só refresh hashado). Refresh rotacionado e revogável. Sessão de votação 2 min inatividade; conferência 30s. Quiosque: kiosk mode, sem extensões, CSP estrita (`script-src 'self'`), sem `innerHTML` de dados de chapa sem sanitizar. CORS restrito. CSRF: bearer token não é enviado automaticamente por sites terceiros; se cookie, `SameSite=Strict` + CSRF token. Logout/ENCERRADA revoga. Rate limit. Teclado da urna, não teclado do SO (reduz keyloggers triviais — residual de hardware). |
| Residual | **Médio.** Quiosque comprometido (SO) pisa em todo o modelo. Replay do access token dentro dos 15 min na mesma LAN se TLS ausente — TLS obrigatório. XSS zero-day no Angular: dependabot/CI. |

### T8 — Importação fraudulenta de membros

| Campo | Conteúdo |
|---|---|
| STRIDE | Tampering / Spoofing / Elevation |
| Ator | ADMIN, arquivo CSV trocado, insider na secretaria |
| Impacto | Eleitores fantasmas; exclusão de opositores (`apto_votar=false`). |
| Mitigação | Importação só ADMIN, audit_log com hash SHA-256 do arquivo, contagem inseridos/atualizados/rejeitados, **sem** dump de CPF em claro. Atualizações de `apto_votar` são eventos individuais. Relatório de diferenças vs. importação anterior. AUDITOR lê o log. Login exige `ativo` e `apto_votar`. Fluxo presencial: mesário confere documento — fantasmas digitais falham na porta se o procedimento existir. UNIQUE matrícula e CPF hash. |
| Residual | **Médio/alto** na dimensão organizacional. Software não conhece a verdade do quadro social. Eleição capturada na origem dos dados. Confirmar com a organização: quatro olhos (dois ADMINs) para importar? Nesta versão: um ADMIN + log. |

### T9 — Substituição da urna física / lacre

| Campo | Conteúdo |
|---|---|
| STRIDE | Tampering / Spoofing |
| Ator | Equipe de logística, mesário, terceiro no depósito |
| Impacto | Papéis trocados; conciliação “fecha” com urna falsa; digital intacto e papel forjado alinhado por cúmplice com acesso ao banco. |
| Mitigação | `urna_fisica` + `lacre_urna` append-only (COLOCAR, ROMPER, ABRIR) com ator e timestamp; eco no `audit_log`. Zerésima inclui 0 papéis daquela urna. Conciliação por códigos impressos (CSPRNG) — papéis pré-fabricados **sem** códigos na base falham; papéis com códigos copiados da base exigem vazamento prévio da tabela `voto_impresso`. Abertura de lacre só após ENCERRADA e com perfil autorizado. Identificador da urna no QR (eleição+seção) sem PII. |
| Residual | **Médio.** Lacre numerado é procedimento. Foto do lacre não está no software. Quem vaza `codigo_validacao` antes do depósito permite papéis gêmeos. Restringir SELECT de códigos a papéis já ACEITO/ANULADO e só a AUDITOR após ENCERRADA. |

### T10 — Vazamento via comprovante, validador público, BU

| Campo | Conteúdo |
|---|---|
| STRIDE / LINDDUN | Information disclosure / Detectability |
| Ator | Público, imprensa, chapas, crawler |
| Impacto | Antecipar resultado; ligar protocolo a pessoa; enumerar todos os votos impressos. |
| Mitigação | Comprovante: protocolo + data/hora + hash do comprovante + eleição; **sem** chapa, **sem** `hash_voto`, **sem** código de validação. Validador: `{existe, tipo, status}` por código; sem eleitor, sem urna, sem bloco. Sem listagem pública de códigos. Rate limit e CAPTCHA opcional no validador. BU só após APURADA (pós-conciliação). Hash e assinatura públicos. Totais, não lista de votos. |
| Residual | **Baixo** para sigilo pessoa↔voto. **Médio** para enumeração: código de 12 caracteres com alfabeto ~32 símbolos ≈ 60 bits — não enumerável. Se o alfabeto for curto demais, subir para 16. BU revela o resultado (é o propósito). Comprovante com data/hora precisa + lista de presença pública da assembleia pode mostrar *quando* a pessoa votou, não *em quem*. |

### T11 — Spoofing de eleitor / credencial (login direto)

| Campo | Conteúdo |
|---|---|
| STRIDE | Spoofing |
| Ator | Quem conhece matrícula+CPF+senha; OTP interceptado |
| Impacto | Voto no lugar da vítima (se remoto). Presencial: menor se mesário confere documento. |
| Mitigação | Fluxo primário presencial assistido. Senha BCrypt 12. CPF hash+salt. Rate limit e bloqueio. OTP de uso único 5 min. JWT curto. `ativo`/`apto_votar`. |
| Residual | **Médio** no login direto; **baixo** no presencial com documento. Sem MFA forte nesta versão (OTP é opcional). Vazamento do DB de `senha_hash` permite força bruta offline (trade-off BCrypt vs Argon2). |

### T12 — Negação de serviço na seção

| Campo | Conteúdo |
|---|---|
| STRIDE | Denial of service |
| Ator | Rede, impressora sem papel, flood em `/auth` ou `/voto`, lock SERIALIZABLE em retry storm |
| Impacto | Fila parada; eleitores sem votar até `fim`. |
| Mitigação | Rate limit. Mesário substitui papel/impressora. Status da impressora visível. SERIALIZABLE com retry limitado e idempotência (não duplicar papel). Um processo + um Postgres: capacidade dimensionada para uma seção, não para DDoS internet. Login direto na internet: colocar a API atrás de proxy e não expor admin. |
| Residual | **Médio.** Sem cluster. Queda do Postgres encerra a seção digital até restore. Procedimento: urna para e não “continua no caderno” sem registro — organização decide caderno de reserva (fora do sistema). |

### T13 — Repúdio e não-repúdio indesejado (LINDDUN)

| Campo | Conteúdo |
|---|---|
| LINDDUN | Non-repudiation / Unawareness |
| Ator | Eleitor alega que não votou; organização quer provar o conteúdo |
| Impacto | Contencioso interno. Provar o conteúdo quebraria sigilo. |
| Mitigação | Comparecimento + protocolo comprovam *que* votou. VVPAT + conciliação comprovam *o conjunto* dos votos. Ninguém comprova o voto individual de um membro. Termo de ciência na liberação. |
| Residual | **Baixo** e **desejável**: o sistema não deve permitir que a organização prove o voto de A em B. |

### T14 — LGPD / unawareness / non-compliance

| Campo | Conteúdo |
|---|---|
| LINDDUN | Unawareness / Non-compliance / Disclosure |
| Ator | Controlador (organização), operador (hospedeiro) |
| Impacto | Sanção, vazamento de base de membros (CPF, contato). |
| Mitigação | CPF hasheado; minimização; retenção configurável; termo na importação e na urna; exportação do próprio comparecimento; senha BCrypt; TLS; papéis de acesso. Sem PII no BU/validador/papel de voto. |
| Residual | **Médio.** Email/telefone em claro para OTP. Nome em `membro`. Backup do Postgres é o maior ativo — cifrado em repouso é requisito de implantação (disk/LUKS ou volume cifrado), não do código da Etapa 0. |

### T15 — Elevação de privilégio na API

| Campo | Conteúdo |
|---|---|
| STRIDE | Elevation of privilege |
| Ator | ELEITOR autenticado chamando `/admin/*` ou `/auditoria/*` |
| Impacto | Abertura/encerramento, importação, parciais, decisão de divergência. |
| Mitigação | NestJS Guards + `@Roles()` em cada controller; IDs de eleição na sessão não ampliam perfil. Auditoria de acessos negados. Frontend não é controle de acesso. |
| Residual | **Baixo** se testes de autorização cobrirem todos os endpoints de CONTRATOS.md. |

### T16 — Cadeia de hash e relógio

| Campo | Conteúdo |
|---|---|
| STRIDE | Tampering |
| Ator | Operador que ajusta NTP; inserção fora de ordem |
| Impacto | Disputa sobre “quando”; (não) quebra de cadeia se `ts` entra no canonical |
| Mitigação | Um único processo ordena `audit_log.id` (BIGSERIAL). Canonical inclui `id` + `ts`. Relógio do host sincronizado. Sem cluster nesta versão. `bloco_horario` do voto **não** usa segundos. |
| Residual | **Baixo** no desenho single-node. NTP mentiroso altera `ts` mas a ordem `id` permanece; o verificador usa `id`. |

### T17 — Simulador em produção

| Campo | Conteúdo |
|---|---|
| STRIDE | Tampering / Spoofing |
| Ator | Deploy com profile errado |
| Impacto | “Papéis” só em PDF; conciliação física vazia; falsa segurança VVPAT |
| Mitigação | `EscPosAdapter` default em `prod`; simulador só `dev`/`test`. Falha de boot se `prod` && simulador. Audit_log registra qual adapter na abertura da urna. |
| Residual | **Baixo** se o compose de produção for revisado. |

---

## Matriz resumida

| ID | Ameaça | Residual |
|---|---|---|
| T1 | Duplo voto / corrida | Baixo |
| T2 | Ligação eleitor↔voto | Médio (WAL/DBA/k-anonimato) |
| T3 | Adulteração append-only / chain | Médio (sem HSM / sem cópia externa) |
| T4 | Compra de voto (papel/foto) | Médio (celular na cabine) |
| T5 | Impressora maliciosa/falha | Médio/alto (firmware) |
| T6 | Admin parciais / divergência | Médio |
| T7 | Replay / CSRF / XSS | Médio (quiosque SO) |
| T8 | Importação fraudulenta | Médio/alto (origem dos dados) |
| T9 | Urna física / lacre | Médio |
| T10 | Comprovante / validador / BU | Baixo (sigilo); médio (enumeração se código fraco) |
| T11 | Credencial / login direto | Médio |
| T12 | DoS da seção | Médio |
| T13 | Provar voto individual | Baixo (negado por desenho) |
| T14 | LGPD | Médio (backups, contato em claro) |
| T15 | IDOR / elevação API | Baixo |
| T16 | Relógio / ordem da chain | Baixo (single-node) |
| T17 | Simulador em prod | Baixo |

---

## Controles transversais (checklist de implementação)

1. Triggers append-only + testes que tentam UPDATE/DELETE e falham.
2. UNIQUE comparecimento + teste de concorrência `iniciar`/`aceitar`.
3. Verificador de cadeia; teste que altera um byte e aponta o índice.
4. Nenhum endpoint de totais de voto em ABERTA.
5. Adapter de impressora falha fechado; prod sem simulador.
6. CSP, JWT curto, rate limit, CORS.
7. Hash do arquivo de importação no audit_log.
8. Lacres como eventos, não como campo mutável.
9. Chave ECDSA fora da imagem; permissão 400; não logar PEM.
10. Retenção e termo LGPD configuráveis.

---

## Confiança residual inevitável nesta versão

O sistema é **auditável**, não **inviolável**. Confia-se em: (a) PostgreSQL e SO íntegros; (b) mesário e procedimento de cabine; (c) eleitor olhar o papel; (d) chave de assinatura não exfiltrada; (e) quadro de membros verdadeiro. Quebra simultânea de software + urna física + chave + quadro social não é recuperável por desenho de aplicação.
