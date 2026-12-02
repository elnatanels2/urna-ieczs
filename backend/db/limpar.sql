-- Zera a votação e devolve cada eleição para CONFIGURADA, pronta para gerar
-- a zerésima e abrir de novo.
--
-- Mantém: membro (usuários e eleitores), eleição, candidatos, urnas e tokens.
-- Apaga: votos, papéis, comparecimento, sessões, lacres, boletins,
--        conciliação e o log de auditoria (a cadeia recomeça).
--
-- Uso:
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f backend/db/limpar.sql
--   backend/db/limpar.sh

BEGIN;

TRUNCATE TABLE
  relatorio_divergencia,
  item_conciliacao,
  conciliacao,
  boletim_urna,
  voto_escolha,
  voto,
  comparecimento,
  voto_impresso,
  sessao_votacao,
  lacre_urna,
  audit_log
RESTART IDENTITY;

SELECT setval('audit_log_id_seq', 1, false);

UPDATE urna_fisica SET status = 'CADASTRADA';

UPDATE eleicao
SET status = 'CONFIGURADA',
    hash_zeresima = NULL,
    inicio = CASE WHEN now() BETWEEN inicio AND fim THEN inicio ELSE now() END,
    fim = CASE WHEN now() BETWEEN inicio AND fim THEN fim ELSE now() + interval '7 days' END;

COMMIT;

SELECT id, titulo, status, inicio, fim, hash_zeresima IS NOT NULL AS tem_zeresima
FROM eleicao
ORDER BY criado_em;
