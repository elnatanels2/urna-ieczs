import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  GoneException,
  HttpException,
  Injectable,
  NotFoundException,
  StreamableFile,
  UnauthorizedException,
} from '@nestjs/common';
import { createReadStream, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { resolve } from 'node:path';
import { promises as dns } from 'node:dns';
import os from 'node:os';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { registrarAudit, verificarIntegridade } from './audit.js';
import {
  assinar,
  blocoHorario,
  carregarChaves,
  codigoValidacao,
  cpfHash,
  hashBoletim,
  hashVoto,
  hashZeresima,
  protocolo,
  resumoCedula,
  sha256,
} from './crypto.js';
import { DbService, type DbClient } from './db.service.js';

export type Cargo = 'PRESBITERO' | 'DIACONO' | 'CHAPA';
type Escolha = 'SIM' | 'NAO' | 'BRANCO';

export interface Integrante {
  nome: string;
  cargo: string;
  fotoUrl: string | null;
}

export interface CedulaItem {
  candidatoId: string;
  nome: string;
  cargo: Cargo;
  escolha: Escolha;
  integrantes?: { nome: string; cargo: string }[];
}

export interface CandidatoRow {
  id: string;
  nome: string;
  cargo: Cargo;
  ordem: number;
  fotoUrl: string | null;
  integrantes: Integrante[];
}

interface IntegranteEntrada {
  nome?: string;
  cargo?: string;
  fotoBase64?: string;
  fotoUrl?: string | null;
}

const ORDEM_CANDIDATOS = 'ORDER BY ordem, nome';
const CARGOS = new Set<Cargo>(['PRESBITERO', 'DIACONO', 'CHAPA']);
const ESCOLHAS = new Set<Escolha>(['SIM', 'NAO', 'BRANCO']);

const CONFERENCIA_MS = 5 * 60 * 1000;
const PRESENCA_MS = 20_000;
const JWT_SECRET = process.env.JWT_SECRET ?? 'dev-secret-troque';
const URNA_PADRAO = '22222222-2222-4222-8222-222222222222';

export interface UsuarioToken {
  sub: string;
  perfil: 'ELEITOR' | 'MESARIO' | 'ADMIN' | 'AUDITOR';
  nome: string;
  matricula: string;
  sessaoId?: string;
}

interface Impressao {
  codigo: string;
  linhas: string[];
  estado: 'VISIVEL' | 'DEPOSITADO' | 'ANULADO';
}

@Injectable()
export class UrnaService {
  private readonly falhas = new Map<string, { n: number; ate: number }>();
  private readonly impressoes = new Map<string, Impressao>();
  private readonly liberacoes = new Map<string, { token: string; reivindicada: boolean }>();
  private readonly presencas = new Map<
    string,
    { mesarioId: string; nome: string; aberta: boolean; expira: number; etapa: string; indice: number; total: number }
  >();
  private readonly computadores = new Map<string, { hostname: string; ips: string[] }>();
  private readonly chaves = carregarChaves();

  constructor(private readonly db: DbService) {}

  async login(body: { matricula?: string; login?: string; cpf?: string; senha?: string }, ip?: string) {
    const matricula = String(body.login ?? body.matricula ?? '').trim();
    const cpf = String(body.cpf ?? '').replace(/\D/g, '');
    const senha = String(body.senha ?? '');
    const somenteSenha = Boolean(body.login) && !body.cpf;
    this.limitar(matricula);
    const membro = await this.db.pool.query<{
      id: string;
      nome: string;
      matricula: string;
      perfil: UsuarioToken['perfil'];
      senha_hash: string;
      cpf_hash: Buffer;
      cpf_salt: Buffer;
      ativo: boolean;
      apto_votar: boolean;
    }>('SELECT * FROM membro WHERE matricula = $1', [matricula]);
    const row = membro.rows[0];
    const cpfOk = Boolean(row) && Buffer.from(row.cpf_hash).equals(cpfHash(cpf, row.cpf_salt));
    const senhaOk = row && (await bcrypt.compare(senha, row.senha_hash));
    const acessoOk = somenteSenha
      ? Boolean(row && (row.perfil === 'ADMIN' || row.perfil === 'MESARIO' || row.perfil === 'AUDITOR') && senhaOk)
      : Boolean(cpfOk && senhaOk);
    if (!row || !acessoOk) {
      this.registrarFalha(matricula);
      await this.db.tx((c) =>
        registrarAudit(c, {
          perfil: 'SISTEMA',
          acao: 'LOGIN_FALHA',
          entidade: 'membro',
          detalhes: { matricula },
          ip,
        }),
      );
      throw new UnauthorizedException('credenciais inválidas');
    }
    if (!row.ativo || (row.perfil === 'ELEITOR' && !row.apto_votar)) {
      throw new ForbiddenException('membro inativo ou inapto');
    }
    this.falhas.delete(matricula);
    const accessToken = jwt.sign(
      { sub: row.id, perfil: row.perfil, nome: row.nome, matricula: row.matricula },
      JWT_SECRET,
      { expiresIn: '15m' },
    );
    const refreshToken = jwt.sign({ sub: row.id, tipo: 'refresh' }, JWT_SECRET, { expiresIn: '8h' });
    await this.db.pool.query(
      `INSERT INTO refresh_token (membro_id, token_hash, expira_em) VALUES ($1,$2, now() + interval '8 hours')`,
      [row.id, sha256(refreshToken)],
    );
    await this.db.tx((c) =>
      registrarAudit(c, {
        atorId: row.id,
        perfil: row.perfil,
        acao: 'LOGIN',
        entidade: 'membro',
        entidadeId: row.id,
        ip,
      }),
    );
    return { accessToken, refreshToken, nome: row.nome, matricula: row.matricula, perfil: row.perfil };
  }

  async refresh(refreshToken: string) {
    let payload: { sub?: string; tipo?: string };
    try {
      payload = jwt.verify(refreshToken, JWT_SECRET) as { sub?: string; tipo?: string };
    } catch {
      throw new UnauthorizedException('refresh inválido');
    }
    const found = await this.db.pool.query(
      `SELECT membro_id FROM refresh_token WHERE token_hash = $1 AND revogado = FALSE AND expira_em > now()`,
      [sha256(refreshToken)],
    );
    if (!found.rows[0] || payload.tipo !== 'refresh' || !payload.sub) {
      throw new UnauthorizedException('refresh inválido');
    }
    const membro = await this.db.pool.query<{
      id: string;
      perfil: UsuarioToken['perfil'];
      nome: string;
      matricula: string;
    }>('SELECT id, perfil, nome, matricula FROM membro WHERE id = $1', [payload.sub]);
    const row = membro.rows[0];
    const accessToken = jwt.sign(
      { sub: row.id, perfil: row.perfil, nome: row.nome, matricula: row.matricula },
      JWT_SECRET,
      { expiresIn: '15m' },
    );
    return { accessToken };
  }

  async liberar(user: UsuarioToken, eleicaoId: string, cpfInformado: string, identificador: string, ip?: string) {
    const cpf = cpfInformado.replace(/\D/g, '');
    if (cpf.length !== 11) throw new HttpException('CPF inválido', 400);
    if (!identificador.trim()) throw new HttpException('urna obrigatória', 400);
    return this.db.tx(async (c) => {
      const eleicao = await c.query<{ status: string }>('SELECT status FROM eleicao WHERE id = $1', [eleicaoId]);
      if (eleicao.rows[0]?.status !== 'ABERTA') throw new ConflictException('eleição fora do período de votação');
      const eleitores = await c.query<{
        id: string;
        nome: string;
        matricula: string;
        cpf_hash: Buffer;
        cpf_salt: Buffer;
      }>(`SELECT id, nome, matricula, cpf_hash, cpf_salt FROM membro WHERE perfil = 'ELEITOR'`);
      let eleitor = eleitores.rows.find((row) => Buffer.from(row.cpf_hash).equals(cpfHash(cpf, row.cpf_salt)));
      let incluidoNaHora = false;
      if (!eleitor) {
        const matricula = `cpf-${sha256(cpf).slice(0, 16)}`;
        const salt = Buffer.from(`salt-${matricula}`);
        const criado = await c.query<{ id: string; nome: string; matricula: string }>(
          `INSERT INTO membro (matricula, nome, cpf_hash, cpf_salt, senha_hash, perfil, ativo, apto_votar)
           VALUES ($1,'Eleitor',$2,$3,$4,'ELEITOR',TRUE,TRUE) RETURNING id, nome, matricula`,
          [matricula, cpfHash(cpf, salt), salt, bcrypt.hashSync(sha256(matricula), 12)],
        );
        eleitor = { ...criado.rows[0], cpf_hash: cpfHash(cpf, salt), cpf_salt: salt };
        incluidoNaHora = true;
      }
      const jaVotou = await c.query('SELECT 1 FROM comparecimento WHERE eleicao_id = $1 AND membro_id = $2', [
        eleicaoId,
        eleitor.id,
      ]);
      if (jaVotou.rows[0]) throw new ConflictException('eleitor já votou');
      const aberta = await c.query<{ id: string; status: string; tentativas_rejeicao: number }>(
        `SELECT id, status, tentativas_rejeicao FROM sessao_votacao
         WHERE eleicao_id = $1 AND membro_id = $2 AND status <> 'ENCERRADA' ORDER BY id DESC LIMIT 1`,
        [eleicaoId, eleitor.id],
      );
      const urna = await c.query<{ id: string }>(
        `SELECT id FROM urna_fisica WHERE eleicao_id = $1 AND identificador = $2`,
        [eleicaoId, identificador],
      );
      if (!urna.rows[0]) throw new NotFoundException('urna não encontrada');
      const urnaId = urna.rows[0].id;
      let sessaoId = aberta.rows[0]?.status === 'LIBERADA' ? aberta.rows[0].id : '';
      if (!sessaoId) {
        if (aberta.rows[0]?.status === 'EM_CONFERENCIA') {
          throw new ConflictException('eleitor já está votando');
        }
        const criada = await c.query<{ id: string }>(
          `INSERT INTO sessao_votacao (eleicao_id, membro_id, urna_fisica_id, mesario_id, status)
           VALUES ($1,$2,$3,$4,'LIBERADA') RETURNING id`,
          [eleicaoId, eleitor.id, urnaId, user.sub],
        );
        sessaoId = criada.rows[0].id;
      } else {
        await c.query('UPDATE sessao_votacao SET urna_fisica_id = $2, mesario_id = $3 WHERE id = $1', [
          sessaoId,
          urnaId,
          user.sub,
        ]);
      }
      const accessToken = jwt.sign(
        { sub: eleitor.id, perfil: 'ELEITOR', nome: eleitor.nome, matricula: eleitor.matricula, sessaoId },
        JWT_SECRET,
        { expiresIn: '15m' },
      );
      this.liberacoes.set(identificador, { token: accessToken, reivindicada: false });
      await registrarAudit(c, {
        atorId: user.sub,
        perfil: user.perfil,
        acao: 'URNA_LIBERADA',
        entidade: 'sessao_votacao',
        entidadeId: sessaoId,
        detalhes: { eleicaoId, incluidoNaHora },
        ip,
      });
      return { liberada: true };
    });
  }

  async aguardando(identificador: string) {
    const urna = await this.db.pool.query<{ eleicao_id: string }>(
      'SELECT eleicao_id FROM urna_fisica WHERE identificador = $1',
      [identificador],
    );
    if (!urna.rows[0]) throw new NotFoundException('urna não encontrada');
    const eleicao = await this.db.pool.query<{ status: string; inicio: Date; fim: Date }>(
      'SELECT status, inicio, fim FROM eleicao WHERE id = $1',
      [urna.rows[0].eleicao_id],
    );
    const agora = new Date();
    const atual = eleicao.rows[0];
    const aberta = Boolean(
      atual && atual.status === 'ABERTA' && agora >= new Date(atual.inicio) && agora <= new Date(atual.fim),
    );
    const status = atual?.status ?? '';
    if (!aberta) return { aberta: false, liberada: false, status };
    const pendente = this.liberacoes.get(identificador);
    if (!pendente || pendente.reivindicada) return { aberta: true, liberada: false, status };
    pendente.reivindicada = true;
    return { aberta: true, liberada: true, accessToken: pendente.token, status };
  }

  async zeresimaPublica(identificador: string, ip?: string, computador?: string) {
    const urna = await this.db.pool.query<{ id: string; eleicao_id: string }>(
      'SELECT id, eleicao_id FROM urna_fisica WHERE identificador = $1',
      [identificador],
    );
    if (!urna.rows[0]) throw new NotFoundException('urna não encontrada');
    const eleicaoId = urna.rows[0].eleicao_id;
    const eleicao = await this.db.pool.query<{ titulo: string; hash_zeresima: string | null; status: string }>(
      'SELECT titulo, hash_zeresima, status FROM eleicao WHERE id = $1',
      [eleicaoId],
    );
    const urnas = await this.resumoUrnas(eleicaoId);
    const desta = urnas.find((item) => item.identificador === identificador);
    const candidatos = await this.listarCandidatos(eleicaoId);
    const terminal = this.computadores.get(urna.rows[0].id) ?? (await this.terminal(ip, computador));
    return {
      disponivel: urnas.every((item) => item.votos === 0),
      eleicaoId,
      titulo: eleicao.rows[0].titulo,
      identificador,
      hostname: terminal.hostname,
      ips: terminal.ips,
      dataHora: this.dataHora(),
      status: eleicao.rows[0].status,
      hash: eleicao.rows[0].hash_zeresima,
      candidatos: candidatos.map((candidato) => ({ ...candidato, sim: 0, nao: 0, branco: 0 })),
      papeis: 0,
      votos: desta?.votos ?? 0,
      urnas: urnas.map((item) => ({
        identificador: item.identificador,
        local: item.local,
        votos: item.votos,
      })),
    };
  }

  async listarUrnas() {
    const eleicao = await this.db.pool.query<{ id: string }>(
      'SELECT id FROM eleicao ORDER BY criado_em DESC LIMIT 1',
    );
    if (!eleicao.rows[0]) throw new NotFoundException('sem eleição');
    return this.listarUrnasDaEleicao(eleicao.rows[0].id);
  }

  async listarUrnasDaEleicao(eleicaoId: string) {
    const urnas = await this.resumoUrnas(eleicaoId);
    return urnas.map((urna) => {
      const presenca = this.presencaViva(urna.id);
      return {
        id: urna.id,
        identificador: urna.identificador,
        local: urna.local,
        status: urna.status,
        votos: urna.votos,
        candidatos: urna.candidatos,
        logada: Boolean(presenca),
        aberta: Boolean(presenca?.aberta),
        mesario: presenca?.nome ?? null,
        etapa: presenca?.etapa ?? null,
        indice: presenca?.indice ?? 0,
        total: presenca?.total ?? 0,
      };
    });
  }

  async criarUrna(user: UsuarioToken, eleicaoId: string, body: { identificador?: string; local?: string }) {
    const identificador = body.identificador?.trim() ?? '';
    if (!identificador) throw new HttpException('identificador obrigatório', 400);
    try {
      return await this.db.tx(async (c) => {
        const eleicao = await c.query<{ status: string }>('SELECT status FROM eleicao WHERE id = $1', [eleicaoId]);
        if (!eleicao.rows[0]) throw new NotFoundException();
        if (eleicao.rows[0].status !== 'CONFIGURADA') {
          throw new ConflictException('cadastro só com a eleição configurada');
        }
        const criada = await c.query<{ id: string; identificador: string; local: string | null; status: string }>(
          `INSERT INTO urna_fisica (eleicao_id, identificador, local)
           VALUES ($1,$2,$3) RETURNING id, identificador, local, status`,
          [eleicaoId, identificador, body.local?.trim() || null],
        );
        await registrarAudit(c, {
          atorId: user.sub,
          perfil: user.perfil,
          acao: 'URNA_CADASTRADA',
          entidade: 'urna_fisica',
          entidadeId: criada.rows[0].id,
          detalhes: { identificador, eleicaoId },
        });
        return criada.rows[0];
      });
    } catch (error) {
      if (this.codigoPg(error) === '23505') throw new ConflictException('urna já cadastrada');
      throw error;
    }
  }

  async removerUrna(user: UsuarioToken, eleicaoId: string, urnaId: string) {
    try {
      return await this.db.tx(async (c) => {
        const eleicao = await c.query<{ status: string }>('SELECT status FROM eleicao WHERE id = $1', [eleicaoId]);
        if (!eleicao.rows[0]) throw new NotFoundException();
        if (eleicao.rows[0].status !== 'CONFIGURADA') {
          throw new ConflictException('remoção só com a eleição configurada');
        }
        const removida = await c.query<{ id: string }>(
          'DELETE FROM urna_fisica WHERE id = $1 AND eleicao_id = $2 RETURNING id',
          [urnaId, eleicaoId],
        );
        if (!removida.rows[0]) throw new NotFoundException('urna não encontrada');
        this.presencas.delete(urnaId);
        await registrarAudit(c, {
          atorId: user.sub,
          perfil: user.perfil,
          acao: 'URNA_REMOVIDA',
          entidade: 'urna_fisica',
          entidadeId: urnaId,
          detalhes: { eleicaoId },
        });
        return { removida: true };
      });
    } catch (error) {
      if (this.codigoPg(error) === '23503') throw new ConflictException('urna com lacre não pode ser removida');
      throw error;
    }
  }

  async presenca(
    user: UsuarioToken,
    identificador: string,
    body?: { etapa?: string; indice?: number; total?: number },
  ) {
    const urna = await this.buscarUrna(identificador);
    const atual = this.presencaViva(urna.id);
    const aberta = Boolean(atual?.mesarioId === user.sub && atual.aberta);
    this.presencas.set(urna.id, {
      mesarioId: user.sub,
      nome: user.nome,
      aberta,
      expira: Date.now() + PRESENCA_MS,
      etapa: this.etapaValida(body?.etapa) ?? atual?.etapa ?? 'espera',
      indice: this.inteiro(body?.indice, atual?.indice ?? 0),
      total: this.inteiro(body?.total, atual?.total ?? 0),
    });
    return { logada: true, aberta };
  }

  async abrirUrna(user: UsuarioToken, identificador: string, ip?: string, computador?: string) {
    const urna = await this.buscarUrna(identificador);
    const atual = this.presencaViva(urna.id);
    this.computadores.set(urna.id, await this.terminal(ip, computador));
    this.presencas.set(urna.id, {
      mesarioId: user.sub,
      nome: user.nome,
      aberta: true,
      expira: Date.now() + PRESENCA_MS,
      etapa: atual?.etapa ?? 'espera',
      indice: atual?.indice ?? 0,
      total: atual?.total ?? 0,
    });
    if (urna.status === 'CADASTRADA' || urna.status === 'LACRADA_PRE') {
      await this.db.pool.query(`UPDATE urna_fisica SET status = 'EM_USO' WHERE id = $1`, [urna.id]);
    }
    await this.db.tx((c) =>
      registrarAudit(c, {
        atorId: user.sub,
        perfil: user.perfil,
        acao: 'URNA_ABERTA',
        entidade: 'urna_fisica',
        entidadeId: urna.id,
        detalhes: { identificador },
      }),
    );
    return { logada: true, aberta: true };
  }

  verificarToken(header?: string): UsuarioToken {
    const token = header?.replace(/^Bearer /, '');
    if (!token) throw new UnauthorizedException();
    try {
      return jwt.verify(token, JWT_SECRET) as UsuarioToken;
    } catch {
      throw new UnauthorizedException();
    }
  }

  async atual() {
    const eleicao = await this.db.pool.query(
      `SELECT id, titulo, descricao, status, inicio, fim, hash_zeresima FROM eleicao ORDER BY criado_em DESC LIMIT 1`,
    );
    if (!eleicao.rows[0]) throw new NotFoundException('sem eleição');
    const candidatos = await this.listarCandidatos(eleicao.rows[0].id);
    return { ...eleicao.rows[0], candidatos };
  }

  async chapas(eleicaoId: string) {
    const rows = await this.db.pool.query(
      `SELECT numero, nome, slogan, foto_url AS "fotoUrl" FROM chapa WHERE eleicao_id = $1 ORDER BY numero`,
      [eleicaoId],
    );
    return rows.rows;
  }

  async chapa(eleicaoId: string, numero: number) {
    const rows = await this.db.pool.query(
      `SELECT numero, nome, slogan, foto_url AS "fotoUrl" FROM chapa WHERE eleicao_id = $1 AND numero = $2`,
      [eleicaoId, numero],
    );
    if (!rows.rows[0]) throw new NotFoundException('chapa não encontrada');
    return rows.rows[0];
  }

  async iniciar(
    user: UsuarioToken,
    eleicaoId: string,
    body: { escolhas?: { candidatoId?: string; escolha?: string }[] },
    idempotencyKey: string,
    ip?: string,
  ) {
    if (user.perfil !== 'ELEITOR') throw new ForbiddenException('somente eleitor vota');
    if (!idempotencyKey) throw new HttpException('Idempotency-Key obrigatória', 400);
    this.impressoraDisponivel();
    return this.db.tx(async (c) => {
      await c.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [`${eleicaoId}:${user.sub}`]);
      const eleicao = await this.eleicaoAberta(c, eleicaoId);
      const jaVotou = await c.query(
        'SELECT 1 FROM comparecimento WHERE eleicao_id = $1 AND membro_id = $2',
        [eleicaoId, user.sub],
      );
      if (jaVotou.rows[0]) throw new ConflictException('eleitor já votou');
      if (!user.sessaoId) throw new ForbiddenException('urna não liberada pelo mesário');

      const sessaoAtual = await c.query<{
        id: string;
        status: string;
        tentativas_rejeicao: number;
        idempotency_key: string | null;
        voto_impresso_pendente_id: string | null;
        expira_em: Date | null;
        urna_fisica_id: string | null;
      }>(
        `SELECT * FROM sessao_votacao WHERE id = $1 AND eleicao_id = $2 AND membro_id = $3 AND status <> 'ENCERRADA'`,
        [user.sessaoId, eleicaoId, user.sub],
      );
      const sessao = sessaoAtual.rows[0];
      if (!sessao || (sessao.status !== 'LIBERADA' && sessao.status !== 'EM_CONFERENCIA')) {
        throw new ForbiddenException('urna não liberada pelo mesário');
      }
      if (sessao?.status === 'EM_CONFERENCIA' && sessao.voto_impresso_pendente_id) {
        if (sessao.idempotency_key === idempotencyKey && sessao.expira_em && sessao.expira_em > new Date()) {
          const papel = await c.query('SELECT * FROM voto_impresso WHERE id = $1', [
            sessao.voto_impresso_pendente_id,
          ]);
          return this.respostaPendente(papel.rows[0], sessao.expira_em);
        }
        throw new ConflictException('já existe voto impresso pendente');
      }

      const cedula = await this.resolverCedula(c, eleicaoId, body.escolhas ?? []);
      const codigo = codigoValidacao();
      const urnaId = sessao.urna_fisica_id ?? (await this.urnaDaEleicao(c, eleicaoId));
      const hash = hashVoto({ eleicaoId, urnaId, codigo, escolhas: cedula });
      const bloco = blocoHorario(eleicao.fuso);
      const resumo = resumoCedula(cedula);
      const chain = await this.encadear(c, eleicaoId, urnaId, {
        codigo,
        hash,
        resumo,
        status: 'PENDENTE',
        bloco,
      });
      const papel = await c.query(
        `INSERT INTO voto_impresso
         (eleicao_id, urna_fisica_id, codigo_validacao, hash_voto, tipo, chapa_numero, cedula, status, bloco_horario, hash_anterior, hash_atual, canonico)
         VALUES ($1,$2,$3,$4,'CEDULA',NULL,$5::jsonb,'PENDENTE',$6,$7,$8,$9) RETURNING *`,
        [eleicaoId, urnaId, codigo, hash, JSON.stringify(cedula), bloco, chain.anterior, chain.atual, chain.canonico],
      );
      const expira = new Date(Date.now() + CONFERENCIA_MS);
      await c.query(
        `UPDATE sessao_votacao SET status = 'EM_CONFERENCIA', voto_impresso_pendente_id = $2, idempotency_key = $3, expira_em = $4, urna_fisica_id = $5 WHERE id = $1`,
        [sessao.id, papel.rows[0].id, idempotencyKey, expira, urnaId],
      );
      this.imprimir(papel.rows[0].codigo_validacao, cedula);
      void ip;
      return this.respostaPendente(papel.rows[0], expira);
    }, true);
  }

  async aceitar(
    user: UsuarioToken,
    eleicaoId: string,
    pendenteId: string,
    codigoInformado?: string,
    ip?: string,
    ua?: string,
  ) {
    return this.db.tx(async (c) => {
      await c.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [`${eleicaoId}:${user.sub}`]);
      const sessao = await this.sessaoDona(c, user, eleicaoId, pendenteId);
      if (sessao.expira_em && new Date(sessao.expira_em) < new Date()) {
        throw new GoneException('tempo de conferência esgotado');
      }
      const pendente = await c.query<{
        id: string;
        codigo_validacao: string;
        hash_voto: string;
        tipo: string;
        cedula: CedulaItem[] | null;
        urna_fisica_id: string;
        eleicao_id: string;
      }>('SELECT * FROM voto_impresso WHERE id = $1 AND status = $2', [pendenteId, 'PENDENTE']);
      const papel = pendente.rows[0];
      if (!papel) throw new NotFoundException('pendente inexistente');
      const informado = (codigoInformado ?? '').trim().toUpperCase();
      if (!informado || informado !== papel.codigo_validacao) throw new HttpException('validador não confere', 400);
      const cedula = this.lerCedula(papel.cedula);
      const eleicao = await c.query<{ fuso: string }>('SELECT fuso FROM eleicao WHERE id = $1', [eleicaoId]);
      const bloco = blocoHorario(eleicao.rows[0].fuso);
      const voto = await c.query<{ id: string }>(
        `INSERT INTO voto (eleicao_id, chapa_id, tipo, hash_voto, data_hora_arredondada, urna_fisica_id)
         VALUES ($1,NULL,'CEDULA',$2,$3,$4) RETURNING id`,
        [eleicaoId, papel.hash_voto, bloco, papel.urna_fisica_id],
      );
      for (const item of cedula) {
        await c.query(
          `INSERT INTO voto_escolha (voto_id, candidato_id, escolha) VALUES ($1,$2,$3)`,
          [voto.rows[0].id, item.candidatoId, item.escolha],
        );
      }
      const codigo = protocolo();
      const presenca = await c.query<{ protocolo: string; data_hora: Date }>(
        `INSERT INTO comparecimento (eleicao_id, membro_id, ip, user_agent, protocolo, urna_fisica_id, sessao_id)
         VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING protocolo, data_hora`,
        [eleicaoId, user.sub, ip ?? null, ua ?? null, codigo, papel.urna_fisica_id, sessao.id],
      );
      const quando = presenca.rows[0].data_hora.toISOString();
      const chain = await this.encadear(c, eleicaoId, papel.urna_fisica_id, {
        codigo: papel.codigo_validacao,
        hash: papel.hash_voto,
        resumo: resumoCedula(cedula),
        status: 'ACEITO',
        bloco,
      });
      await c.query(
        `INSERT INTO voto_impresso
         (eleicao_id, urna_fisica_id, codigo_validacao, hash_voto, tipo, chapa_numero, cedula, status, bloco_horario, hash_anterior, hash_atual, canonico)
         VALUES ($1,$2,$3,$4,'CEDULA',NULL,$5::jsonb,'ACEITO',$6,$7,$8,$9)`,
        [
          eleicaoId,
          papel.urna_fisica_id,
          papel.codigo_validacao,
          papel.hash_voto,
          JSON.stringify(cedula),
          bloco,
          chain.anterior,
          chain.atual,
          chain.canonico,
        ],
      );
      await c.query(`UPDATE sessao_votacao SET status = 'ENCERRADA', voto_impresso_pendente_id = NULL WHERE id = $1`, [
        sessao.id,
      ]);
      await registrarAudit(c, {
        atorId: user.sub,
        perfil: user.perfil,
        acao: 'VOTO_ACEITO',
        entidade: 'eleicao',
        entidadeId: eleicaoId,
        detalhes: { mensagem: `membro ${user.sub} votou na eleição ${eleicaoId}` },
        ip,
      });
      const impresso = this.impressoes.get(papel.codigo_validacao);
      if (impresso) impresso.estado = 'DEPOSITADO';
      return {
        protocolo: codigo,
        hash: sha256(`${codigo}|${eleicaoId}|${quando}`),
        dataHora: quando,
      };
    }, true);
  }

  async rejeitar(user: UsuarioToken, eleicaoId: string, pendenteId: string, ip?: string) {
    return this.db.tx(async (c) => {
      const sessao = await this.sessaoDona(c, user, eleicaoId, pendenteId);
      const pendente = await c.query<{
        codigo_validacao: string;
        hash_voto: string;
        tipo: string;
        cedula: CedulaItem[] | null;
        urna_fisica_id: string;
      }>('SELECT * FROM voto_impresso WHERE id = $1 AND status = $2', [pendenteId, 'PENDENTE']);
      const papel = pendente.rows[0];
      if (!papel) throw new NotFoundException('pendente inexistente');
      const cedula = this.lerCedula(papel.cedula);
      const eleicao = await c.query<{ fuso: string }>('SELECT fuso FROM eleicao WHERE id = $1', [eleicaoId]);
      const bloco = blocoHorario(eleicao.rows[0].fuso);
      const chain = await this.encadear(c, eleicaoId, papel.urna_fisica_id, {
        codigo: papel.codigo_validacao,
        hash: papel.hash_voto,
        resumo: resumoCedula(cedula),
        status: 'ANULADO',
        bloco,
      });
      await c.query(
        `INSERT INTO voto_impresso
         (eleicao_id, urna_fisica_id, codigo_validacao, hash_voto, tipo, chapa_numero, cedula, status, bloco_horario, hash_anterior, hash_atual, canonico)
         VALUES ($1,$2,$3,$4,'CEDULA',NULL,$5::jsonb,'ANULADO',$6,$7,$8,$9)`,
        [
          eleicaoId,
          papel.urna_fisica_id,
          papel.codigo_validacao,
          papel.hash_voto,
          JSON.stringify(cedula),
          bloco,
          chain.anterior,
          chain.atual,
          chain.canonico,
        ],
      );
      const tentativas = sessao.tentativas_rejeicao + 1;
      await c.query(
        `UPDATE sessao_votacao SET tentativas_rejeicao = $2, status = 'LIBERADA', voto_impresso_pendente_id = NULL, idempotency_key = NULL WHERE id = $1`,
        [sessao.id, tentativas],
      );
      await registrarAudit(c, {
        atorId: user.sub,
        perfil: user.perfil,
        acao: 'VOTO_IMPRESSO_ANULADO',
        entidade: 'eleicao',
        entidadeId: eleicaoId,
        detalhes: { mensagem: 'eleitor rejeitou o papel', tentativas },
        ip,
      });
      const impresso = this.impressoes.get(papel.codigo_validacao);
      if (impresso) {
        impresso.estado = 'ANULADO';
        impresso.linhas.push('*** ANULADO ***');
      }
      return { chamaMesario: false };
    }, true);
  }

  async comprovante(user: UsuarioToken, eleicaoId: string) {
    const row = await this.db.pool.query<{ protocolo: string; data_hora: Date }>(
      `SELECT protocolo, data_hora FROM comparecimento WHERE eleicao_id = $1 AND membro_id = $2`,
      [eleicaoId, user.sub],
    );
    if (!row.rows[0]) throw new NotFoundException('comparecimento não encontrado');
    const dataHora = row.rows[0].data_hora.toISOString();
    return {
      protocolo: row.rows[0].protocolo,
      dataHora,
      hash: sha256(`${row.rows[0].protocolo}|${eleicaoId}|${dataHora}`),
    };
  }

  async validarPublico(codigo: string) {
    const row = await this.db.pool.query<{ status: string; cedula: CedulaItem[] | null }>(
      `SELECT status, cedula FROM voto_impresso WHERE codigo_validacao = $1 ORDER BY criado_em DESC LIMIT 1`,
      [codigo],
    );
    if (!row.rows[0]) return { existe: false, status: null, impresso: null };
    return {
      existe: true,
      status: row.rows[0].status,
      impresso: assinaturaImpressa(this.lerCedula(row.rows[0].cedula)),
    };
  }

  async criarEleicao(user: UsuarioToken, body: { titulo: string; descricao?: string; inicio: string; fim: string }) {
    return this.db.tx(async (c) => {
      const criada = await c.query(
        `INSERT INTO eleicao (titulo, descricao, inicio, fim) VALUES ($1,$2,$3,$4) RETURNING id, titulo, status`,
        [body.titulo, body.descricao ?? null, body.inicio, body.fim],
      );
      await c.query(
        `INSERT INTO urna_fisica (eleicao_id, identificador, local) VALUES ($1,'SECAO-1','Sede')`,
        [criada.rows[0].id],
      );
      await registrarAudit(c, {
        atorId: user.sub,
        perfil: user.perfil,
        acao: 'ELEICAO_CRIADA',
        entidade: 'eleicao',
        entidadeId: criada.rows[0].id,
      });
      return criada.rows[0];
    });
  }

  async listarCandidatos(eleicaoId: string): Promise<CandidatoRow[]> {
    const rows = await this.db.pool.query<CandidatoRow>(
      `SELECT id, nome, cargo, ordem, foto_url AS "fotoUrl", integrantes
       FROM candidato WHERE eleicao_id = $1
       ${ORDEM_CANDIDATOS}`,
      [eleicaoId],
    );
    return rows.rows.map((candidato) => this.comIntegrantes(candidato));
  }

  async criarCandidato(
    user: UsuarioToken,
    eleicaoId: string,
    body: { nome?: string; cargo?: string; fotoBase64?: string; integrantes?: IntegranteEntrada[] },
  ) {
    const nome = body.nome?.trim() ?? '';
    const cargo = body.cargo as Cargo;
    if (!nome) throw new HttpException('nome obrigatório', 400);
    if (!CARGOS.has(cargo)) throw new HttpException('cargo inválido', 400);
    const fotoUrl = body.fotoBase64 ? this.salvarFoto(body.fotoBase64) : null;
    const integrantes = this.montarIntegrantes(cargo, body.integrantes, []);
    return this.db.tx(async (c) => {
      const eleicao = await c.query<{ status: string }>('SELECT status FROM eleicao WHERE id = $1', [eleicaoId]);
      if (!eleicao.rows[0]) throw new NotFoundException();
      if (eleicao.rows[0].status !== 'CONFIGURADA') {
        throw new ConflictException('cadastro só com a eleição configurada');
      }
      const ordem = await c.query<{ n: number }>(
        'SELECT COALESCE(MAX(ordem), 0)::int + 1 AS n FROM candidato WHERE eleicao_id = $1',
        [eleicaoId],
      );
      const criada = await c.query<CandidatoRow>(
        `INSERT INTO candidato (eleicao_id, nome, cargo, ordem, foto_url, integrantes)
         VALUES ($1,$2,$3,$4,$5,$6::jsonb)
         RETURNING id, nome, cargo, ordem, foto_url AS "fotoUrl", integrantes`,
        [eleicaoId, nome, cargo, ordem.rows[0].n, fotoUrl, JSON.stringify(integrantes)],
      );
      await c.query('UPDATE eleicao SET hash_zeresima = NULL WHERE id = $1', [eleicaoId]);
      await registrarAudit(c, {
        atorId: user.sub,
        perfil: user.perfil,
        acao: 'CANDIDATO_CRIADO',
        entidade: 'candidato',
        entidadeId: criada.rows[0].id,
        detalhes: { eleicaoId, cargo },
      });
      return this.comIntegrantes(criada.rows[0]);
    });
  }

  async atualizarCandidato(
    user: UsuarioToken,
    eleicaoId: string,
    candidatoId: string,
    body: { nome?: string; cargo?: string; fotoBase64?: string; integrantes?: IntegranteEntrada[] },
  ) {
    const nome = body.nome?.trim() ?? '';
    const cargo = body.cargo as Cargo;
    if (!nome) throw new HttpException('nome obrigatório', 400);
    if (!CARGOS.has(cargo)) throw new HttpException('cargo inválido', 400);
    return this.db.tx(async (c) => {
      const eleicao = await c.query<{ status: string }>('SELECT status FROM eleicao WHERE id = $1', [eleicaoId]);
      if (!eleicao.rows[0]) throw new NotFoundException();
      if (eleicao.rows[0].status !== 'CONFIGURADA') {
        throw new ConflictException('edição só com a eleição configurada');
      }
      const atual = await c.query<CandidatoRow>(
        `SELECT id, nome, cargo, ordem, foto_url AS "fotoUrl", integrantes
         FROM candidato WHERE id = $1 AND eleicao_id = $2`,
        [candidatoId, eleicaoId],
      );
      if (!atual.rows[0]) throw new NotFoundException('candidato não encontrado');
      const vigente = this.comIntegrantes(atual.rows[0]);
      const fotoUrl = body.fotoBase64 ? this.salvarFoto(body.fotoBase64) : vigente.fotoUrl;
      const integrantes = this.montarIntegrantes(cargo, body.integrantes, vigente.integrantes);
      const salva = await c.query<CandidatoRow>(
        `UPDATE candidato
         SET nome = $3, cargo = $4, foto_url = $5, integrantes = $6::jsonb
         WHERE id = $1 AND eleicao_id = $2
         RETURNING id, nome, cargo, ordem, foto_url AS "fotoUrl", integrantes`,
        [candidatoId, eleicaoId, nome, cargo, fotoUrl, JSON.stringify(integrantes)],
      );
      await c.query('UPDATE eleicao SET hash_zeresima = NULL WHERE id = $1', [eleicaoId]);
      await registrarAudit(c, {
        atorId: user.sub,
        perfil: user.perfil,
        acao: 'CANDIDATO_ATUALIZADO',
        entidade: 'candidato',
        entidadeId: candidatoId,
        detalhes: { eleicaoId, cargo },
      });
      return this.comIntegrantes(salva.rows[0]);
    });
  }

  async reordenarCandidatos(user: UsuarioToken, eleicaoId: string, ids: string[]) {
    if (!ids.length || ids.some((id) => !id) || new Set(ids).size !== ids.length) {
      throw new HttpException('ordem inválida', 400);
    }
    return this.db.tx(async (c) => {
      const eleicao = await c.query<{ status: string }>('SELECT status FROM eleicao WHERE id = $1', [eleicaoId]);
      if (!eleicao.rows[0]) throw new NotFoundException();
      if (eleicao.rows[0].status !== 'CONFIGURADA') {
        throw new ConflictException('ordem só com a eleição configurada');
      }
      const atuais = await c.query<{ id: string }>('SELECT id FROM candidato WHERE eleicao_id = $1', [eleicaoId]);
      const existentes = new Set(atuais.rows.map((candidato) => candidato.id));
      if (existentes.size !== ids.length || ids.some((id) => !existentes.has(id))) {
        throw new HttpException('ordem inválida', 400);
      }
      for (const [ordem, id] of ids.entries()) {
        await c.query('UPDATE candidato SET ordem = $3 WHERE id = $1 AND eleicao_id = $2', [id, eleicaoId, ordem]);
      }
      await c.query('UPDATE eleicao SET hash_zeresima = NULL WHERE id = $1', [eleicaoId]);
      await registrarAudit(c, {
        atorId: user.sub,
        perfil: user.perfil,
        acao: 'CANDIDATOS_REORDENADOS',
        entidade: 'eleicao',
        entidadeId: eleicaoId,
        detalhes: { quantidade: ids.length },
      });
      return this.listarNaTransacao(c, eleicaoId);
    });
  }

  async removerCandidato(user: UsuarioToken, eleicaoId: string, candidatoId: string) {
    return this.db.tx(async (c) => {
      const eleicao = await c.query<{ status: string }>('SELECT status FROM eleicao WHERE id = $1', [eleicaoId]);
      if (!eleicao.rows[0]) throw new NotFoundException();
      if (eleicao.rows[0].status !== 'CONFIGURADA') {
        throw new ConflictException('remoção só com a eleição configurada');
      }
      const removido = await c.query<{ id: string }>(
        'DELETE FROM candidato WHERE id = $1 AND eleicao_id = $2 RETURNING id',
        [candidatoId, eleicaoId],
      );
      if (!removido.rows[0]) throw new NotFoundException('candidato não encontrado');
      await c.query('UPDATE eleicao SET hash_zeresima = NULL WHERE id = $1', [eleicaoId]);
      await registrarAudit(c, {
        atorId: user.sub,
        perfil: user.perfil,
        acao: 'CANDIDATO_REMOVIDO',
        entidade: 'candidato',
        entidadeId: candidatoId,
        detalhes: { eleicaoId },
      });
      return { removido: true };
    });
  }

  abrirFoto(arquivo: string) {
    if (!/^[\w.-]+$/.test(arquivo)) throw new NotFoundException();
    const caminho = resolve(process.cwd(), 'data/fotos', arquivo);
    if (!existsSync(caminho)) throw new NotFoundException();
    const tipo = arquivo.endsWith('.png') ? 'image/png' : arquivo.endsWith('.webp') ? 'image/webp' : 'image/jpeg';
    return new StreamableFile(createReadStream(caminho), { type: tipo });
  }

  async importar(user: UsuarioToken, csv: string) {
    const linhas = csv.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    const corpo = linhas[0]?.toLowerCase().startsWith('matricula') ? linhas.slice(1) : linhas;
    let inseridos = 0;
    for (const linha of corpo) {
      const [matricula, nome, cpf, senha, apto] = linha.split(',').map((p) => p.trim());
      if (!matricula || !nome || !cpf || !senha) continue;
      const salt = Buffer.from(`salt-${matricula}`);
      const result = await this.db.pool.query(
        `INSERT INTO membro (matricula, nome, cpf_hash, cpf_salt, senha_hash, perfil, ativo, apto_votar)
         VALUES ($1,$2,$3,$4,$5,'ELEITOR',TRUE,$6)
         ON CONFLICT (matricula) DO NOTHING`,
        [matricula, nome, cpfHash(cpf.replace(/\D/g, ''), salt), salt, bcrypt.hashSync(senha, 12), apto !== 'false'],
      );
      inseridos += result.rowCount ?? 0;
    }
    await this.db.tx((c) =>
      registrarAudit(c, {
        atorId: user.sub,
        perfil: user.perfil,
        acao: 'IMPORTACAO_MEMBROS',
        entidade: 'membro',
        detalhes: { inseridos, hashArquivo: sha256(csv) },
      }),
    );
    return { inseridos };
  }

  async listarUsuarios() {
    const result = await this.db.pool.query<{
      id: string;
      nome: string;
      login: string;
      perfil: 'ADMIN' | 'MESARIO';
      ativo: boolean;
    }>(
      `SELECT id, nome, matricula AS login, perfil, ativo
       FROM membro
       WHERE perfil IN ('ADMIN', 'MESARIO')
       ORDER BY nome, matricula`,
    );
    return result.rows;
  }

  async criarUsuario(
    user: UsuarioToken,
    body: { nome?: string; login?: string; senha?: string; perfil?: string },
  ) {
    const nome = String(body.nome ?? '').trim();
    const login = String(body.login ?? '').trim();
    const senha = String(body.senha ?? '');
    const perfil = body.perfil;
    if (!nome || !login || !senha) throw new BadRequestException('informe nome, login e senha');
    if (perfil !== 'ADMIN' && perfil !== 'MESARIO') throw new BadRequestException('perfil inválido');
    const salt = randomBytes(16);
    try {
      const inserted = await this.db.pool.query<{
        id: string;
        nome: string;
        matricula: string;
        perfil: 'ADMIN' | 'MESARIO';
        ativo: boolean;
      }>(
        `INSERT INTO membro (matricula, nome, cpf_hash, cpf_salt, senha_hash, perfil, ativo, apto_votar)
         VALUES ($1,$2,$3,$4,$5,$6,TRUE,FALSE)
         RETURNING id, nome, matricula, perfil, ativo`,
        [login, nome, cpfHash(randomBytes(16).toString('hex'), salt), salt, bcrypt.hashSync(senha, 12), perfil],
      );
      const criado = inserted.rows[0];
      await this.db.tx((c) =>
        registrarAudit(c, {
          atorId: user.sub,
          perfil: user.perfil,
          acao: 'USUARIO_CRIADO',
          entidade: 'membro',
          entidadeId: criado.id,
          detalhes: { login, perfil },
        }),
      );
      return { id: criado.id, nome: criado.nome, login: criado.matricula, perfil: criado.perfil, ativo: criado.ativo };
    } catch (error) {
      if (this.codigoPg(error) === '23505') throw new ConflictException('login já cadastrado');
      throw error;
    }
  }

  async atualizarUsuario(user: UsuarioToken, id: string, body: { senha?: string; ativo?: boolean }) {
    const atual = await this.db.pool.query<{
      id: string;
      nome: string;
      matricula: string;
      perfil: 'ADMIN' | 'MESARIO';
      ativo: boolean;
    }>(
      `SELECT id, nome, matricula, perfil, ativo
       FROM membro
       WHERE id = $1 AND perfil IN ('ADMIN', 'MESARIO')`,
      [id],
    );
    const row = atual.rows[0];
    if (!row) throw new NotFoundException();
    const senha = typeof body.senha === 'string' ? body.senha : undefined;
    const ativo = body.ativo;
    if (senha === undefined && typeof ativo !== 'boolean') {
      throw new BadRequestException('informe a nova senha ou a situação');
    }
    if (senha !== undefined && !senha) throw new BadRequestException('informe a senha');
    if (ativo === false && row.id === user.sub) {
      throw new ConflictException('não é possível desativar a própria conta');
    }
    const novoAtivo = typeof ativo === 'boolean' ? ativo : row.ativo;
    const atualizado = await this.db.pool.query<{
      id: string;
      nome: string;
      matricula: string;
      perfil: 'ADMIN' | 'MESARIO';
      ativo: boolean;
    }>(
      `UPDATE membro
       SET senha_hash = COALESCE($2, senha_hash), ativo = $3
       WHERE id = $1
       RETURNING id, nome, matricula, perfil, ativo`,
      [id, senha ? bcrypt.hashSync(senha, 12) : null, novoAtivo],
    );
    const salvo = atualizado.rows[0];
    await this.db.tx((c) =>
      registrarAudit(c, {
        atorId: user.sub,
        perfil: user.perfil,
        acao: 'USUARIO_ATUALIZADO',
        entidade: 'membro',
        entidadeId: id,
        detalhes: { ativo: novoAtivo, senhaAlterada: senha !== undefined },
      }),
    );
    return { id: salvo.id, nome: salvo.nome, login: salvo.matricula, perfil: salvo.perfil, ativo: salvo.ativo };
  }

  async zeresima(user: UsuarioToken, eleicaoId: string) {
    return this.db.tx(async (c) => {
      const eleicao = await c.query<{ id: string; titulo: string; status: string }>(
        'SELECT id, titulo, status FROM eleicao WHERE id = $1',
        [eleicaoId],
      );
      if (!eleicao.rows[0]) throw new NotFoundException();
      if (eleicao.rows[0].status !== 'CONFIGURADA') throw new ConflictException('zerésima só em CONFIGURADA');
      const candidatos = await c.query<{ id: string; nome: string; cargo: string }>(
        'SELECT id, nome, cargo FROM candidato WHERE eleicao_id = $1',
        [eleicaoId],
      );
      if (!candidatos.rows.length) throw new ConflictException('cadastre ao menos um candidato');
      const hash = hashZeresima({
        eleicaoId,
        titulo: eleicao.rows[0].titulo,
        candidatos: candidatos.rows,
      });
      await c.query('UPDATE eleicao SET hash_zeresima = $2 WHERE id = $1', [eleicaoId, hash]);
      await registrarAudit(c, {
        atorId: user.sub,
        perfil: user.perfil,
        acao: 'ZERESIMA',
        entidade: 'eleicao',
        entidadeId: eleicaoId,
        detalhes: { hash },
      });
      return {
        hash,
        candidatos: candidatos.rows.map((candidato) => ({ ...candidato, sim: 0, nao: 0, branco: 0 })),
        papeis: 0,
      };
    });
  }

  async mudarStatus(user: UsuarioToken, eleicaoId: string, status: 'ABERTA' | 'ENCERRADA') {
    return this.db.tx(async (c) => {
      const atual = await c.query<{ status: string; hash_zeresima: string | null }>(
        'SELECT status, hash_zeresima FROM eleicao WHERE id = $1',
        [eleicaoId],
      );
      if (!atual.rows[0]) throw new NotFoundException();
      if (status === 'ABERTA') {
        if (atual.rows[0].status !== 'CONFIGURADA') throw new ConflictException('eleição não está configurada');
        if (!atual.rows[0].hash_zeresima) throw new ConflictException('gere a zerésima antes');
        const urnas = await c.query<{ id: string; identificador: string }>(
          'SELECT id, identificador FROM urna_fisica WHERE eleicao_id = $1',
          [eleicaoId],
        );
        if (!urnas.rows.length) throw new ConflictException('cadastre ao menos uma urna');
        const faltando = urnas.rows.filter((urna) => !this.presencaViva(urna.id)?.aberta);
        if (faltando.length) throw new ConflictException('todas as urnas precisam estar abertas e logadas');
      }
      if (status === 'ENCERRADA' && atual.rows[0].status !== 'ABERTA') {
        throw new ConflictException('eleição não está aberta');
      }
      await c.query('UPDATE eleicao SET status = $2 WHERE id = $1', [eleicaoId, status]);
      await registrarAudit(c, {
        atorId: user.sub,
        perfil: user.perfil,
        acao: status === 'ABERTA' ? 'ELEICAO_ABERTA' : 'ELEICAO_ENCERRADA',
        entidade: 'eleicao',
        entidadeId: eleicaoId,
      });
      return { status };
    });
  }

  async encerrar(user: UsuarioToken, eleicaoId: string, senha: string) {
    await this.conferirSenha(user.sub, 'ADMIN', senha);
    return this.mudarStatus(user, eleicaoId, 'ENCERRADA');
  }

  private async conferirSenhaAuditor(id: string, senha: string) {
    await this.conferirSenha(id, 'AUDITOR', senha);
  }

  private async conferirSenha(id: string, perfil: string, senha: string) {
    const membro = await this.db.pool.query<{ senha_hash: string }>(
      'SELECT senha_hash FROM membro WHERE id = $1 AND perfil = $2',
      [id, perfil],
    );
    const senhaOk = membro.rows[0] && (await bcrypt.compare(senha, membro.rows[0].senha_hash));
    if (!senhaOk) throw new UnauthorizedException('senha inválida');
  }

  async lacre(user: UsuarioToken, urnaId: string, body: { acao: 'COLOCAR' | 'ROMPER' | 'ABRIR'; numeroLacre: string }) {
    await this.db.pool.query(
      `INSERT INTO lacre_urna (urna_fisica_id, numero_lacre, acao, ator_id) VALUES ($1,$2,$3,$4)`,
      [urnaId, body.numeroLacre, body.acao, user.sub],
    );
    await this.db.tx((c) =>
      registrarAudit(c, {
        atorId: user.sub,
        perfil: user.perfil,
        acao: 'LACRE',
        entidade: 'urna_fisica',
        entidadeId: urnaId,
        detalhes: { acao: body.acao, numeroLacre: body.numeroLacre },
      }),
    );
    return { ok: true };
  }

  async andamento(eleicaoId: string) {
    const eleicao = await this.db.pool.query<{ status: string }>(
      'SELECT status FROM eleicao WHERE id = $1',
      [eleicaoId],
    );
    if (!eleicao.rows[0]) throw new NotFoundException();
    const comparecimento = await this.db.pool.query<{ n: number }>(
      'SELECT COUNT(*)::int AS n FROM comparecimento WHERE eleicao_id = $1',
      [eleicaoId],
    );
    return {
      status: eleicao.rows[0].status,
      comparecimento: comparecimento.rows[0].n,
    };
  }

  async logs() {
    const rows = await this.db.pool.query(
      `SELECT id, ts, ator_id, perfil, acao, entidade, entidade_id, detalhes, hash_anterior, hash_atual
       FROM audit_log ORDER BY id`,
    );
    return rows.rows;
  }

  async integridade() {
    return this.db.tx((c) => verificarIntegridade(c));
  }

  async preparoAuditoria(eleicaoId: string) {
    const eleicao = await this.db.pool.query<{ status: string }>('SELECT status FROM eleicao WHERE id = $1', [
      eleicaoId,
    ]);
    if (!eleicao.rows[0]) throw new NotFoundException();
    const urnas = await this.db.pool.query<{ identificador: string; local: string | null; votos: number }>(
      `SELECT u.identificador, u.local, COUNT(c.id)::int AS votos
       FROM urna_fisica u
       LEFT JOIN comparecimento c ON c.urna_fisica_id = u.id AND c.eleicao_id = $1
       WHERE u.eleicao_id = $1
       GROUP BY u.id, u.identificador, u.local
       ORDER BY u.identificador`,
      [eleicaoId],
    );
    const papeis = await this.db.pool.query<{ n: number }>(
      `SELECT COUNT(*)::int AS n FROM voto_impresso WHERE eleicao_id = $1 AND status = 'ACEITO'`,
      [eleicaoId],
    );
    const boletim = await this.db.pool.query('SELECT 1 FROM boletim_urna WHERE eleicao_id = $1 LIMIT 1', [eleicaoId]);
    const conciliacao = await this.db.pool.query(
      `SELECT 1 FROM conciliacao WHERE eleicao_id = $1 AND status = 'OK' LIMIT 1`,
      [eleicaoId],
    );
    const votos = urnas.rows.reduce((soma, urna) => soma + urna.votos, 0);
    return {
      status: eleicao.rows[0].status,
      votos,
      papeisAceitos: papeis.rows[0].n,
      boletimPublicado: Boolean(boletim.rows[0]),
      conciliacaoOk: Boolean(conciliacao.rows[0]),
      urnas: urnas.rows,
    };
  }

  async confirmarPapeis(user: UsuarioToken, eleicaoId: string, senha: string) {
    await this.conferirSenhaAuditor(user.sub, senha);
    const itens = await this.codigosAceitos(eleicaoId);
    const detalhes = await this.db.pool.query<{ codigoValidacao: string; cedula: CedulaItem[] | null }>(
      `SELECT codigo_validacao AS "codigoValidacao", cedula
       FROM voto_impresso WHERE eleicao_id = $1 AND status = 'ACEITO' ORDER BY hash_voto`,
      [eleicaoId],
    );
    const conciliacao = await this.conciliar(user, { eleicaoId, modo: 'COMPLETO', itens });
    return {
      ...conciliacao,
      papeis: detalhes.rows.map((row) => ({
        codigo: row.codigoValidacao,
        linhas: linhasImpressas(this.lerCedula(row.cedula)),
      })),
    };
  }

  async codigosAceitos(eleicaoId: string) {
    const eleicao = await this.db.pool.query<{ status: string }>('SELECT status FROM eleicao WHERE id = $1', [
      eleicaoId,
    ]);
    if (!eleicao.rows[0]) throw new NotFoundException();
    if (eleicao.rows[0].status === 'ABERTA' || eleicao.rows[0].status === 'CONFIGURADA') {
      throw new ForbiddenException('códigos só após o encerramento');
    }
    const rows = await this.db.pool.query<{ codigoValidacao: string; cedula: CedulaItem[] | null }>(
      `SELECT codigo_validacao AS "codigoValidacao", cedula
       FROM voto_impresso WHERE eleicao_id = $1 AND status = 'ACEITO' ORDER BY hash_voto`,
      [eleicaoId],
    );
    return rows.rows.map((row) => ({
      codigoValidacao: row.codigoValidacao,
      assinatura: assinaturaImpressa(this.lerCedula(row.cedula)),
    }));
  }

  async conciliar(
    user: UsuarioToken,
    body: {
      eleicaoId: string;
      modo: 'COMPLETO' | 'AMOSTRAGEM';
      percentual?: number;
      seed?: string;
      itens: { codigoValidacao: string; assinatura?: string }[];
    },
  ) {
    return this.db.tx(async (c) => {
      const digitais = await c.query<{ codigo_validacao: string; cedula: CedulaItem[] | null }>(
        `SELECT codigo_validacao, cedula FROM voto_impresso WHERE eleicao_id = $1 AND status = 'ACEITO'`,
        [body.eleicaoId],
      );
      const criou = await c.query<{ id: string }>(
        `INSERT INTO conciliacao (eleicao_id, modo, percentual, seed, auditor_id, status)
         VALUES ($1,$2,$3,$4,$5,'EM_ANDAMENTO') RETURNING id`,
        [body.eleicaoId, body.modo, body.percentual ?? null, body.seed ?? null, user.sub],
      );
      const id = criou.rows[0].id;
      for (const item of body.itens) {
        await c.query(
          `INSERT INTO item_conciliacao (conciliacao_id, codigo_validacao, tipo_lido, assinatura_lida)
           VALUES ($1,$2,'CEDULA',$3)`,
          [id, item.codigoValidacao, item.assinatura ?? ''],
        );
      }
      const papel = new Map(body.itens.map((i) => [i.codigoValidacao, i.assinatura ?? '']));
      const digital = new Map(
        digitais.rows.map((i) => [i.codigo_validacao, assinaturaImpressa(this.lerCedula(i.cedula))]),
      );
      const divergentes: string[] = [];
      if (body.modo === 'COMPLETO') {
        for (const [codigo, valor] of digital) {
          if (papel.get(codigo) !== valor) divergentes.push(codigo);
        }
        for (const codigo of papel.keys()) {
          if (!digital.has(codigo)) divergentes.push(codigo);
        }
      } else {
        for (const [codigo, valor] of papel) {
          if (digital.get(codigo) !== valor) divergentes.push(codigo);
        }
      }
      const status = divergentes.length ? 'DIVERGENTE' : 'OK';
      await c.query('UPDATE conciliacao SET status = $2 WHERE id = $1', [id, status]);
      let relatorioId: string | null = null;
      if (divergentes.length) {
        const rel = await c.query<{ id: string }>(
          `INSERT INTO relatorio_divergencia (conciliacao_id, eleicao_id, codigos, descricao)
           VALUES ($1,$2,$3::jsonb,$4) RETURNING id`,
          [id, body.eleicaoId, JSON.stringify([...new Set(divergentes)]), 'papel e digital divergem'],
        );
        relatorioId = rel.rows[0].id;
      }
      await registrarAudit(c, {
        atorId: user.sub,
        perfil: user.perfil,
        acao: 'CONCILIACAO',
        entidade: 'conciliacao',
        entidadeId: id,
        detalhes: { status, modo: body.modo, seed: body.seed ?? null },
      });
      return { id, status, divergentes: [...new Set(divergentes)], relatorioId };
    });
  }

  async relatorio(id: string) {
    const conc = await this.db.pool.query('SELECT * FROM conciliacao WHERE id = $1', [id]);
    if (!conc.rows[0]) throw new NotFoundException();
    const div = await this.db.pool.query('SELECT * FROM relatorio_divergencia WHERE conciliacao_id = $1', [id]);
    return { conciliacao: conc.rows[0], divergencias: div.rows };
  }

  async decidir(user: UsuarioToken, relatorioId: string, decisao: string) {
    await this.db.pool.query(
      `UPDATE relatorio_divergencia SET decisao_admin = $2, decisor_id = $3, decidido_em = now(), bloqueia_apuracao = FALSE WHERE id = $1`,
      [relatorioId, decisao, user.sub],
    );
    await this.db.tx((c) =>
      registrarAudit(c, {
        atorId: user.sub,
        perfil: user.perfil,
        acao: 'DECISAO_DIVERGENCIA',
        entidade: 'relatorio_divergencia',
        entidadeId: relatorioId,
        detalhes: { decisao },
      }),
    );
    return { ok: true };
  }

  async apurar(user: UsuarioToken, eleicaoId: string) {
    return this.db.tx(async (c) => {
      const eleicao = await c.query<{ status: string; titulo: string }>(
        'SELECT status, titulo FROM eleicao WHERE id = $1',
        [eleicaoId],
      );
      if (eleicao.rows[0]?.status !== 'ENCERRADA') throw new ConflictException('encerre a eleição antes');
      const bloqueio = await c.query(
        `SELECT 1 FROM relatorio_divergencia WHERE eleicao_id = $1 AND bloqueia_apuracao`,
        [eleicaoId],
      );
      if (bloqueio.rows[0]) throw new ConflictException('divergência bloqueia a apuração');
      const ok = await c.query(
        `SELECT 1 FROM conciliacao WHERE eleicao_id = $1 AND status = 'OK'`,
        [eleicaoId],
      );
      if (!ok.rows[0]) throw new ConflictException('conciliação OK obrigatória');
      const votos = await c.query<{ candidato_id: string; escolha: Escolha; n: number }>(
        `SELECT e.candidato_id, e.escolha, COUNT(*)::int AS n
         FROM voto_escolha e
         JOIN voto v ON v.id = e.voto_id
         WHERE v.eleicao_id = $1
         GROUP BY e.candidato_id, e.escolha`,
        [eleicaoId],
      );
      const candidatos = await this.listarCandidatos(eleicaoId);
      const comparecimento = (
        await c.query<{ n: number }>('SELECT COUNT(*)::int AS n FROM comparecimento WHERE eleicao_id = $1', [
          eleicaoId,
        ])
      ).rows[0].n;
      const papeis = (
        await c.query<{ n: number }>(
          `SELECT COUNT(*)::int AS n FROM voto_impresso WHERE eleicao_id = $1 AND status = 'ACEITO'`,
          [eleicaoId],
        )
      ).rows[0].n;
      const porUrna = await this.resumoUrnas(eleicaoId, c);
      const totais = {
        eleicaoId,
        titulo: eleicao.rows[0].titulo,
        candidatos: this.montarTotais(candidatos, votos.rows),
        comparecimento,
        papeisAceitos: papeis,
        urnas: porUrna.map((urna) => ({
          identificador: urna.identificador,
          local: urna.local,
          votos: urna.votos,
          candidatos: urna.candidatos,
        })),
      };
      if (papeis !== comparecimento) {
        throw new ConflictException('quantidade de papéis ACEITO difere do comparecimento');
      }
      const hash = hashBoletim(totais);
      const assinatura = assinar(this.chaves.privatePem, hash);
      await c.query(
        `INSERT INTO boletim_urna (eleicao_id, totais, hash, assinatura, algoritmo) VALUES ($1,$2::jsonb,$3,$4,'ECDSA-P256-SHA256')`,
        [eleicaoId, JSON.stringify(totais), hash, assinatura],
      );
      await c.query(`UPDATE eleicao SET status = 'APURADA' WHERE id = $1`, [eleicaoId]);
      await registrarAudit(c, {
        atorId: user.sub,
        perfil: user.perfil,
        acao: 'APURACAO',
        entidade: 'eleicao',
        entidadeId: eleicaoId,
        detalhes: { hash },
      });
      return { totais, hash, assinatura, algoritmo: 'ECDSA-P256-SHA256' };
    });
  }

  async boletim(eleicaoId: string) {
    const row = await this.db.pool.query(
      `SELECT totais, hash, assinatura, algoritmo, gerado_em AS "geradoEm"
       FROM boletim_urna WHERE eleicao_id = $1 ORDER BY gerado_em DESC LIMIT 1`,
      [eleicaoId],
    );
    if (!row.rows[0]) throw new NotFoundException('boletim ainda não publicado');
    const porUrna = await this.resumoUrnas(eleicaoId);
    const urnas = porUrna.map((urna) => ({
      identificador: urna.identificador,
      local: urna.local,
      votos: urna.votos,
      candidatos: urna.candidatos,
    }));
    return { ...row.rows[0], urnas, chavePublica: this.chaves.publicPem };
  }

  async boletimDaUrna(identificador: string) {
    const urna = await this.buscarUrna(identificador);
    const eleicao = await this.db.pool.query<{ status: string; titulo: string }>(
      'SELECT status, titulo FROM eleicao WHERE id = $1',
      [urna.eleicao_id],
    );
    const status = eleicao.rows[0]?.status;
    if (status !== 'ENCERRADA' && status !== 'APURADA') {
      throw new ConflictException('boletim só após o encerramento');
    }
    const candidatos = await this.listarCandidatos(urna.eleicao_id);
    const votos = await this.db.pool.query<{ candidato_id: string; escolha: Escolha; n: number }>(
      `SELECT e.candidato_id, e.escolha, COUNT(*)::int AS n
       FROM voto_escolha e
       JOIN voto v ON v.id = e.voto_id
       WHERE v.eleicao_id = $1 AND v.urna_fisica_id = $2
       GROUP BY e.candidato_id, e.escolha`,
      [urna.eleicao_id, urna.id],
    );
    const comparecimento = await this.db.pool.query<{ n: number }>(
      'SELECT COUNT(*)::int AS n FROM comparecimento WHERE eleicao_id = $1 AND urna_fisica_id = $2',
      [urna.eleicao_id, urna.id],
    );
    return {
      identificador: urna.identificador,
      local: urna.local,
      titulo: eleicao.rows[0].titulo,
      candidatos: this.montarTotais(candidatos, votos.rows),
      comparecimento: comparecimento.rows[0].n,
    };
  }

  private async eleicaoAberta(c: DbClient, id: string) {
    const row = await c.query<{ status: string; fuso: string; inicio: Date; fim: Date }>(
      'SELECT status, fuso, inicio, fim FROM eleicao WHERE id = $1',
      [id],
    );
    const eleicao = row.rows[0];
    if (!eleicao) throw new NotFoundException('eleição não encontrada');
    const agora = new Date();
    if (eleicao.status !== 'ABERTA' || agora < eleicao.inicio || agora > eleicao.fim) {
      throw new ConflictException('eleição fora do período de votação');
    }
    return eleicao;
  }

  private async resolverCedula(
    c: DbClient,
    eleicaoId: string,
    escolhas: { candidatoId?: string; escolha?: string }[],
  ): Promise<CedulaItem[]> {
    const candidatos = await c.query<CandidatoRow>(
      `SELECT id, nome, cargo, ordem, foto_url AS "fotoUrl", integrantes
       FROM candidato WHERE eleicao_id = $1
       ${ORDEM_CANDIDATOS}`,
      [eleicaoId],
    );
    if (!candidatos.rows.length) throw new ConflictException('eleição sem candidatos');
    const porId = new Map<string, Escolha>();
    for (const item of escolhas) {
      const escolha = item.escolha as Escolha;
      if (!item.candidatoId || !ESCOLHAS.has(escolha) || porId.has(item.candidatoId)) {
        throw new HttpException('cédula inválida', 400);
      }
      porId.set(item.candidatoId, escolha);
    }
    if (porId.size !== candidatos.rows.length) throw new HttpException('responda todos os candidatos', 400);
    return candidatos.rows.map((candidato) => {
      const escolha = porId.get(candidato.id);
      if (!escolha) throw new HttpException('responda todos os candidatos', 400);
      const pessoas = this.lerIntegrantes(candidato.integrantes).map((pessoa) => ({
        nome: pessoa.nome,
        cargo: pessoa.cargo,
      }));
      return {
        candidatoId: candidato.id,
        nome: candidato.nome,
        cargo: candidato.cargo,
        escolha,
        ...(pessoas.length ? { integrantes: pessoas } : {}),
      };
    });
  }

  private async urnaDaEleicao(c: DbClient, eleicaoId: string) {
    const row = await c.query<{ id: string }>(
      'SELECT id FROM urna_fisica WHERE eleicao_id = $1 ORDER BY identificador LIMIT 1',
      [eleicaoId],
    );
    return row.rows[0]?.id ?? URNA_PADRAO;
  }

  private async encadear(
    c: DbClient,
    eleicaoId: string,
    urnaId: string,
    item: { codigo: string; hash: string; resumo: string; status: string; bloco: string },
  ) {
    await c.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`chain:${eleicaoId}:${urnaId}`]);
    const prev = await c.query<{ hash_atual: string }>(
      `SELECT hash_atual FROM voto_impresso WHERE eleicao_id = $1 AND urna_fisica_id = $2 ORDER BY criado_em DESC LIMIT 1`,
      [eleicaoId, urnaId],
    );
    const eleicao = await c.query<{ hash_zeresima: string | null }>(
      'SELECT hash_zeresima FROM eleicao WHERE id = $1',
      [eleicaoId],
    );
    const anterior = prev.rows[0]?.hash_atual ?? eleicao.rows[0]?.hash_zeresima ?? '0'.repeat(64);
    const canonico = [item.codigo, item.hash, item.resumo, item.status, item.bloco].join('|');
    return { anterior, canonico, atual: sha256(`${anterior}|${canonico}`) };
  }

  private async sessaoDona(c: DbClient, user: UsuarioToken, eleicaoId: string, pendenteId: string) {
    const row = await c.query<{ id: string; tentativas_rejeicao: number; expira_em: Date | null }>(
      `SELECT id, tentativas_rejeicao, expira_em FROM sessao_votacao
       WHERE eleicao_id = $1 AND membro_id = $2 AND voto_impresso_pendente_id = $3`,
      [eleicaoId, user.sub, pendenteId],
    );
    if (!row.rows[0]) throw new ForbiddenException('pendente não pertence à sessão');
    return row.rows[0];
  }

  private respostaPendente(
    papel: { id: string; codigo_validacao: string; hash_voto: string; cedula?: CedulaItem[] | null },
    expiraEm: Date,
  ) {
    const cedula = this.lerCedula(papel.cedula);
    const impresso = this.impressoes.get(papel.codigo_validacao);
    const linhas = impresso?.linhas?.length ? impresso.linhas : linhasImpressas(cedula);
    return {
      votoPendenteId: papel.id,
      codigoValidacao: papel.codigo_validacao,
      expiraEm: expiraEm.toISOString(),
      simulador: {
        hashVoto: papel.hash_voto,
        linhas,
        escolhas: cedula,
      },
    };
  }

  private imprimir(codigo: string, cedula: CedulaItem[]) {
    this.impressoes.set(codigo, {
      codigo,
      estado: 'VISIVEL',
      linhas: linhasImpressas(cedula),
    });
  }

  private lerCedula(valor: CedulaItem[] | string | null | undefined): CedulaItem[] {
    if (!valor) return [];
    const lista = typeof valor === 'string' ? (JSON.parse(valor) as CedulaItem[]) : valor;
    return Array.isArray(lista) ? lista : [];
  }

  private async resumoUrnas(eleicaoId: string, db: { query: DbClient['query'] } = this.db.pool) {
    const urnas = await db.query<{
      id: string;
      identificador: string;
      local: string | null;
      status: string;
      votos: number;
    }>(
      `SELECT u.id, u.identificador, u.local, u.status, COUNT(v.id)::int AS votos
       FROM urna_fisica u
       LEFT JOIN voto v ON v.urna_fisica_id = u.id AND v.eleicao_id = u.eleicao_id
       WHERE u.eleicao_id = $1
       GROUP BY u.id, u.identificador, u.local, u.status
       ORDER BY u.identificador`,
      [eleicaoId],
    );
    const votos = await db.query<{ urna_id: string; candidato_id: string; escolha: Escolha; n: number }>(
      `SELECT v.urna_fisica_id AS urna_id, e.candidato_id, e.escolha, COUNT(*)::int AS n
       FROM voto_escolha e
       JOIN voto v ON v.id = e.voto_id
       WHERE v.eleicao_id = $1
       GROUP BY v.urna_fisica_id, e.candidato_id, e.escolha`,
      [eleicaoId],
    );
    const candidatos = await this.listarCandidatos(eleicaoId);
    return urnas.rows.map((urna) => ({
      ...urna,
      candidatos: this.montarTotais(
        candidatos,
        votos.rows.filter((voto) => voto.urna_id === urna.id),
      ).map(({ id, nome, cargo, sim, nao, branco }) => ({ id, nome, cargo, sim, nao, branco })),
    }));
  }

  private montarTotais(
    candidatos: CandidatoRow[],
    votos: { candidato_id: string; escolha: Escolha; n: number }[],
  ) {
    const mapa = new Map<string, { sim: number; nao: number; branco: number }>();
    for (const voto of votos) {
      const atual = mapa.get(voto.candidato_id) ?? { sim: 0, nao: 0, branco: 0 };
      if (voto.escolha === 'SIM') atual.sim += voto.n;
      else if (voto.escolha === 'NAO') atual.nao += voto.n;
      else atual.branco += voto.n;
      mapa.set(voto.candidato_id, atual);
    }
    return candidatos.map((candidato) => ({
      id: candidato.id,
      nome: candidato.nome,
      cargo: candidato.cargo,
      fotoUrl: candidato.fotoUrl,
      integrantes: candidato.integrantes,
      ...(mapa.get(candidato.id) ?? { sim: 0, nao: 0, branco: 0 }),
    }));
  }

  private comIntegrantes(candidato: CandidatoRow): CandidatoRow {
    return { ...candidato, integrantes: this.lerIntegrantes(candidato.integrantes) };
  }

  private lerIntegrantes(valor: unknown): Integrante[] {
    const lista = Array.isArray(valor) ? valor : [];
    return lista.flatMap((item) => {
      if (!item || typeof item !== 'object') return [];
      const bruto = item as { nome?: unknown; cargo?: unknown; fotoUrl?: unknown };
      const nome = typeof bruto.nome === 'string' ? bruto.nome : '';
      const cargo = typeof bruto.cargo === 'string' ? bruto.cargo : '';
      const fotoUrl = typeof bruto.fotoUrl === 'string' && bruto.fotoUrl ? bruto.fotoUrl : null;
      if (!nome) return [];
      return [{ nome, cargo, fotoUrl }];
    });
  }

  private montarIntegrantes(cargo: Cargo, recebidos: IntegranteEntrada[] | undefined, atuais: Integrante[]): Integrante[] {
    if (cargo !== 'CHAPA') return [];
    const lista = recebidos ?? [];
    if (lista.length > 20) throw new HttpException('a chapa aceita até 20 pessoas', 400);
    const permitidas = new Set(atuais.map((item) => item.fotoUrl).filter((url): url is string => !!url));
    return lista.map((item) => {
      const nome = item.nome?.trim() ?? '';
      const papel = item.cargo?.trim() ?? '';
      if (!nome) throw new HttpException('nome da pessoa da chapa é obrigatório', 400);
      if (!papel) throw new HttpException('cargo da pessoa da chapa é obrigatório', 400);
      if (nome.length > 120 || papel.length > 80) throw new HttpException('nome ou cargo longo demais', 400);
      let fotoUrl: string | null = null;
      if (item.fotoBase64) fotoUrl = this.salvarFoto(item.fotoBase64);
      else if (item.fotoUrl && permitidas.has(item.fotoUrl)) fotoUrl = item.fotoUrl;
      return { nome, cargo: papel, fotoUrl };
    });
  }

  private async listarNaTransacao(c: DbClient, eleicaoId: string) {
    const rows = await c.query<CandidatoRow>(
      `SELECT id, nome, cargo, ordem, foto_url AS "fotoUrl", integrantes
       FROM candidato WHERE eleicao_id = $1
       ${ORDEM_CANDIDATOS}`,
      [eleicaoId],
    );
    return rows.rows.map((candidato) => this.comIntegrantes(candidato));
  }

  private salvarFoto(fotoBase64: string) {
    const match = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=\s]+)$/.exec(fotoBase64);
    if (!match) throw new HttpException('foto inválida', 400);
    const bytes = Buffer.from(match[2].replace(/\s/g, ''), 'base64');
    if (!bytes.length || bytes.length > 2_000_000) throw new HttpException('foto inválida', 400);
    const ext = match[1] === 'jpeg' ? 'jpg' : match[1];
    const nome = `${randomBytes(16).toString('hex')}.${ext}`;
    const pasta = resolve(process.cwd(), 'data/fotos');
    mkdirSync(pasta, { recursive: true });
    writeFileSync(resolve(pasta, nome), bytes);
    return `fotos/${nome}`;
  }

  private dataHora() {
    return new Intl.DateTimeFormat('pt-BR', {
      timeZone: 'America/Sao_Paulo',
      dateStyle: 'short',
      timeStyle: 'medium',
    }).format(new Date());
  }

  private async terminal(ip?: string, computador?: string) {
    const endereco = (ip ?? '').split(',')[0].trim().replace(/^::ffff:/, '');
    const informado = computador?.trim() ?? '';
    const ips = endereco ? [endereco] : [];
    if (informado) return { hostname: informado, ips };
    const nome = await this.nomeDoCliente(endereco);
    if (nome) return { hostname: nome, ips };
    if (this.loopback(endereco)) return { hostname: os.hostname(), ips };
    return { hostname: endereco || '—', ips };
  }

  private loopback(ip: string) {
    return ip === '127.0.0.1' || ip === '::1';
  }

  private async nomeDoCliente(ip: string) {
    if (this.loopback(ip)) return '';
    try {
      const nomes = await Promise.race([
        dns.reverse(ip),
        new Promise<string[]>((resolve) => setTimeout(() => resolve([]), 1500)),
      ]);
      return nomes[0]?.replace(/\.$/, '') ?? '';
    } catch {
      return '';
    }
  }

  private etapaValida(etapa?: string) {
    const permitidas = new Set(['abertura', 'espera', 'boletim', 'candidato', 'confirmacao', 'validacao', 'final']);
    return etapa && permitidas.has(etapa) ? etapa : null;
  }

  private inteiro(valor: number | undefined, padrao: number) {
    return Number.isInteger(valor) && (valor as number) >= 0 ? (valor as number) : padrao;
  }

  private impressoraDisponivel() {
    const status = process.env.IMPRESSORA_STATUS ?? 'ONLINE';
    if (status !== 'ONLINE') throw new HttpException(`impressora ${status}`, 503);
  }

  private limitar(matricula: string) {
    const falha = this.falhas.get(matricula);
    if (falha && falha.ate > Date.now() && falha.n >= 5) {
      throw new HttpException('muitas tentativas', 429);
    }
  }

  private presencaViva(urnaId: string) {
    const presenca = this.presencas.get(urnaId);
    if (!presenca || presenca.expira <= Date.now()) {
      if (presenca) this.presencas.delete(urnaId);
      return null;
    }
    return presenca;
  }

  private async buscarUrna(identificador: string) {
    const row = await this.db.pool.query<{
      id: string;
      eleicao_id: string;
      identificador: string;
      local: string | null;
      status: string;
    }>(
      `SELECT u.id, u.eleicao_id, u.identificador, u.local, u.status
       FROM urna_fisica u
       JOIN eleicao e ON e.id = u.eleicao_id
       WHERE u.identificador = $1
       ORDER BY e.criado_em DESC
       LIMIT 1`,
      [identificador],
    );
    if (!row.rows[0]) throw new NotFoundException('urna não encontrada');
    return row.rows[0];
  }

  private codigoPg(error: unknown) {
    return typeof error === 'object' && error && 'code' in error ? String(error.code) : '';
  }

  private registrarFalha(matricula: string) {
    const falha = this.falhas.get(matricula) ?? { n: 0, ate: Date.now() + 15 * 60_000 };
    if (falha.ate < Date.now()) {
      falha.n = 0;
      falha.ate = Date.now() + 15 * 60_000;
    }
    falha.n += 1;
    this.falhas.set(matricula, falha);
  }
}

function rotuloCargo(cargo: string) {
  if (cargo === 'PRESBITERO') return 'Presbítero';
  if (cargo === 'DIACONO') return 'Diácono';
  return 'Chapa';
}

function rotuloEscolha(escolha: string) {
  if (escolha === 'SIM') return 'SIM';
  if (escolha === 'NAO') return 'NÃO';
  return 'BRANCO';
}

function assinaturaImpressa(cedula: CedulaItem[]) {
  return cedula
    .map((item) => {
      const linha = `${rotuloEscolha(item.escolha)} — ${item.nome} (${rotuloCargo(item.cargo)})`;
      const pessoas = (item.integrantes ?? []).map((pessoa) => `  ${pessoa.nome} — ${pessoa.cargo}`).join('\n');
      return pessoas ? `${linha}\n${pessoas}` : linha;
    })
    .join('\n');
}

function linhasImpressas(cedula: CedulaItem[]) {
  const corpo = assinaturaImpressa(cedula);
  return ['CONFIRA SEU VOTO', ...(corpo ? corpo.split('\n') : [])];
}
