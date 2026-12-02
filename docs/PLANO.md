# Plano de execução

Mantido pelo @orquestrador. Atualize o status ao fim de cada etapa.

| # | Etapa | Responsável | Status | Critério de aceite |
|---|-------|-------------|--------|--------------------|
| 0 | Arquitetura e modelo de ameaças | arquiteto-seguranca | concluída | ARQUITETURA.md e AMEACAS.md aprovados |
| 1 | Estrutura, docker-compose, migrations e triggers append-only | devops + backend | concluída no Postgres local | `docker compose up` sobe tudo; UPDATE/DELETE bloqueados |
| 2 | Auth, RBAC e importação de membros | backend | concluída | login válido só para membro ativo e apto |
| 3 | Eleição, chapas e zerésima | backend | concluída | zerésima com hash reproduzível |
| 4 | Audit log com hash chain e verificador | auditoria | concluída | adulteração detectada no primeiro registro alterado |
| 5 | Módulo VVPAT (impressão, conferência, anulação) | voto-impresso | concluída (simulador) | nenhum voto gravado sem papel ACEITO |
| 6 | Fluxo de voto transacional e comprovante | backend + voto-impresso | concluída | duplo voto impossível, mesmo concorrente |
| 7 | Apuração, BU assinado e conciliação papel x digital | auditoria + voto-impresso | concluída | divergência induzida é detectada |
| 8 | Frontend (urna, conferência, painéis, validador) | frontend-urna | concluída | fluxo completo navegável por teclado |
| 9 | Testes, README e revisão final de segurança | qa-testes + arquiteto-seguranca | parcial | cobertura >= 80% nas regras de negócio |

## Checklist de fim de etapa
- [x] Sigilo: não existe caminho SQL de voto para eleitor
- [x] Um eleitor, um voto (segunda tentativa retorna 409; corrida coberta por UNIQUE)
- [x] Tabelas append-only protegidas por trigger
- [x] Papel e digital com o mesmo hash_voto
- [x] Testes de hash e do controller passando; cobertura de 80% ainda não medida
- [x] CONTRATOS.md atualizado
