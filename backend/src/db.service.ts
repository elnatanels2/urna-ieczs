import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import pg from 'pg';
import bcrypt from 'bcryptjs';
import { cpfHash, hashZeresima } from './crypto.js';
import { registrarAudit } from './audit.js';

const { Pool } = pg;
export type DbClient = pg.PoolClient;

const ELEICAO_ID = '11111111-1111-4111-8111-111111111111';
const URNA_ID = '22222222-2222-4222-8222-222222222222';

@Injectable()
export class DbService implements OnModuleInit, OnModuleDestroy {
  pool!: pg.Pool;

  async onModuleInit() {
    const connectionString = process.env.DATABASE_URL ?? 'postgres://urna:urna@localhost:5432/urna';
    this.pool = new Pool({ connectionString });
    const sql = readFileSync(resolve(process.cwd(), 'db/001_init.sql'), 'utf8');
    await this.pool.query(sql);
    const migracao = readFileSync(resolve(process.cwd(), 'db/002_votacao_sim_nao.sql'), 'utf8');
    await this.pool.query(migracao);
    const integrantes = readFileSync(resolve(process.cwd(), 'db/003_integrantes.sql'), 'utf8');
    await this.pool.query(integrantes);
    await this.seed();
    await this.garantirCandidatos();
  }

  async onModuleDestroy() {
    await this.pool.end();
  }

  async tx<T>(fn: (c: DbClient) => Promise<T>, serializable = false): Promise<T> {
    const c = await this.pool.connect();
    try {
      await c.query('BEGIN');
      if (serializable) await c.query('SET TRANSACTION ISOLATION LEVEL SERIALIZABLE');
      const result = await fn(c);
      await c.query('COMMIT');
      return result;
    } catch (error) {
      await c.query('ROLLBACK');
      throw error;
    } finally {
      c.release();
    }
  }

  private async seed() {
    const existing = await this.pool.query('SELECT COUNT(*)::int AS n FROM membro');
    if (existing.rows[0].n > 0) return;

    const pessoas = [
      ['admin', 'Administração', '00000000000', 'admin123', 'ADMIN', false],
      ['mesario', 'Mesário', '00000000001', 'mesario123', 'MESARIO', false],
      ['auditor', 'Auditoria', '00000000002', 'auditor123', 'AUDITOR', false],
      ['1001', 'Ana Souza', '11111111111', 'voto123', 'ELEITOR', true],
      ['1002', 'Bruno Lima', '22222222222', 'voto123', 'ELEITOR', true],
      ['1003', 'Carla Dias', '33333333333', 'voto123', 'ELEITOR', true],
    ] as const;

    const admin = await this.tx(async (c) => {
      let adminId = '';
      for (const [matricula, nome, cpf, senha, perfil, apto] of pessoas) {
        const salt = Buffer.from(`salt-${matricula}`);
        const inserted = await c.query<{ id: string }>(
          `INSERT INTO membro (matricula, nome, cpf_hash, cpf_salt, senha_hash, perfil, ativo, apto_votar)
           VALUES ($1,$2,$3,$4,$5,$6,TRUE,$7) RETURNING id`,
          [matricula, nome, cpfHash(cpf, salt), salt, bcrypt.hashSync(senha, 12), perfil, apto],
        );
        if (perfil === 'ADMIN') adminId = inserted.rows[0].id;
      }
      const titulo = 'Eleição de presbíteros, diáconos e chapas 2026';
      const candidatos = candidatosDemonstracao();
      const hash = hashZeresima({ eleicaoId: ELEICAO_ID, titulo, candidatos });
      await c.query(
        `INSERT INTO eleicao (id, titulo, descricao, status, inicio, fim, fuso, hash_zeresima)
         VALUES ($1,$2,$3,'CONFIGURADA', now() - interval '1 day', now() + interval '7 days', 'America/Sao_Paulo', $4)`,
        [ELEICAO_ID, titulo, 'Demonstração com voto impresso verificável', hash],
      );
      for (const [ordem, candidato] of candidatos.entries()) {
        await c.query(
          `INSERT INTO candidato (id, eleicao_id, nome, cargo, ordem) VALUES ($1,$2,$3,$4,$5)`,
          [candidato.id, ELEICAO_ID, candidato.nome, candidato.cargo, ordem],
        );
      }
      await c.query(
        `INSERT INTO urna_fisica (id, eleicao_id, identificador, local, status)
         VALUES ($1,$2,'SECAO-1','Sede','CADASTRADA')`,
        [URNA_ID, ELEICAO_ID],
      );
      await c.query(
        `INSERT INTO lacre_urna (urna_fisica_id, numero_lacre, acao, ator_id, observacao)
         VALUES ($1,'LACRE-001','COLOCAR',$2,'lacre inicial de demonstração')`,
        [URNA_ID, adminId],
      );
      await registrarAudit(c, {
        atorId: adminId,
        perfil: 'SISTEMA',
        acao: 'SEED',
        entidade: 'eleicao',
        entidadeId: ELEICAO_ID,
        detalhes: { mensagem: 'eleição de demonstração configurada com zerésima' },
      });
      return adminId;
    });
    void admin;
  }

  private async garantirCandidatos() {
    const eleicao = await this.pool.query<{ id: string; titulo: string; status: string }>(
      'SELECT id, titulo, status FROM eleicao WHERE id = $1',
      [ELEICAO_ID],
    );
    if (!eleicao.rows[0]) return;
    const atuais = await this.pool.query<{ n: number }>(
      'SELECT COUNT(*)::int AS n FROM candidato WHERE eleicao_id = $1',
      [ELEICAO_ID],
    );
    if (atuais.rows[0].n > 0) return;
    const candidatos = candidatosDemonstracao();
    for (const [ordem, candidato] of candidatos.entries()) {
      await this.pool.query(
        `INSERT INTO candidato (id, eleicao_id, nome, cargo, ordem) VALUES ($1,$2,$3,$4,$5)
         ON CONFLICT (id) DO NOTHING`,
        [candidato.id, ELEICAO_ID, candidato.nome, candidato.cargo, ordem],
      );
    }
    const votos = await this.pool.query<{ n: number }>('SELECT COUNT(*)::int AS n FROM voto WHERE eleicao_id = $1', [
      ELEICAO_ID,
    ]);
    if (eleicao.rows[0].status === 'CONFIGURADA' && votos.rows[0].n === 0) {
      const hash = hashZeresima({ eleicaoId: ELEICAO_ID, titulo: eleicao.rows[0].titulo, candidatos });
      await this.pool.query('UPDATE eleicao SET hash_zeresima = $2 WHERE id = $1', [ELEICAO_ID, hash]);
    }
  }
}

function candidatosDemonstracao() {
  return [
    { id: 'c1111111-1111-4111-8111-111111111101', nome: 'Ana Ribeiro', cargo: 'PRESBITERO' },
    { id: 'c1111111-1111-4111-8111-111111111102', nome: 'Paulo Mendes', cargo: 'PRESBITERO' },
    { id: 'c1111111-1111-4111-8111-111111111103', nome: 'Lúcia Ferreira', cargo: 'DIACONO' },
    { id: 'c1111111-1111-4111-8111-111111111104', nome: 'Marcos Teixeira', cargo: 'DIACONO' },
    { id: 'c1111111-1111-4111-8111-111111111105', nome: 'Chapa Renovação', cargo: 'CHAPA' },
  ];
}
