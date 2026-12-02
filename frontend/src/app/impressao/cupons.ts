import { EscPosBuilder } from './esc-pos-builder';
import { COLUNAS } from './impressora.config';

export interface PessoaCupom {
  nome: string;
  cargo: string;
}

export interface CandidatoCupom {
  nome: string;
  cargo: string;
  integrantes?: PessoaCupom[];
}

export interface UrnaCupom {
  identificador: string;
  local?: string | null;
  votos: number;
}

export interface ZeresimaCupom {
  identificador: string;
  hostname: string;
  ips: string[];
  dataHora: string;
  hash: string | null;
  votos: number;
  urnas: UrnaCupom[];
  candidatos: CandidatoCupom[];
}

export interface BoletimCupom {
  titulo: string;
  identificador: string;
  local?: string | null;
  comparecimento: number;
  candidatos: (CandidatoCupom & { sim: number; nao: number; branco: number })[];
}

export interface ComprovanteCupom {
  linhas: string[];
  codigoValidacao: string;
}

export function cupomZeresima(dados: ZeresimaCupom): string {
  const cupom = new EscPosBuilder();
  cupom.alinhar(1).negrito(true).linha('ZERÉSIMA').negrito(false).alinhar(0);
  cupom.quebrar(`Urna: ${dados.identificador}`);
  cupom.quebrar(`Computador: ${dados.hostname}`);
  cupom.quebrar(`IP: ${dados.ips.join(', ') || '—'}`);
  cupom.quebrar(`Data e hora: ${dados.dataHora}`);
  cupom.separador();
  for (const item of dados.candidatos) {
    cupom.quebrar(item.nome);
    cupom.quebrar(item.cargo);
    for (const pessoa of item.integrantes ?? []) cupom.quebrar(`${pessoa.nome} · ${pessoa.cargo}`);
    cupom.linha('Sim 0 · Não 0 · Branco 0');
  }
  cupom.linha('Papéis: 0');
  cupom.separador();
  cupom.linha(`Votos nesta urna: ${dados.votos}`);
  cupom.linha('Votos por urna');
  for (const urna of dados.urnas) {
    const local = urna.local ? ` · ${urna.local}` : '';
    cupom.quebrar(`${urna.identificador}${local}: ${urna.votos}`);
  }
  if (dados.hash) cupom.quebrar(dados.hash);
  assinaturas(cupom);
  return cupom.avancar(3).corteParcial().texto();
}

export function cupomBoletim(dados: BoletimCupom): string {
  const cupom = new EscPosBuilder();
  cupom.alinhar(1).negrito(true).linha('BOLETIM DE URNA').negrito(false).alinhar(0);
  cupom.quebrar(dados.titulo);
  cupom.quebrar(`Urna: ${dados.identificador}`);
  if (dados.local) cupom.quebrar(dados.local);
  cupom.separador();
  for (const item of dados.candidatos) {
    cupom.quebrar(item.nome);
    cupom.quebrar(item.cargo);
    for (const pessoa of item.integrantes ?? []) cupom.quebrar(`${pessoa.nome} · ${pessoa.cargo}`);
    cupom.linha(`Sim ${item.sim} · Não ${item.nao} · Branco ${item.branco}`);
  }
  cupom.linha(`Comparecimento: ${dados.comparecimento}`);
  assinaturas(cupom);
  return cupom.avancar(3).corteParcial().texto();
}

function assinaturas(cupom: EscPosBuilder) {
  cupom.avancar(1);
  const traco = '_'.repeat(Math.min(32, COLUNAS));
  for (const cargo of ['Mesário', 'Presidente', 'Secretário']) {
    cupom.linha(traco);
    cupom.linha(cargo);
    cupom.avancar(1);
  }
}

export function cupomComprovante(dados: ComprovanteCupom): string {
  const cupom = new EscPosBuilder();
  cupom.alinhar(1).negrito(true).linha('CONFIRA SEU VOTO IMPRESSO').negrito(false).alinhar(0);
  for (const linha of dados.linhas) cupom.quebrar(linha);
  cupom.quebrar(`Validador: ${dados.codigoValidacao}`);
  return cupom.avancar(3).corteParcial().texto();
}
