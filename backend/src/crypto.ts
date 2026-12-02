import { createHash, createSign, generateKeyPairSync, randomBytes, randomInt } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';

const ALFABETO = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function sha256(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

export function codigoValidacao(tamanho = 12): string {
  let out = '';
  for (let i = 0; i < tamanho; i++) out += ALFABETO[randomInt(ALFABETO.length)];
  return out;
}

export function cpfHash(cpf: string, salt: Buffer): Buffer {
  return createHash('sha256').update(Buffer.concat([salt, Buffer.from(cpf)])).digest();
}

export function blocoHorario(fuso = 'America/Sao_Paulo', agora = new Date()): string {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', {
      timeZone: fuso,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      hourCycle: 'h23',
    })
      .formatToParts(agora)
      .map((p) => [p.type, p.value]),
  );
  return `${parts.year}-${parts.month}-${parts.day} ${parts.hour}:00:00`;
}

export interface EscolhaHash {
  candidatoId: string;
  escolha: string;
}

export interface CandidatoHash {
  id: string;
  nome: string;
  cargo: string;
}

export function resumoCedula(escolhas: EscolhaHash[]): string {
  return [...escolhas]
    .sort((a, b) => a.candidatoId.localeCompare(b.candidatoId))
    .map((item) => `${item.candidatoId}|${item.escolha}`)
    .join(';');
}

export function hashVoto(input: {
  eleicaoId: string;
  urnaId: string;
  codigo: string;
  escolhas: EscolhaHash[];
}): string {
  return sha256([input.eleicaoId, input.urnaId, resumoCedula(input.escolhas), input.codigo].join('|'));
}

export function hashZeresima(input: {
  eleicaoId: string;
  titulo: string;
  candidatos: CandidatoHash[];
}): string {
  const candidatos = [...input.candidatos]
    .sort((a, b) => a.id.localeCompare(b.id))
    .map((candidato) => ({
      id: candidato.id,
      nome: candidato.nome,
      cargo: candidato.cargo,
      sim: 0,
      nao: 0,
      branco: 0,
    }));
  return sha256(
    JSON.stringify({
      eleicaoId: input.eleicaoId,
      titulo: input.titulo,
      candidatos,
      papeis: 0,
    }),
  );
}

export function hashBoletim(totais: unknown): string {
  return sha256(JSON.stringify(totais));
}

export interface ChavesBu {
  privatePem: string;
  publicPem: string;
}

export function carregarChaves(dir = process.env.KEY_DIR ?? 'data/keys'): ChavesBu {
  mkdirSync(dir, { recursive: true });
  const privPath = `${dir}/bu-private.pem`;
  const pubPath = `${dir}/bu-public.pem`;
  if (!existsSync(privPath)) {
    const pair = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
    writeFileSync(privPath, pair.privateKey.export({ type: 'pkcs8', format: 'pem' }));
    writeFileSync(pubPath, pair.publicKey.export({ type: 'spki', format: 'pem' }));
  }
  return { privatePem: readFileSync(privPath, 'utf8'), publicPem: readFileSync(pubPath, 'utf8') };
}

export function assinar(privatePem: string, hashHex: string): string {
  const signer = createSign('SHA256');
  signer.update(hashHex);
  signer.end();
  return signer.sign(privatePem, 'base64');
}

export function protocolo(): string {
  return randomBytes(6).toString('hex').toUpperCase();
}
