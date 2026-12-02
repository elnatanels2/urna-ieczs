DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'voto' AND column_name = 'tipo' AND udt_name = 'tipo_voto'
  ) THEN
    ALTER TABLE voto ALTER COLUMN tipo TYPE TEXT USING tipo::text;
  END IF;
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'voto_impresso' AND column_name = 'tipo' AND udt_name = 'tipo_voto'
  ) THEN
    ALTER TABLE voto_impresso ALTER COLUMN tipo TYPE TEXT USING tipo::text;
  END IF;
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'item_conciliacao' AND column_name = 'tipo_lido' AND udt_name = 'tipo_voto'
  ) THEN
    ALTER TABLE item_conciliacao ALTER COLUMN tipo_lido TYPE TEXT USING tipo_lido::text;
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS candidato (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  eleicao_id UUID NOT NULL REFERENCES eleicao(id),
  nome VARCHAR NOT NULL,
  cargo VARCHAR NOT NULL CHECK (cargo IN ('PRESBITERO', 'DIACONO', 'CHAPA')),
  ordem INTEGER NOT NULL DEFAULT 0,
  foto_url VARCHAR,
  criado_em TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS voto_escolha (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  voto_id UUID NOT NULL REFERENCES voto(id),
  candidato_id UUID NOT NULL REFERENCES candidato(id),
  escolha VARCHAR NOT NULL CHECK (escolha IN ('SIM', 'NAO', 'BRANCO')),
  UNIQUE (voto_id, candidato_id)
);

ALTER TABLE voto_impresso ADD COLUMN IF NOT EXISTS cedula JSONB;
ALTER TABLE item_conciliacao ADD COLUMN IF NOT EXISTS assinatura_lida TEXT;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_trigger WHERE tgname = 'voto_escolha_append_only'
  ) THEN
    CREATE TRIGGER voto_escolha_append_only
      BEFORE UPDATE OR DELETE ON voto_escolha
      FOR EACH ROW EXECUTE FUNCTION bloquear_mutacao();
  END IF;
END $$;
