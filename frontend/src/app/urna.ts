import { Component, HostListener, OnDestroy, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButton } from '@angular/material/button';
import { ActivatedRoute } from '@angular/router';
import { api, apiBase, gravarSessao, gravarUrna, lerSessao, limparUrna } from './api';
import { cupomBoletim, cupomComprovante, cupomZeresima } from './impressao/cupons';
import { ImpressoraService, QzIndisponivelError } from './impressao/impressora.service';

function chaveIdempotencia(): string {
  const aleatorio = globalThis.crypto;
  if (aleatorio && typeof aleatorio.randomUUID === 'function') return aleatorio.randomUUID();
  const bytes = new Uint8Array(16);
  if (aleatorio && typeof aleatorio.getRandomValues === 'function') aleatorio.getRandomValues(bytes);
  else for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

type Cargo = 'PRESBITERO' | 'DIACONO' | 'CHAPA';
type Escolha = 'SIM' | 'NAO' | 'BRANCO';

interface Integrante {
  nome: string;
  cargo: string;
  fotoUrl?: string | null;
}

interface Candidato {
  id: string;
  nome: string;
  cargo: Cargo;
  fotoUrl?: string | null;
  integrantes?: Integrante[];
  sim?: number;
  nao?: number;
  branco?: number;
}

interface Passo {
  candidato: Candidato;
  escolha: Escolha | null;
  confirmado: boolean;
}

interface UrnaCadastrada {
  identificador: string;
  local: string | null;
}

interface Pendente {
  votoPendenteId: string;
  codigoValidacao: string;
  expiraEm: string;
  simulador: { hashVoto: string; linhas: string[] };
}

interface UrnaContagem {
  identificador: string;
  local: string | null;
  votos: number;
}

interface Zeresima {
  disponivel: boolean;
  eleicaoId: string;
  titulo: string;
  identificador: string;
  hostname: string;
  ips: string[];
  dataHora: string;
  hash: string | null;
  status: string;
  candidatos: Candidato[];
  papeis: number;
  votos: number;
  urnas: UrnaContagem[];
}

interface BoletimUrna {
  identificador: string;
  local: string | null;
  titulo: string;
  candidatos: Candidato[];
  comparecimento: number;
}

type Fase = 'login' | 'abertura' | 'espera' | 'voto' | 'conferencia' | 'fim' | 'boletim';

@Component({
  selector: 'app-urna',
  imports: [FormsModule, MatButton],
  template: `
    <section class="urna grid min-h-dvh grid-cols-1 gap-4 p-4 min-[801px]:grid-cols-[1.2fr_0.8fr]">
      <div class="display rounded-xl border-8 border-[var(--mat-sys-primary)] bg-white p-4" aria-live="polite">
        <div class="logo-urna">
          <img src="logo.jpg" alt="Logotipo" />
        </div>
        <header class="mb-4 flex items-center justify-between gap-4">
          <strong>{{ eleicaoTitulo() }}</strong>
          <span>{{ urnaIdentificador() || 'Urna' }}</span>
        </header>
        @if (fase() === 'login') {
          <form class="flex max-w-sm flex-col gap-3" (ngSubmit)="entrar()">
            <h2>Abertura da urna</h2>
            <label class="flex flex-col gap-1">Login
              <input class="rounded border p-2" name="login" [(ngModel)]="login" autocomplete="username" />
            </label>
            <label class="flex flex-col gap-1">Senha
              <input class="rounded border p-2" name="senha" type="password" [(ngModel)]="senha" autocomplete="current-password" />
            </label>
            <button mat-flat-button color="primary" type="submit">ENTRAR</button>
          </form>
        } @else if (fase() === 'abertura') {
          <form class="flex flex-col gap-3" (ngSubmit)="confirmarZeresima()">
            <label class="no-print flex flex-col gap-1">Número da urna
              <select class="rounded border p-2" name="urna" [ngModel]="urnaIdentificador()" (ngModelChange)="escolherUrna($event)">
                <option value="">Selecione</option>
                @for (urna of urnas(); track urna.identificador) {
                  <option [value]="urna.identificador">{{ urna.identificador }}{{ urna.local ? ' — ' + urna.local : '' }}</option>
                }
              </select>
            </label>
            <label class="no-print flex flex-col gap-1">Nome do computador
              <input class="rounded border p-2" name="computador" [ngModel]="computador" (ngModelChange)="definirComputador($event)" (blur)="atualizarComputador()" autocomplete="off" />
            </label>
            @if (relatorio(); as boletim) {
              <div class="cupom" id="zeresima">
                <p class="titulo">ZERÉSIMA</p>
                <p>Urna: {{ boletim.identificador }}</p>
                <p>Computador: {{ boletim.hostname }}</p>
                <p>IP: {{ boletim.ips.join(', ') || '—' }}</p>
                <p>Data e hora: {{ boletim.dataHora }}</p>
                @for (item of candidatos(); track item.id) {
                  <p>{{ item.nome }}</p>
                  <p>{{ cargo(item.cargo) }}</p>
                  @for (pessoa of item.integrantes ?? []; track $index) {
                    <p>{{ pessoa.nome }} · {{ pessoa.cargo }}</p>
                  }
                  <p>Sim 0 · Não 0 · Branco 0</p>
                }
                <p>Papéis: 0</p>
                <p>Votos nesta urna: {{ boletim.votos }}</p>
                <p>Votos por urna</p>
                @for (urna of boletim.urnas; track urna.identificador) {
                  <p>{{ urna.identificador }}{{ urna.local ? ' · ' + urna.local : '' }}: {{ urna.votos }}</p>
                }
                <small>{{ boletim.hash }}</small>
                <p class="linha-assinatura">Mesário</p>
                <p class="linha-assinatura">Presidente</p>
                <p class="linha-assinatura">Secretário</p>
              </div>
              @if (!boletim.disponivel) {
                <p class="no-print">A votação já começou. A zerésima pode ser reimpressa antes de confirmar.</p>
              }
            }
          </form>
        } @else if (fase() === 'espera') {
          @if (!eleicaoAberta()) {
            <h2>AGUARDANDO ABERTURA DA ELEIÇÃO</h2>
            <p>A votação começa quando a eleição for aberta.</p>
          } @else {
            <h2>AGUARDANDO LIBERAÇÃO</h2>
            <p>O mesário libera esta urna com o CPF do eleitor.</p>
          }
        } @else if (fase() === 'boletim') {
          @if (boletimUrna(); as bu) {
            <div class="cupom" id="boletim">
              <p class="titulo">BOLETIM DE URNA</p>
              <p>{{ bu.titulo }}</p>
              <p>Urna: {{ bu.identificador }}</p>
              @if (bu.local) { <p>{{ bu.local }}</p> }
              @for (item of bu.candidatos; track item.id) {
                <p>{{ item.nome }}</p>
                <p>{{ cargo(item.cargo) }}</p>
                @for (pessoa of item.integrantes ?? []; track $index) {
                  <p>{{ pessoa.nome }} · {{ pessoa.cargo }}</p>
                }
                <p>Sim {{ item.sim }} · Não {{ item.nao }} · Branco {{ item.branco }}</p>
              }
              <p>Comparecimento: {{ bu.comparecimento }}</p>
              <p class="linha-assinatura">Mesário</p>
              <p class="linha-assinatura">Presidente</p>
              <p class="linha-assinatura">Secretário</p>
            </div>
          }
        } @else if (fase() === 'fim') {
          <div class="fim">
            <p class="fim-titulo">FIM</p>
            <p class="fim-deposito">Deposite na urna.</p>
            <p class="fim-linha">Protocolo {{ protocolo() }}</p>
            <p class="fim-linha">Seu voto não aparece neste comprovante.</p>
          </div>
        } @else if (fase() === 'conferencia') {
          <div class="cupom" id="comprovante">
            <p class="titulo">CONFIRA SEU VOTO IMPRESSO</p>
            @for (linha of pendente()?.simulador.linhas ?? []; track $index) {
              <p class="opcao">{{ linha }}</p>
            }
            <p class="validador"><strong>Validador: {{ pendente()?.codigoValidacao }}</strong></p>
            <p class="aviso-voto no-print" role="status">Valide se o seu voto foi impresso.</p>
            <p class="no-print">Tempo {{ tempo() }}</p>
          </div>
        } @else if (fase() === 'voto' && subfase() === 'revisao') {
          <h2 class="text-center">Confira os votos</h2>
          <ul class="m-0 flex list-none flex-col gap-2 p-0">
            @for (passo of passos(); track passo.candidato.id) {
              <li class="flex items-center justify-between gap-3 rounded-lg border border-neutral-200 px-3 py-2">
                <span>
                  {{ passo.candidato.nome }} <small>({{ cargo(passo.candidato.cargo) }})</small>
                  @if (passo.candidato.integrantes?.length) {
                    <small class="mt-1 block">
                      @for (pessoa of passo.candidato.integrantes; track $index) {
                        {{ pessoa.nome }} ({{ pessoa.cargo }})@if (!$last) { · }
                      }
                    </small>
                  }
                </span>
                <span class="voto-selo" [class]="selo(passo.escolha)">{{ rotulo(passo.escolha) }}</span>
              </li>
            }
          </ul>
          <p class="dicas">Confirma grava o impresso. Corrige refaz desde o primeiro candidato.</p>
        } @else if (fase() === 'voto') {
          @if (atual(); as passo) {
            <div class="candidato-atual">
              <p>Candidato {{ indice() + 1 }} de {{ passos().length }}</p>
              @if (passo.candidato.cargo === 'CHAPA' && passo.candidato.integrantes?.length) {
                <h2 class="nome-candidato">{{ passo.candidato.nome }}</h2>
                <p class="cargo-candidato">Chapa</p>
                <div class="chapa-grade">
                  @for (pessoa of passo.candidato.integrantes; track $index) {
                    <article>
                      @if (pessoa.fotoUrl) {
                        <img class="foto-chapa" [src]="foto(pessoa.fotoUrl)" [alt]="pessoa.nome" />
                      } @else {
                        <div class="foto-chapa foto-vazia">{{ inicial(pessoa.nome) }}</div>
                      }
                      <strong class="nome-chapa">{{ pessoa.nome }}</strong>
                      <span class="cargo-chapa">{{ pessoa.cargo }}</span>
                    </article>
                  }
                </div>
              } @else {
                @if (passo.candidato.fotoUrl) {
                  <img class="foto-candidato" [src]="foto(passo.candidato.fotoUrl)" [alt]="passo.candidato.nome" />
                } @else {
                  <div class="foto-candidato foto-vazia">{{ inicial(passo.candidato.nome) }}</div>
                }
                <h2 class="nome-candidato">{{ passo.candidato.nome }}</h2>
                <p class="cargo-candidato">{{ cargo(passo.candidato.cargo) }}</p>
              }
              <div class="grid grid-cols-3 gap-2">
                <button type="button" class="voto-sim" [class.ativo]="passo.escolha === 'SIM'" (click)="marcar('SIM')">SIM</button>
                <button type="button" class="voto-nao" [class.ativo]="passo.escolha === 'NAO'" (click)="marcar('NAO')">NÃO</button>
                <button type="button" class="voto-branco" [class.ativo]="passo.escolha === 'BRANCO'" (click)="marcar('BRANCO')">BRANCO</button>
              </div>
              <p class="dicas">1 Sim · 2 Não · 0 Branco · Enter confirma · . rejeita</p>
            </div>
          }
          @if (confirmados().length) {
            <h3 class="lista-menor">Confirmados</h3>
            <ul class="lista-menor m-0 flex list-none flex-col gap-1 p-0">
              @for (passo of confirmados(); track passo.candidato.id) {
                <li class="flex items-center justify-between gap-3">
                  <span>{{ passo.candidato.nome }}</span>
                  <span class="voto-selo" [class]="selo(passo.escolha)">{{ rotulo(passo.escolha) }}</span>
                </li>
              }
            </ul>
          }
          @if (seguintes().length) {
            <h3 class="lista-menor">Próximos</h3>
            @for (passo of seguintes(); track passo.candidato.id) {
              <p class="lista-menor m-0 text-neutral-500">{{ passo.candidato.nome }}</p>
            }
          }
        }
        @if (erro()) { <p class="aviso no-print" role="alert">{{ erro() }}</p> }
      </div>
      <div class="teclado grid content-start grid-cols-3 gap-2 rounded-xl bg-white p-4">
        @if (fase() === 'abertura') {
          <button mat-flat-button color="primary" type="button" (click)="imprimirZeresima()" [disabled]="!urnaIdentificador()">IMPRIMIR</button>
          <button mat-flat-button color="primary" type="button" (click)="confirmarZeresima()" [disabled]="!urnaIdentificador()">ABRIR URNA</button>
        }
        @if (fase() === 'boletim') {
          <button mat-flat-button color="primary" type="button" (click)="imprimirBoletim()">IMPRIMIR</button>
        }
        @if (fase() === 'voto' && subfase() === 'atual') {
          <button type="button" class="voto-sim" (click)="marcar('SIM')">1 SIM</button>
          <button type="button" class="voto-nao" (click)="marcar('NAO')">2 NÃO</button>
          <button type="button" class="voto-branco" (click)="marcar('BRANCO')">0 BRANCO</button>
          <button mat-flat-button color="warn" type="button" (click)="rejeitarEscolha()">REJEITA</button>
          <button mat-flat-button color="primary" type="button" (click)="confirmarCandidato()" [disabled]="!atual()?.escolha">CONFIRMA</button>
        }
        @if (fase() === 'voto' && subfase() === 'revisao') {
          <button mat-flat-button color="warn" type="button" (click)="corrigirCedula()">CORRIGE</button>
          <button mat-flat-button color="primary" type="button" (click)="confirmar()">CONFIRMA</button>
        }
        @if (fase() === 'conferencia') {
          <button mat-flat-button color="primary" type="button" (click)="aceitar()">CONFIRMAR</button>
          <button mat-flat-button color="warn" type="button" (click)="rejeitar()">REJEITAR</button>
        }
      </div>
    </section>
  `,
})
export class Urna implements OnDestroy {
  protected readonly fase = signal<Fase>('login');
  protected readonly subfase = signal<'atual' | 'revisao'>('atual');
  protected readonly indice = signal(0);
  protected readonly passos = signal<Passo[]>([]);
  protected readonly candidatos = signal<Candidato[]>([]);
  protected readonly urnas = signal<UrnaCadastrada[]>([]);
  protected readonly eleicaoTitulo = signal('Urna');
  protected readonly erro = signal('');
  protected readonly pendente = signal<Pendente | null>(null);
  protected readonly segundos = signal(300);

  protected tempo() {
    const total = Math.max(0, this.segundos());
    const minutos = Math.floor(total / 60);
    const resto = total % 60;
    return `${minutos}:${resto.toString().padStart(2, '0')}`;
  }
  protected readonly protocolo = signal('');
  protected readonly relatorio = signal<Zeresima | null>(null);
  protected readonly boletimUrna = signal<BoletimUrna | null>(null);
  protected readonly urnaIdentificador = signal(localStorage.getItem('urnaIdentificador') ?? '');
  protected readonly eleicaoAberta = signal(false);
  login = 'mesario';
  senha = 'mesario123';
  computador = localStorage.getItem('urnaComputador') ?? '';
  private eleicaoId = '';
  private audio?: AudioContext;
  private enviando = false;
  private timer?: ReturnType<typeof setInterval>;
  private poll?: ReturnType<typeof setInterval>;
  private presenca?: ReturnType<typeof setInterval>;
  private retorno?: ReturnType<typeof setTimeout>;

  constructor(
    rota: ActivatedRoute,
    private readonly impressora: ImpressoraService,
  ) {
    const parametro = rota.snapshot.paramMap.get('identificador');
    if (parametro) this.urnaIdentificador.set(parametro);
    this.telaCheia();
  }

  ngOnDestroy() {
    this.parar();
    if (this.poll) clearInterval(this.poll);
    if (this.presenca) clearInterval(this.presenca);
    if (this.retorno) clearTimeout(this.retorno);
    this.pararSom();
    this.pararFala();
  }

  @HostListener('window:keydown', ['$event'])
  tecla(evento: KeyboardEvent) {
    if (this.fase() === 'login' || this.fase() === 'espera' || this.fase() === 'fim') return;
    if (this.fase() === 'abertura' && evento.key === 'Enter') {
      evento.preventDefault();
      this.confirmarZeresima();
      return;
    }
    if (this.fase() === 'conferencia') {
      if (/^\d$/.test(evento.key)) {
        evento.preventDefault();
        return;
      }
      if (evento.key === 'Escape' || evento.key === '.') {
        evento.preventDefault();
        void this.rejeitar();
      }
      if (evento.key === 'Enter') {
        evento.preventDefault();
        void this.aceitar();
      }
      return;
    }
    if (this.fase() !== 'voto') return;
    if (/^[3-9]$/.test(evento.key)) {
      evento.preventDefault();
      return;
    }
    if (this.subfase() === 'revisao') {
      if (evento.key === 'Enter') {
        evento.preventDefault();
        void this.confirmar();
      }
      if (evento.key === '.') {
        evento.preventDefault();
        this.corrigirCedula();
      }
      return;
    }
    if (evento.key === '1') {
      evento.preventDefault();
      this.marcar('SIM');
    } else if (evento.key === '2') {
      evento.preventDefault();
      this.marcar('NAO');
    } else if (evento.key === '0') {
      evento.preventDefault();
      this.marcar('BRANCO');
    } else if (evento.key === '.') {
      evento.preventDefault();
      this.rejeitarEscolha();
    } else if (evento.key === 'Enter') {
      evento.preventDefault();
      this.confirmarCandidato();
    }
  }

  async entrar() {
    this.erro.set('');
    try {
      const resposta = await api<{ accessToken: string; nome: string; matricula: string; perfil: string }>('/auth/login', {
        method: 'POST',
        body: JSON.stringify({ login: this.login, senha: this.senha }),
      });
      if (resposta.perfil !== 'MESARIO') throw new Error('use o login do mesário');
      gravarSessao(resposta);
      const urnas = await api<UrnaCadastrada[]>('/urnas');
      this.urnas.set(urnas);
      this.fase.set('abertura');
      this.telaCheia();
      const salva = this.urnaIdentificador();
      if (salva && urnas.some((urna) => urna.identificador === salva)) await this.escolherUrna(salva);
      else this.urnaIdentificador.set('');
      this.vigiar();
    } catch (error) {
      this.erro.set(error instanceof Error ? error.message : 'falha no login');
    }
  }

  async escolherUrna(identificador: string) {
    this.erro.set('');
    this.urnaIdentificador.set(identificador);
    this.relatorio.set(null);
    if (!identificador) return;
    try {
      await this.carregarZeresima();
      this.vigiarPresenca();
      const status = this.relatorio()?.status;
      if (status === 'ENCERRADA' || status === 'APURADA') await this.mostrarBoletim();
    } catch (error) {
      this.erro.set(error instanceof Error ? error.message : 'falha ao carregar a zerésima');
    }
  }

  async imprimirZeresima() {
    if (!this.urnaIdentificador()) return;
    this.telaCheia();
    await this.carregarZeresima();
    const relatorio = this.relatorio();
    if (!relatorio) return;
    await this.imprimirOuDialogo(cupomZeresima({
      identificador: relatorio.identificador,
      hostname: relatorio.hostname,
      ips: relatorio.ips,
      dataHora: relatorio.dataHora,
      hash: relatorio.hash,
      votos: relatorio.votos,
      urnas: relatorio.urnas,
      candidatos: relatorio.candidatos.map((item) => ({
        nome: item.nome,
        cargo: this.cargo(item.cargo),
        integrantes: item.integrantes?.map((pessoa) => ({ nome: pessoa.nome, cargo: pessoa.cargo })),
      })),
    }));
  }

  definirComputador(nome: string) {
    this.computador = nome;
    localStorage.setItem('urnaComputador', nome);
  }

  async atualizarComputador() {
    if (!this.urnaIdentificador() || this.fase() !== 'abertura') return;
    try {
      await this.carregarZeresima();
    } catch (error) {
      this.erro.set(error instanceof Error ? error.message : 'falha ao carregar a zerésima');
    }
  }

  async confirmarZeresima() {
    if (!this.urnaIdentificador()) return;
    this.erro.set('');
    this.telaCheia();
    try {
      await api(`/urnas/${encodeURIComponent(this.urnaIdentificador())}/abrir`, {
        method: 'POST',
        body: JSON.stringify({ computador: this.computador.trim() }),
      });
      localStorage.setItem('urnaIdentificador', this.urnaIdentificador());
      this.fase.set('espera');
      this.vigiarPresenca();
      this.eleicaoAberta.set(false);
      this.vigiar();
    } catch (error) {
      this.erro.set(error instanceof Error ? error.message : 'falha ao abrir a urna');
    }
  }

  async imprimirBoletim() {
    this.telaCheia();
    const bu = this.boletimUrna();
    if (!bu) return;
    await this.imprimirOuDialogo(cupomBoletim({
      titulo: bu.titulo,
      identificador: bu.identificador,
      local: bu.local,
      comparecimento: bu.comparecimento,
      candidatos: bu.candidatos.map((item) => ({
        nome: item.nome,
        cargo: this.cargo(item.cargo),
        integrantes: item.integrantes?.map((pessoa) => ({ nome: pessoa.nome, cargo: pessoa.cargo })),
        sim: item.sim ?? 0,
        nao: item.nao ?? 0,
        branco: item.branco ?? 0,
      })),
    }));
  }

  protected atual() {
    return this.passos()[this.indice()] ?? null;
  }

  protected confirmados() {
    return this.passos().filter((passo) => passo.confirmado);
  }

  protected seguintes() {
    return this.passos().slice(this.indice() + 1);
  }

  cargo(cargo: Cargo) {
    if (cargo === 'PRESBITERO') return 'Presbítero';
    if (cargo === 'DIACONO') return 'Diácono';
    return 'Chapa';
  }

  rotulo(escolha: Escolha | null) {
    if (escolha === 'SIM') return 'SIM';
    if (escolha === 'NAO') return 'NÃO';
    if (escolha === 'BRANCO') return 'BRANCO';
    return '';
  }

  selo(escolha: Escolha | null) {
    if (escolha === 'SIM') return 'voto-sim ativo';
    if (escolha === 'NAO') return 'voto-nao ativo';
    if (escolha === 'BRANCO') return 'voto-branco ativo';
    return '';
  }

  foto(caminho: string) {
    return `${apiBase()}/${caminho}`;
  }

  inicial(nome: string) {
    return nome.trim().charAt(0).toUpperCase();
  }

  marcar(escolha: Escolha) {
    if (this.fase() !== 'voto' || this.subfase() !== 'atual') return;
    const indice = this.indice();
    const atual = this.passos()[indice];
    if (!atual || atual.confirmado) return;
    this.passos.update((lista) => lista.map((passo, i) => (i === indice ? { ...passo, escolha } : passo)));
    this.falar('Confirme o seu voto. Verifique se o seu voto está correto.');
  }

  rejeitarEscolha() {
    if (this.fase() !== 'voto' || this.subfase() !== 'atual') return;
    const indice = this.indice();
    this.passos.update((lista) => lista.map((passo, i) => (i === indice ? { ...passo, escolha: null } : passo)));
  }

  confirmarCandidato() {
    if (this.fase() !== 'voto' || this.subfase() !== 'atual') return;
    const indice = this.indice();
    const atual = this.passos()[indice];
    if (!atual?.escolha) return;
    const proximo = indice + 1;
    this.passos.update((lista) => lista.map((passo, i) => (i === indice ? { ...passo, confirmado: true } : passo)));
    if (proximo >= this.passos().length) this.subfase.set('revisao');
    else {
      this.indice.set(proximo);
      this.anunciarCandidato();
    }
    this.enviarPasso();
  }

  corrigirCedula() {
    if (this.fase() !== 'voto') return;
    this.prepararPassos(this.candidatos());
    this.erro.set('');
    this.anunciarCandidato();
    this.enviarPasso();
  }

  async confirmar() {
    if (this.enviando || this.fase() !== 'voto' || this.subfase() !== 'revisao') return;
    const escolhas = this.passos().map((passo) => ({ candidatoId: passo.candidato.id, escolha: passo.escolha }));
    if (escolhas.some((item) => !item.escolha)) return;
    this.enviando = true;
    this.erro.set('');
    try {
      const pendente = await api<Pendente>(`/eleicoes/${this.eleicaoId}/voto/iniciar`, {
        method: 'POST',
        headers: { 'Idempotency-Key': chaveIdempotencia() },
        body: JSON.stringify({ escolhas }),
      });
      this.pendente.set(pendente);
      this.fase.set('conferencia');
      this.falar('Valide se o seu voto foi impresso.');
      this.enviarPasso();
      this.enviando = false;
      this.segundos.set(300);
      this.timer = setInterval(() => {
        this.segundos.update((n) => n - 1);
        if (this.segundos() <= 0) void this.rejeitar();
      }, 1000);
      await this.imprimirOuDialogo(cupomComprovante({
        linhas: pendente.simulador.linhas,
        codigoValidacao: pendente.codigoValidacao,
      }));
    } catch (error) {
      this.enviando = false;
      this.erro.set(error instanceof Error ? error.message : 'falha ao imprimir');
    }
  }

  async aceitar() {
    const pendente = this.pendente();
    if (this.enviando || !pendente || this.fase() !== 'conferencia') return;
    this.enviando = true;
    try {
      const resposta = await api<{ protocolo: string }>(`/eleicoes/${this.eleicaoId}/voto/${pendente.votoPendenteId}/aceitar`, {
        method: 'POST',
        body: JSON.stringify({ codigo: pendente.codigoValidacao }),
      });
      this.parar();
      this.protocolo.set(resposta.protocolo);
      this.fase.set('fim');
      this.enviando = false;
      this.falar('Deposite na urna.');
      this.tocarFim();
      this.enviarPasso();
      this.retorno = setTimeout(() => this.reiniciar(), 4000);
    } catch (error) {
      this.enviando = false;
      this.erro.set(error instanceof Error ? error.message : 'falha ao confirmar');
    }
  }

  async rejeitar() {
    const pendente = this.pendente();
    if (this.enviando || !pendente || this.fase() !== 'conferencia') return;
    this.parar();
    try {
      await api(`/eleicoes/${this.eleicaoId}/voto/${pendente.votoPendenteId}/rejeitar`, {
        method: 'POST',
        body: '{}',
      });
      this.pendente.set(null);
      this.prepararPassos(this.candidatos());
      this.fase.set('voto');
      this.anunciarCandidato();
      this.enviarPasso();
    } catch (error) {
      this.erro.set(error instanceof Error ? error.message : 'falha ao rejeitar');
    }
  }

  private async imprimirOuDialogo(payload: string) {
    try {
      await this.impressora.imprimirComandos(payload);
    } catch (error) {
      if (error instanceof QzIndisponivelError) {
        this.erro.set(error.message);
        window.print();
        return;
      }
      this.erro.set(error instanceof Error ? error.message : 'A impressão falhou.');
    }
  }

  private async carregarZeresima() {
    const identificador = this.urnaIdentificador();
    const nome = this.computador.trim();
    const consulta = nome ? `?computador=${encodeURIComponent(nome)}` : '';
    const resposta = await fetch(`${apiBase()}/urnas/${encodeURIComponent(identificador)}/zeresima${consulta}`);
    if (!resposta.ok) throw new Error('urna não encontrada');
    const relatorio = (await resposta.json()) as Zeresima;
    if (relatorio.hostname && relatorio.hostname !== '—') {
      this.computador = relatorio.hostname;
      localStorage.setItem('urnaComputador', relatorio.hostname);
    }
    this.relatorio.set(relatorio);
    this.eleicaoId = relatorio.eleicaoId;
    this.eleicaoTitulo.set(relatorio.titulo);
    this.candidatos.set(relatorio.candidatos);
  }

  private vigiar() {
    if (this.poll) clearInterval(this.poll);
    void this.checar();
    this.poll = setInterval(() => void this.checar(), 1000);
  }

  private async checar() {
    const fase = this.fase();
    if (fase === 'login' || fase === 'conferencia' || fase === 'boletim') return;
    const identificador = this.urnaIdentificador();
    if (!identificador) return;
    const resposta = await fetch(`${apiBase()}/urnas/${encodeURIComponent(identificador)}/aguardando`).then(
      (item) => item.json() as Promise<{ aberta: boolean; liberada: boolean; status?: string; accessToken?: string }>,
    );
    if (resposta.status === 'ENCERRADA' || resposta.status === 'APURADA') {
      await this.mostrarBoletim();
      return;
    }
    if (fase !== 'espera') return;
    this.eleicaoAberta.set(resposta.aberta);
    if (!resposta.aberta || !resposta.liberada || !resposta.accessToken) return;
    gravarUrna(resposta.accessToken);
    const eleicao = await api<{ id: string; titulo: string; candidatos: Candidato[] }>('/eleicoes/atual');
    this.eleicaoId = eleicao.id;
    this.eleicaoTitulo.set(eleicao.titulo);
    this.candidatos.set(eleicao.candidatos);
    this.prepararPassos(eleicao.candidatos);
    this.erro.set('');
    this.fase.set('voto');
    this.anunciarCandidato();
    this.enviarPasso();
  }

  private reiniciar() {
    limparUrna();
    this.pendente.set(null);
    this.protocolo.set('');
    this.pararSom();
    this.enviando = false;
    this.prepararPassos([]);
    this.fase.set('espera');
    this.pararFala();
    this.enviarPasso();
    this.vigiar();
  }

  private vigiarPresenca() {
    this.enviarPasso();
    if (this.presenca) return;
    this.presenca = setInterval(() => this.enviarPasso(), 4000);
  }

  private passoAtual() {
    const fase = this.fase();
    const total = this.passos().length;
    if (fase === 'fim') return { etapa: 'final', indice: 0, total };
    if (fase === 'conferencia') return { etapa: 'validacao', indice: 0, total };
    if (fase === 'boletim') return { etapa: 'boletim', indice: 0, total };
    if (fase === 'voto' && this.subfase() === 'revisao') return { etapa: 'confirmacao', indice: 0, total };
    if (fase === 'voto') return { etapa: 'candidato', indice: this.indice() + 1, total };
    if (fase === 'abertura') return { etapa: 'abertura', indice: 0, total: 0 };
    return { etapa: 'espera', indice: 0, total: 0 };
  }

  private enviarPasso() {
    const identificador = this.urnaIdentificador();
    if (!identificador || lerSessao()?.perfil !== 'MESARIO') return;
    void api(`/urnas/${encodeURIComponent(identificador)}/presenca`, {
      method: 'POST',
      body: JSON.stringify(this.passoAtual()),
    }).catch(() => undefined);
  }

  private anunciarCandidato() {
    if (this.fase() !== 'voto' || this.subfase() !== 'atual' || !this.atual()) return;
    this.falar('Qual sua opção para esse candidato?');
  }

  private falar(texto: string) {
    const synth = window.speechSynthesis;
    if (!synth) return;
    const emitir = () => {
      synth.cancel();
      const fala = new SpeechSynthesisUtterance(texto);
      fala.lang = 'pt-BR';
      fala.rate = 0.95;
      const voz = synth.getVoices().find((item) => item.lang.toLowerCase().startsWith('pt'));
      if (voz) fala.voice = voz;
      synth.speak(fala);
    };
    if (synth.getVoices().length) {
      emitir();
      return;
    }
    const pronto = () => {
      synth.removeEventListener('voiceschanged', pronto);
      emitir();
    };
    synth.addEventListener('voiceschanged', pronto);
    synth.getVoices();
  }

  private pararFala() {
    window.speechSynthesis?.cancel();
  }

  private async mostrarBoletim() {
    if (this.fase() === 'boletim' || this.fase() === 'conferencia') return;
    const identificador = this.urnaIdentificador();
    if (!identificador || lerSessao()?.perfil !== 'MESARIO') {
      this.fase.set('login');
      return;
    }
    const resposta = await fetch(`${apiBase()}/urnas/${encodeURIComponent(identificador)}/boletim`);
    if (!resposta.ok) return;
    this.boletimUrna.set((await resposta.json()) as BoletimUrna);
    this.fase.set('boletim');
    this.enviarPasso();
  }

  private parar() {
    if (this.timer) clearInterval(this.timer);
  }

  private prepararPassos(candidatos: Candidato[]) {
    this.passos.set(candidatos.map((candidato) => ({ candidato, escolha: null, confirmado: false })));
    this.indice.set(0);
    this.subfase.set('atual');
  }

  private tocarFim() {
    try {
      const Ctx = window.AudioContext;
      if (!Ctx) return;
      this.pararSom();
      const ctx = new Ctx();
      this.audio = ctx;
      const agora = ctx.currentTime;
      [523.25, 659.25, 783.99].forEach((freq, indice) => {
        const osc = ctx.createOscillator();
        const ganho = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.value = freq;
        const inicio = agora + indice * 0.12;
        ganho.gain.setValueAtTime(0.0001, inicio);
        ganho.gain.exponentialRampToValueAtTime(0.18, inicio + 0.03);
        ganho.gain.exponentialRampToValueAtTime(0.0001, inicio + 0.4);
        osc.connect(ganho);
        ganho.connect(ctx.destination);
        osc.start(inicio);
        osc.stop(inicio + 0.42);
      });
    } catch {
      this.pararSom();
    }
  }

  private pararSom() {
    void this.audio?.close();
    this.audio = undefined;
  }

  private telaCheia() {
    const raiz = document.documentElement;
    if (!document.fullscreenElement) void raiz.requestFullscreen?.().catch(() => undefined);
  }
}
