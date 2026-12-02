# Contratos da API (rascunho inicial)

Atualize este arquivo ANTES de mudar qualquer endpoint. Backend, frontend e QA dependem dele.

## Autenticação
- `POST /auth/login` { matricula, cpf, senha | otp } -> { accessToken, refreshToken, nome, matricula, perfil }
- `POST /auth/login` { login, senha } -> { accessToken, refreshToken, nome, matricula, perfil } somente para `MESARIO`, sem CPF
- `POST /auth/refresh` { refreshToken } -> { accessToken }

## Liberação da urna
- `POST /mesario/eleicoes/{id}/liberar` { cpf } -> { liberada: true }. Só `MESARIO`. Cria o eleitor se o CPF não existir. Não devolve o CPF.
- `GET /urnas/{identificador}/aguardando` -> { liberada: false } ou, uma vez, { liberada: true, accessToken }. Sem CPF.
- `GET /urnas/{identificador}/zeresima` -> { disponivel, eleicaoId, titulo, hash, chapas: [{ numero, nome, votos: 0 }], branco, nulo, papeis }. `disponivel` é verdadeiro só quando ainda não há voto.
- `POST /eleicoes/{id}/voto/iniciar` exige sessão `LIBERADA` por esse mesário.

## Eleição e chapas
- `GET /eleicoes/atual` (autenticado) -> eleição mais recente + chapas
- `GET /eleicoes/{id}/chapas` -> lista de chapas (numero, nome, slogan, fotoUrl)
- `GET /eleicoes/{id}/chapas/{numero}` -> chapa ou 404 (front mostra "VOTO NULO")
- `POST /admin/eleicoes/{id}/chapas` { numero, nome, slogan? }
- `GET /admin/eleicoes/{id}/andamento` -> { status, comparecimento, aptos, abstencao } sem totais de voto

## Fluxo de voto com VVPAT
1. `POST /eleicoes/{id}/voto/iniciar`
   Header: Idempotency-Key. Corpo: { tipo: CHAPA|BRANCO|NULO, numero? }
   -> { votoPendenteId, codigoValidacao, expiraEm, simulador? }
   Efeito: cria `voto_impresso` PENDENTE e manda imprimir. NÃO grava voto nem comparecimento.
2. `POST /eleicoes/{id}/voto/{votoPendenteId}/aceitar`
   -> 200 { protocolo }. Grava voto + comparecimento na mesma transação, marca ACEITO, deposita o papel.
3. `POST /eleicoes/{id}/voto/{votoPendenteId}/rejeitar`
   -> 200 { tentativasRestantes }. Marca ANULADO, registra no audit_log.
4. `GET /eleicoes/{id}/comprovante` -> comprovante de comparecimento (protocolo, data/hora, hash), sem conteúdo do voto.

## Validador público
- `GET /publico/voto-impresso/{codigoValidacao}` -> { existe, tipo, status } sem dados do eleitor.

## Admin
- `POST /admin/eleicoes`
- `POST /admin/membros/importar`
- `POST /admin/eleicoes/{id}/zeresima`
- `POST /admin/eleicoes/{id}/abrir | encerrar | apurar`
- `POST /admin/urnas-fisicas/{id}/lacre` { acao: COLOCAR|ROMPER|ABRIR, numeroLacre }

## Auditoria
- `GET /auditoria/logs`
- `GET /auditoria/verificar-integridade`
- `GET /eleicoes/{id}/boletim`
- `POST /auditoria/conciliacao` { eleicaoId, modo: COMPLETO|AMOSTRAGEM, percentual?, seed?, itens: [{ codigoValidacao, tipo, chapaNumero? }] }
- `GET /auditoria/conciliacao/{id}/relatorio`
- `GET /auditoria/eleicoes/{id}/codigos-aceitos` (somente após encerramento)
- `POST /admin/divergencias/{id}/decisao` { decisao }
