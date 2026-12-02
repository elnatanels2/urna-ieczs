# Contexto

Você é um engenheiro de software sênior. Construa um **Sistema de Votação Eletrônica para eleição de chapas entre membros de uma organização** (associação, sindicato, cooperativa, grêmio, etc.), inspirado na **urna eletrônica brasileira** e no **voto impresso verificável da urna paraguaia**. O sistema deve ser seguro, auditável e garantir o **sigilo do voto**.

Este projeto usa múltiplos agentes (veja `.cursor/agents/`). Comece como @orquestrador.

# 1. Objetivo

- Importar/consultar uma **base de membros** (eleitores).
- Cada membro autentica com login e vota **uma única vez** em uma **chapa**, em **branco** ou **nulo**.
- O voto fica registrado de forma **íntegra e auditável**, sem permitir ligar o eleitor ao seu voto.
- Cada voto gera um **comprovante impresso** conferido pelo eleitor antes da confirmação (VVPAT), depositado em urna física.
- Gerar relatórios no estilo urna: **Zerésima**, **Boletim de Urna (BU)** e **comprovante de comparecimento** (comprova que votou, nunca em quem).

# 2. Stack

- Backend: Node.js 24 LTS, NestJS, TypeScript, Passport JWT, Prisma (migrations SQL), class-validator
- Frontend: Angular 22 (standalone components, signals), Angular Material ou CSS próprio
- Banco: PostgreSQL
- Infra: Docker Compose (app, front, db)
- Impressão: ESC/POS (térmica) com simulador para desenvolvimento
- Testes: Jest, Testcontainers (Node), Jasmine/Jest e Cypress no front
- API: OpenAPI/Swagger (`@nestjs/swagger`)

# 3. Perfis de acesso (RBAC)

- **ELEITOR**: vota e emite comprovante de comparecimento.
- **MESARIO**: libera o eleitor (opcional, votação presencial assistida), trata falhas de impressora e estouro de tentativas.
- **ADMIN**: cadastra eleição, chapas, importa membros, abre/encerra votação, registra decisões sobre divergências.
- **AUDITOR**: somente leitura de logs, hashes, relatórios; executa conciliação papel x digital.

# 4. Modelo de dados (mínimo)

- `membro` (id, matricula, nome, cpf_hash, email, telefone, ativo, apto_votar, data_filiacao)
- `eleicao` (id, titulo, descricao, status [CONFIGURADA, ABERTA, ENCERRADA, APURADA], inicio, fim, hash_zeresima)
- `chapa` (id, eleicao_id, numero, nome, slogan, foto_url, integrantes JSON)
- `comparecimento` (id, eleicao_id, membro_id, data_hora, ip, user_agent): registra QUEM votou, UNIQUE(eleicao_id, membro_id)
- `voto` (id, eleicao_id, chapa_id NULL, tipo [CHAPA, BRANCO, NULO], hash_voto, data_hora_arredondada): registra O QUE foi votado, SEM referência ao membro
- `voto_impresso` (veja `docs/VVPAT.md`)
- `audit_log` (id, ts, ator_id, perfil, acao, entidade, entidade_id, detalhes JSON, ip, hash_anterior, hash_atual): encadeado por hash
- `boletim_urna` (id, eleicao_id, gerado_em, totais JSON, hash, assinatura)

## Regras críticas de sigilo
- `comparecimento` e `voto` são gravados na mesma transação, nunca com FK entre eles.
- Sem timestamp preciso no `voto` (arredondar para hora/bloco) e embaralhar a leitura na apuração.
- Não registrar o conteúdo do voto no `audit_log`.

# 5. Autenticação e segurança

