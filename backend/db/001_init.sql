CREATE EXTENSION IF NOT EXISTS pgcrypto;

DO $$ BEGIN CREATE TYPE status_eleicao AS ENUM ('CONFIGURADA','ABERTA','ENCERRADA','APURADA');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE tipo_voto AS ENUM ('CHAPA','BRANCO','NULO');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE status_impresso AS ENUM ('PENDENTE','ACEITO','ANULADO');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE perfil_acesso AS ENUM ('ELEITOR','MESARIO','ADMIN','AUDITOR');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE status_sessao AS ENUM ('LIBERADA','EM_CONFERENCIA','ENCERRADA');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE acao_lacre AS ENUM ('COLOCAR','ROMPER','ABRIR');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE status_urna AS ENUM ('CADASTRADA','LACRADA_PRE','EM_USO','LACRADA_POS','ABERTA_AUDITORIA');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE modo_conciliacao AS ENUM ('COMPLETO','AMOSTRAGEM');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE status_conciliacao AS ENUM ('EM_ANDAMENTO','OK','DIVERGENTE');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS membro (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  matricula VARCHAR NOT NULL UNIQUE,
  nome VARCHAR NOT NULL,
  cpf_hash BYTEA NOT NULL,
  cpf_salt BYTEA NOT NULL,
  email VARCHAR,
  telefone VARCHAR,
  senha_hash VARCHAR NOT NULL,
  perfil perfil_acesso NOT NULL,
  ativo BOOLEAN NOT NULL DEFAULT TRUE,
  apto_votar BOOLEAN NOT NULL DEFAULT FALSE,
  data_filiacao DATE,
  criado_em TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS eleicao (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  titulo VARCHAR NOT NULL,
  descricao TEXT,
  status status_eleicao NOT NULL DEFAULT 'CONFIGURADA',
  inicio TIMESTAMPTZ NOT NULL,
  fim TIMESTAMPTZ NOT NULL,
  fuso VARCHAR NOT NULL DEFAULT 'America/Sao_Paulo',
  hash_zeresima VARCHAR,
  criado_em TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS chapa (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  eleicao_id UUID NOT NULL REFERENCES eleicao(id),
  numero INTEGER NOT NULL,
  nome VARCHAR NOT NULL,
  slogan VARCHAR,
  foto_url VARCHAR,
  integrantes JSONB NOT NULL DEFAULT '[]',
  UNIQUE (eleicao_id, numero)
);

CREATE TABLE IF NOT EXISTS urna_fisica (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  eleicao_id UUID NOT NULL REFERENCES eleicao(id),
  identificador VARCHAR NOT NULL,
  local VARCHAR,
  status status_urna NOT NULL DEFAULT 'CADASTRADA',
  UNIQUE (eleicao_id, identificador)
);

CREATE TABLE IF NOT EXISTS lacre_urna (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  urna_fisica_id UUID NOT NULL REFERENCES urna_fisica(id),
  numero_lacre VARCHAR NOT NULL,
  acao acao_lacre NOT NULL,
  ator_id UUID NOT NULL,
  ts TIMESTAMPTZ NOT NULL DEFAULT now(),
  observacao TEXT
);

CREATE TABLE IF NOT EXISTS sessao_votacao (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  eleicao_id UUID NOT NULL,
  membro_id UUID NOT NULL,
  urna_fisica_id UUID,
  mesario_id UUID,
  voto_impresso_pendente_id UUID,
  tentativas_rejeicao INTEGER NOT NULL DEFAULT 0,
  idempotency_key VARCHAR,
  expira_em TIMESTAMPTZ,
  status status_sessao NOT NULL DEFAULT 'LIBERADA',
  UNIQUE (eleicao_id, idempotency_key)
);

CREATE TABLE IF NOT EXISTS voto_impresso (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  eleicao_id UUID NOT NULL REFERENCES eleicao(id),
  urna_fisica_id UUID,
  codigo_validacao VARCHAR NOT NULL,
  hash_voto VARCHAR NOT NULL,
  tipo tipo_voto NOT NULL,
  chapa_numero INTEGER,
  status status_impresso NOT NULL,
  bloco_horario TIMESTAMP NOT NULL,
  hash_anterior VARCHAR NOT NULL,
  hash_atual VARCHAR NOT NULL,
  canonico TEXT NOT NULL,
  criado_em TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (eleicao_id, codigo_validacao, status)
);

CREATE INDEX IF NOT EXISTS voto_impresso_chain_idx
  ON voto_impresso (eleicao_id, urna_fisica_id, criado_em);

CREATE TABLE IF NOT EXISTS comparecimento (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  eleicao_id UUID NOT NULL REFERENCES eleicao(id),
  membro_id UUID NOT NULL REFERENCES membro(id),
  data_hora TIMESTAMPTZ NOT NULL DEFAULT now(),
  ip INET,
  user_agent VARCHAR,
  protocolo VARCHAR NOT NULL UNIQUE,
  urna_fisica_id UUID,
  sessao_id UUID,
  UNIQUE (eleicao_id, membro_id)
);

CREATE TABLE IF NOT EXISTS voto (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  eleicao_id UUID NOT NULL REFERENCES eleicao(id),
  chapa_id UUID REFERENCES chapa(id),
  tipo tipo_voto NOT NULL,
  hash_voto VARCHAR NOT NULL,
  data_hora_arredondada TIMESTAMP NOT NULL,
  urna_fisica_id UUID,
  UNIQUE (eleicao_id, hash_voto)
);

CREATE TABLE IF NOT EXISTS audit_log (
  id BIGINT PRIMARY KEY,
  ts TIMESTAMPTZ NOT NULL,
  ator_id UUID,
  perfil VARCHAR,
  acao VARCHAR NOT NULL,
  entidade VARCHAR,
  entidade_id VARCHAR,
  detalhes JSONB,
  ip INET,
  hash_anterior VARCHAR NOT NULL,
  hash_atual VARCHAR NOT NULL,
  canonico TEXT NOT NULL
);

CREATE SEQUENCE IF NOT EXISTS audit_log_id_seq;
SELECT setval('audit_log_id_seq', GREATEST((SELECT COALESCE(MAX(id), 0) FROM audit_log), 1));

CREATE TABLE IF NOT EXISTS boletim_urna (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  eleicao_id UUID NOT NULL REFERENCES eleicao(id),
  urna_fisica_id UUID,
  gerado_em TIMESTAMPTZ NOT NULL DEFAULT now(),
  totais JSONB NOT NULL,
  hash VARCHAR NOT NULL,
  assinatura TEXT NOT NULL,
  algoritmo VARCHAR NOT NULL DEFAULT 'ECDSA-P256-SHA256'
);

CREATE TABLE IF NOT EXISTS conciliacao (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  eleicao_id UUID NOT NULL REFERENCES eleicao(id),
  modo modo_conciliacao NOT NULL,
  percentual NUMERIC,
  seed VARCHAR,
  status status_conciliacao NOT NULL DEFAULT 'EM_ANDAMENTO',
  criada_em TIMESTAMPTZ NOT NULL DEFAULT now(),
  auditor_id UUID
);

CREATE TABLE IF NOT EXISTS item_conciliacao (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  conciliacao_id UUID NOT NULL REFERENCES conciliacao(id),
  codigo_validacao VARCHAR NOT NULL,
  tipo_lido tipo_voto NOT NULL,
  chapa_numero_lido INTEGER
);

CREATE TABLE IF NOT EXISTS relatorio_divergencia (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  conciliacao_id UUID NOT NULL REFERENCES conciliacao(id),
  eleicao_id UUID NOT NULL,
  codigos JSONB NOT NULL,
  descricao TEXT,
  bloqueia_apuracao BOOLEAN NOT NULL DEFAULT TRUE,
  decisao_admin TEXT,
  decisor_id UUID,
  decidido_em TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS refresh_token (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  membro_id UUID NOT NULL REFERENCES membro(id),
  token_hash VARCHAR NOT NULL UNIQUE,
  expira_em TIMESTAMPTZ NOT NULL,
  revogado BOOLEAN NOT NULL DEFAULT FALSE
);

CREATE OR REPLACE FUNCTION bloquear_mutacao() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'tabela % é append-only', TG_TABLE_NAME;
END;
$$ LANGUAGE plpgsql;

DO $$
DECLARE t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['audit_log','voto','comparecimento','voto_impresso','lacre_urna']
  LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS %I_append_only ON %I', t, t);
    EXECUTE format(
      'CREATE TRIGGER %I_append_only BEFORE UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION bloquear_mutacao()',
      t, t
    );
  END LOOP;
END $$;
