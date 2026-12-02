import type { PoolClient } from 'pg';
import { sha256 } from './crypto.js';

export async function registrarAudit(
  c: PoolClient,
  row: {
    atorId?: string | null;
    perfil: string;
    acao: string;
    entidade?: string;
    entidadeId?: string;
    detalhes?: Record<string, unknown>;
    ip?: string | null;
  },
) {
  await c.query('SELECT pg_advisory_xact_lock(841001)');
  const prev = await c.query<{ hash_atual: string }>(
    'SELECT hash_atual FROM audit_log ORDER BY id DESC LIMIT 1',
  );
  const hashAnterior = prev.rows[0]?.hash_atual ?? '0'.repeat(64);
  const id = (await c.query<{ nextval: string }>(`SELECT nextval('audit_log_id_seq') AS nextval`))
    .rows[0].nextval;
  const ts = new Date().toISOString();
  const detalhes = row.detalhes ?? {};
  const canonico = [id, ts, row.atorId ?? '', row.perfil, row.acao, row.entidade ?? '', row.entidadeId ?? '', JSON.stringify(detalhes), row.ip ?? ''].join('|');
  const hashAtual = sha256(`${hashAnterior}|${canonico}`);
  await c.query(
    `INSERT INTO audit_log (id, ts, ator_id, perfil, acao, entidade, entidade_id, detalhes, ip, hash_anterior, hash_atual, canonico)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9,$10,$11,$12)`,
    [
      id,
      ts,
      row.atorId ?? null,
      row.perfil,
      row.acao,
      row.entidade ?? null,
      row.entidadeId ?? null,
      JSON.stringify(detalhes),
      row.ip ?? null,
      hashAnterior,
      hashAtual,
      canonico,
    ],
  );
}

export async function verificarIntegridade(c: PoolClient) {
  const rows = await c.query<{
    id: string;
    hash_anterior: string;
    hash_atual: string;
    canonico: string;
  }>('SELECT id, hash_anterior, hash_atual, canonico FROM audit_log ORDER BY id');
  let anterior = '0'.repeat(64);
  for (const row of rows.rows) {
    if (row.hash_anterior !== anterior) {
      return { integra: false, primeiroId: Number(row.id), motivo: 'elo anterior quebrado' };
    }
    const calculado = sha256(`${row.hash_anterior}|${row.canonico}`);
    if (calculado !== row.hash_atual) {
      return { integra: false, primeiroId: Number(row.id), motivo: 'hash_atual não confere' };
    }
    anterior = row.hash_atual;
  }
  return { integra: true, registros: rows.rows.length };
}
