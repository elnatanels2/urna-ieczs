export function apiBase(): string {
  return '/api';
}

export interface Sessao {
  accessToken: string;
  nome: string;
  matricula: string;
  perfil: string;
}

export function lerSessao(): Sessao | null {
  const bruto = sessionStorage.getItem('sessao');
  return bruto ? (JSON.parse(bruto) as Sessao) : null;
}

export function gravarSessao(sessao: Sessao) {
  sessionStorage.setItem('sessao', JSON.stringify(sessao));
}

export function sair() {
  sessionStorage.removeItem('sessao');
}

export function gravarUrna(token: string) {
  sessionStorage.setItem('urnaToken', token);
}

export function limparUrna() {
  sessionStorage.removeItem('urnaToken');
}

export async function api<T>(caminho: string, opcoes: RequestInit = {}): Promise<T> {
  const sessao = lerSessao();
  const headers = new Headers(opcoes.headers);
  headers.set('Content-Type', 'application/json');
  if (sessao && !headers.has('Authorization')) headers.set('Authorization', `Bearer ${sessao.accessToken}`);
  const tokenUrna = sessionStorage.getItem('urnaToken');
  if (tokenUrna && caminho.startsWith('/eleicoes/') && location.pathname.startsWith('/urna')) {
    headers.set('Authorization', `Bearer ${tokenUrna}`);
  }
  const resposta = await fetch(`${apiBase()}${caminho}`, { ...opcoes, headers });
  const corpo = await resposta.json().catch(() => ({}));
  if (!resposta.ok) throw new Error(corpo.message ?? `erro ${resposta.status}`);
  return corpo as T;
}