- Login por matrícula + CPF + senha ou OTP por e-mail/SMS (configurável). Validar que o membro está `ativo` e `apto_votar`.
- Senhas com Argon2/BCrypt; CPF como hash com salt.
- JWT de curta duração + refresh token; sessão de votação expira por inatividade.
- Rate limiting e bloqueio temporário após tentativas inválidas.
- Proteção contra duplo voto: UNIQUE + lock transacional (SERIALIZABLE ou `SELECT ... FOR UPDATE`) + idempotency key.
- CSRF, CORS restritivo, headers de segurança, validação de entrada, TLS obrigatório.
- Conformidade com LGPD: minimização, consentimento, política de retenção.

# 6. Auditoria

- Todo evento relevante gera linha em `audit_log`: login, falha de login, abertura/encerramento de eleição, importação de membros, edição de chapa, voto aceito (apenas "membro X votou"), voto impresso rejeitado/anulado, falhas de impressora, lacres da urna física, geração de relatórios, acessos de auditor, conciliações.
- Hash chain: `hash_atual = SHA-256(hash_anterior + payload canônico)`.
- Endpoint e tela do auditor para verificar a integridade da cadeia (aponta o primeiro registro adulterado).
- `audit_log`, `voto`, `comparecimento` e `voto_impresso` append-only por trigger no PostgreSQL.
- Exportação CSV/JSON com hash do arquivo.

# 7. Fluxo da eleição

1. **Configuração** (ADMIN): eleição, chapas, importação de membros (CSV/XLSX), cadastro da urna física e lacre.
2. **Zerésima**: relatório com 0 votos em todas as chapas e 0 papéis; registra o hash.
3. **Abertura**: status ABERTA, registrada no audit log.
4. **Votação** (eleitor):
   - Login e confirmação de identidade.
   - Tela da urna: teclado numérico, número da chapa, exibe foto, nome e slogan conforme digita.
   - Botões BRANCO, CORRIGE (vermelho), CONFIRMA (verde). Número inexistente mostra "VOTO NULO" com aviso.
   - Ao CONFIRMAR: imprime o voto, tela "CONFIRA SEU VOTO IMPRESSO", eleitor aceita ou rejeita (detalhes em `docs/VVPAT.md`).
   - Tela final "FIM" (som opcional), papel cai na urna física, retorno ao login.
   - Comprovante de comparecimento (protocolo, data/hora, hash), sem conteúdo do voto.
5. **Encerramento**: status ENCERRADA, bloqueia novos votos, lacre da urna física.
6. **Conciliação**: papel x digital (completa ou por amostragem). Divergência bloqueia a apuração.
7. **Apuração**: gera BU com total por chapa, brancos, nulos, comparecimento, abstenção, hash e assinatura ECDSA/RSA; status APURADA.
8. **Publicação**: página pública com BU, hash e validador do voto impresso.

# 8. Frontend (Angular)

- Layout fiel à urna brasileira: display à esquerda, teclado à direita, botões coloridos.
- Tela de conferência do voto impresso com contagem regressiva.
- Acessível (WCAG), responsivo, modo quiosque em tela cheia.
- Painéis: Admin (andamento com comparecimento, sem parciais), Auditor (logs, hashes, BUs, conciliação).
- Nenhum resultado parcial durante a votação.

# 9. API

Veja `docs/CONTRATOS.md`.

# 10. Etapas (conforme `docs/PLANO.md`)

Trabalhe em etapas, mostrando o plano antes de codar e pedindo confirmação ao final de cada uma.

# 11. Critérios de aceite

- Um membro não vota duas vezes, nem com requisições concorrentes.
- Pelo banco é impossível descobrir em quem um membro votou.
- Alteração manual em `audit_log`, `voto`, `comparecimento` ou `voto_impresso` é bloqueada ou detectada.
- Zerésima e BU possuem hash reproduzível.
- Nenhum voto digital sem papel ACEITO correspondente, com o mesmo `hash_voto`.
- Conciliação detecta divergência induzida.
- Cobertura de testes >= 80% nas regras de negócio.

# 12. Módulo VVPAT

Especificação completa em `docs/VVPAT.md`.

Antes de começar, liste suas suposições e faça no máximo 5 perguntas de esclarecimento.
