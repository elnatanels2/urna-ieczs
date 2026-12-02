import { Component, OnDestroy, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButton } from '@angular/material/button';
import { MatCard, MatCardContent } from '@angular/material/card';
import { MatFormField, MatLabel } from '@angular/material/form-field';
import { MatInput } from '@angular/material/input';
import { MatTab, MatTabGroup } from '@angular/material/tabs';
import { Router } from '@angular/router';
import { api, apiBase, lerSessao, sair } from './api';
import { ImpressoraService } from './impressao/impressora.service';

interface UrnaCadastrada {
  id: string;
  identificador: string;
  local: string | null;
  votos: number;
  candidatos: Candidato[];
  logada: boolean;
  aberta: boolean;
  mesario: string | null;
}

type Cargo = 'PRESBITERO' | 'DIACONO' | 'CHAPA';

interface Integrante {
  nome: string;
  cargo: string;
  fotoUrl?: string | null;
}

interface IntegranteForm {
  nome: string;
  cargo: string;
  fotoData: string;
  fotoUrl: string | null;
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

interface Totais {
  candidatos: Candidato[];
  comparecimento: number;
}

interface UsuarioAcesso {
  id: string;
  nome: string;
  login: string;
  perfil: 'ADMIN' | 'MESARIO';
  ativo: boolean;
}

@Component({
  selector: 'app-admin',
  imports: [FormsModule, MatButton, MatCard, MatCardContent, MatFormField, MatLabel, MatInput, MatTabGroup, MatTab],
  template: `
    <main class="mx-auto mt-4 max-w-4xl px-4">
      <mat-card>
        <mat-card-content class="flex flex-col gap-4">
          <header class="flex items-center justify-between gap-4">
            <div>
              <h1 class="m-0 text-2xl">Administração</h1>
              <p class="m-0 text-sm">{{ titulo() }}</p>
            </div>
            <button mat-stroked-button type="button" (click)="sair()">Sair</button>
          </header>
          @if (erro()) { <p class="aviso" role="alert">{{ erro() }}</p> }
          <mat-tab-group>
            <mat-tab label="Urnas">
              <div class="flex flex-col gap-4 pt-4">
                @if (status() === 'CONFIGURADA') {
                  <form class="grid gap-2 min-[700px]:grid-cols-[1fr_1fr_auto] min-[700px]:items-start" (ngSubmit)="cadastrar()">
                    <mat-form-field appearance="outline" class="w-full" subscriptSizing="dynamic">
                      <mat-label>Identificador</mat-label>
                      <input matInput name="identificador" [(ngModel)]="identificador" />
                    </mat-form-field>
                    <mat-form-field appearance="outline" class="w-full" subscriptSizing="dynamic">
                      <mat-label>Local</mat-label>
                      <input matInput name="local" [(ngModel)]="local" />
                    </mat-form-field>
                    <button mat-flat-button color="primary" type="submit">Cadastrar</button>
                  </form>
                } @else {
                  <p>O cadastro fica disponível enquanto a eleição está configurada.</p>
                }
                <ul class="m-0 flex list-none flex-col gap-2 p-0">
                  @for (urna of urnas(); track urna.id) {
                    <li class="flex items-center justify-between gap-3 rounded-lg border border-neutral-200 px-3 py-2">
                      <span><strong>{{ urna.identificador }}</strong> {{ urna.local }}</span>
                      @if (status() === 'CONFIGURADA') {
                        <button mat-stroked-button type="button" (click)="remover(urna.id)">Remover</button>
                      }
                    </li>
                  } @empty {
                    <li>Nenhuma urna cadastrada.</li>
                  }
                </ul>
              </div>
            </mat-tab>
            <mat-tab label="Eleição">
              <div class="flex flex-col gap-4 pt-4">
                <p class="m-0">
                  Situação {{ status() || '—' }}. Comparecimento {{ andamento()?.comparecimento ?? '—' }}.
                </p>
                <ul class="m-0 flex list-none flex-col gap-2 p-0">
                  @for (urna of urnas(); track urna.id) {
                    <li class="rounded-lg border border-neutral-200 px-3 py-2">
                      <strong>{{ urna.identificador }}</strong> {{ urna.local }}
                      <span> · {{ urna.aberta ? 'aberta' : 'fechada' }}</span>
                      <span> · {{ urna.logada ? 'logada' : 'sem login' }}</span>
                      @if (urna.mesario) { <span> · {{ urna.mesario }}</span> }
                      <span> · {{ urna.votos }} {{ urna.votos === 1 ? 'voto' : 'votos' }}</span>
                      @if (urna.candidatos.length) {
                        <ul class="m-0 mt-2 flex list-none flex-col gap-1 p-0 text-sm">
                          @for (candidato of urna.candidatos; track candidato.id) {
                            <li>{{ candidato.nome }} · Sim {{ candidato.sim ?? 0 }} · Não {{ candidato.nao ?? 0 }} · Branco {{ candidato.branco ?? 0 }}</li>
                          }
                        </ul>
                      }
                    </li>
                  }
                </ul>
                @if (status() === 'CONFIGURADA' && !hashZeresima()) {
                  <button mat-flat-button color="primary" type="button" (click)="zeresima()">Gerar zerésima</button>
                }
                @if (status() === 'CONFIGURADA' && hashZeresima() && prontas()) {
                  <button mat-flat-button color="primary" type="button" (click)="abrir()">Abrir eleição</button>
                }
                @if (status() === 'CONFIGURADA' && hashZeresima() && !prontas()) {
                  <p>Abra e faça login em todas as urnas cadastradas para liberar a abertura.</p>
                }
                @if (status() === 'ABERTA' && !confirmando()) {
                  <button mat-flat-button color="warn" type="button" (click)="confirmando.set(true)">Encerrar eleição</button>
                }
                @if (confirmando()) {
                  <form class="flex flex-col gap-2" (ngSubmit)="encerrar()">
                    <p>Encerrar a eleição impede novos votos. Digite a senha de administrador para confirmar.</p>
                    <mat-form-field appearance="outline" class="w-full" subscriptSizing="dynamic">
                      <mat-label>Senha do administrador</mat-label>
                      <input matInput name="senha" type="password" [(ngModel)]="senha" autocomplete="current-password" />
                    </mat-form-field>
                    <div class="flex flex-wrap gap-2">
                      <button mat-flat-button color="warn" type="submit">Confirmar encerramento</button>
                      <button mat-stroked-button type="button" (click)="cancelarEncerramento()">Cancelar</button>
                    </div>
                  </form>
                }
              </div>
            </mat-tab>
            <mat-tab label="Candidatos">
              <div class="flex flex-col gap-4 pt-4">
                @if (status() === 'CONFIGURADA') {
                  <form class="grid gap-2" (ngSubmit)="salvarCandidato()">
                    @if (editandoId) {
                      <p class="m-0 text-sm">Editando {{ nomeCandidato }}</p>
                    }
                    <mat-form-field appearance="outline" class="w-full" subscriptSizing="dynamic">
                      <mat-label>Nome</mat-label>
                      <input matInput name="nomeCandidato" [(ngModel)]="nomeCandidato" />
                    </mat-form-field>
                    <label class="flex flex-col gap-1">Cargo
                      <select class="rounded border p-2" name="cargoCandidato" [(ngModel)]="cargoCandidato">
                        <option value="PRESBITERO">Presbítero</option>
                        <option value="DIACONO">Diácono</option>
                        <option value="CHAPA">Chapa</option>
                      </select>
                    </label>
                    <label class="flex flex-col gap-1">Foto
                      <input name="fotoCandidato" type="file" accept="image/jpeg,image/png,image/webp" (change)="lerFoto($event)" />
                    </label>
                    @if (fotoData || fotoAtual) {
                      <img class="h-20 w-20 rounded-full object-cover" [src]="fotoData || foto(fotoAtual!)" alt="" />
                    }
                    @if (cargoCandidato === 'CHAPA') {
                      <div class="flex flex-col gap-2 rounded-lg border border-neutral-200 p-3">
                        <p class="m-0 text-sm">Pessoas da chapa. Todas aparecem juntas na urna.</p>
                        @for (pessoa of integrantesForm; track $index) {
                          <div class="grid gap-2 rounded-lg bg-neutral-50 p-2">
                            <mat-form-field appearance="outline" class="w-full" subscriptSizing="dynamic">
                              <mat-label>Nome</mat-label>
                              <input matInput [name]="'integrante-nome-' + $index" [(ngModel)]="pessoa.nome" />
                            </mat-form-field>
                            <mat-form-field appearance="outline" class="w-full" subscriptSizing="dynamic">
                              <mat-label>Cargo</mat-label>
                              <input matInput [name]="'integrante-cargo-' + $index" [(ngModel)]="pessoa.cargo" />
                            </mat-form-field>
                            <label class="flex flex-col gap-1 text-sm">Foto
                              <input [name]="'integrante-foto-' + $index" type="file" accept="image/jpeg,image/png,image/webp" (change)="lerFotoIntegrante($event, $index)" />
                            </label>
                            @if (pessoa.fotoData || pessoa.fotoUrl) {
                              <img class="h-16 w-16 rounded-full object-cover" [src]="pessoa.fotoData || foto(pessoa.fotoUrl!)" alt="" />
                            }
                            <button mat-stroked-button type="button" (click)="removerIntegrante($index)">Remover pessoa</button>
                          </div>
                        }
                        <button mat-stroked-button type="button" (click)="adicionarIntegrante()">Adicionar pessoa</button>
                      </div>
                    }
                    <div class="flex flex-wrap gap-2">
                      <button mat-flat-button color="primary" type="submit">{{ editandoId ? 'Salvar' : 'Cadastrar' }}</button>
                      @if (editandoId) {
                        <button mat-stroked-button type="button" (click)="cancelarEdicao()">Cancelar</button>
                      }
                    </div>
                  </form>
                } @else {
                  <p>O cadastro fica disponível enquanto a eleição está configurada.</p>
                }
                <ul class="m-0 flex list-none flex-col gap-2 p-0">
                  @for (candidato of listaCandidatos(); track candidato.id) {
                    <li class="flex flex-col gap-2 rounded-lg border border-neutral-200 px-3 py-2">
                      <div class="flex flex-wrap items-center justify-between gap-3">
                        <span><strong>{{ candidato.nome }}</strong> · {{ cargo(candidato.cargo) }}</span>
                        @if (status() === 'CONFIGURADA') {
                          <span class="flex flex-wrap gap-2">
                            <button mat-stroked-button type="button" (click)="mover(candidato.id, -1)" [disabled]="$first">Subir</button>
                            <button mat-stroked-button type="button" (click)="mover(candidato.id, 1)" [disabled]="$last">Descer</button>
                            <button mat-stroked-button type="button" (click)="editar(candidato)">Editar</button>
                            <button mat-stroked-button type="button" (click)="removerCandidato(candidato.id)">Remover</button>
                          </span>
                        }
                      </div>
                      @if (candidato.integrantes?.length) {
                        <ul class="m-0 flex list-none flex-col gap-1 p-0 text-sm">
                          @for (pessoa of candidato.integrantes; track $index) {
                            <li class="flex items-center gap-2">
                              @if (pessoa.fotoUrl) {
                                <img class="h-8 w-8 rounded-full object-cover" [src]="foto(pessoa.fotoUrl)" [alt]="pessoa.nome" />
                              }
                              <span>{{ pessoa.nome }} · {{ pessoa.cargo }}</span>
                            </li>
                          }
                        </ul>
                      }
                    </li>
                  } @empty {
                    <li>Nenhum candidato cadastrado.</li>
                  }
                </ul>
              </div>
            </mat-tab>
            <mat-tab label="Apuração">
              <div class="flex flex-col gap-4 pt-4">
                @if (status() === 'CONFIGURADA' || status() === 'ABERTA') {
                  <p>A apuração só aparece depois que a eleição for encerrada.</p>
                } @else if (status() === 'ENCERRADA') {
                  <button mat-flat-button color="primary" type="button" (click)="apurar()">Apurar</button>
                }
                @if (apurados().length) {
                  <div class="flex flex-wrap gap-2">
                    <button mat-stroked-button type="button" (click)="filtrarCargo('TODOS')">Todos</button>
                    <button mat-stroked-button type="button" (click)="filtrarCargo('PRESBITERO')">Presbítero</button>
                    <button mat-stroked-button type="button" (click)="filtrarCargo('DIACONO')">Diácono</button>
                    <button mat-stroked-button type="button" (click)="filtrarCargo('CHAPA')">Chapa</button>
                  </div>
                  <label class="flex flex-col gap-1">Candidato
                    <select class="rounded border p-2" [ngModel]="filtroId()" (ngModelChange)="filtroId.set($event)">
                      <option value="">Todos do filtro</option>
                      @for (candidato of porCargo(); track candidato.id) {
                        <option [value]="candidato.id">{{ candidato.nome }}</option>
                      }
                    </select>
                  </label>
                  <div class="flex flex-col gap-3" role="img" aria-label="Gráfico de votos">
                    @for (candidato of visiveis(); track candidato.id) {
                      <div>
                        <div class="mb-1 flex justify-between gap-2 text-sm">
                          <span>{{ candidato.nome }} · {{ cargo(candidato.cargo) }}</span>
                          <span>Sim {{ candidato.sim }} · Não {{ candidato.nao }} · Branco {{ candidato.branco }}</span>
                        </div>
                        <div class="barra-trilho">
                          <div class="barra" [style.width.%]="largura(candidato)">
                            <span class="sim" [style.width.%]="parte(candidato.sim ?? 0, candidato)"></span>
                            <span class="nao" [style.width.%]="parte(candidato.nao ?? 0, candidato)"></span>
                            <span class="branco" [style.width.%]="parte(candidato.branco ?? 0, candidato)"></span>
                          </div>
                        </div>
                      </div>
                    }
                  </div>
                  <p>Comparecimento {{ comparecimento() }}</p>
                }
              </div>
            </mat-tab>
            <mat-tab label="Usuários">
              <div class="flex flex-col gap-4 pt-4">
                <form class="grid gap-2" (ngSubmit)="criarUsuario()">
                  <mat-form-field appearance="outline" class="w-full" subscriptSizing="dynamic">
                    <mat-label>Nome</mat-label>
                    <input matInput name="nomeUsuario" [(ngModel)]="nomeUsuario" autocomplete="off" />
                  </mat-form-field>
                  <mat-form-field appearance="outline" class="w-full" subscriptSizing="dynamic">
                    <mat-label>Login</mat-label>
                    <input matInput name="loginUsuario" [(ngModel)]="loginUsuario" autocomplete="off" />
                  </mat-form-field>
                  <mat-form-field appearance="outline" class="w-full" subscriptSizing="dynamic">
                    <mat-label>Senha</mat-label>
                    <input matInput name="senhaUsuario" type="password" [(ngModel)]="senhaUsuario" autocomplete="new-password" />
                  </mat-form-field>
                  <label class="flex flex-col gap-1">Perfil
                    <select class="rounded border p-2" name="perfilUsuario" [(ngModel)]="perfilUsuario">
                      <option value="ADMIN">Administrador</option>
                      <option value="MESARIO">Mesário</option>
                    </select>
                  </label>
                  <button mat-flat-button color="primary" type="submit">Cadastrar</button>
                </form>
                <ul class="m-0 flex list-none flex-col gap-2 p-0">
                  @for (usuario of usuarios(); track usuario.id) {
                    <li class="flex flex-col gap-2 rounded-lg border border-neutral-200 px-3 py-2">
                      <span>
                        <strong>{{ usuario.nome }}</strong> · {{ usuario.login }} · {{ rotuloPerfil(usuario.perfil) }} · {{ usuario.ativo ? 'ativo' : 'inativo' }}
                      </span>
                      <form class="flex flex-wrap items-start gap-2" (ngSubmit)="redefinirSenha(usuario)">
                        <mat-form-field appearance="outline" class="w-full min-[700px]:w-64" subscriptSizing="dynamic">
                          <mat-label>Nova senha</mat-label>
                          <input matInput [name]="'senha-' + usuario.id" type="password" [(ngModel)]="senhas[usuario.id]" autocomplete="new-password" />
                        </mat-form-field>
                        <button mat-stroked-button type="submit">Redefinir senha</button>
                        @if (usuario.login !== loginAtual()) {
                          <button mat-stroked-button type="button" (click)="alternarUsuario(usuario)">
                            {{ usuario.ativo ? 'Desativar' : 'Reativar' }}
                          </button>
                        }
                      </form>
                    </li>
                  } @empty {
                    <li>Nenhum usuário cadastrado.</li>
                  }
                </ul>
              </div>
            </mat-tab>
            <mat-tab label="Impressora">
              <div class="flex flex-col gap-4 pt-4">
                <p class="m-0 text-sm">No Mac, o nome da fila CUPS em modo raw. No Windows, o nome da impressora RAW. Vale só neste computador.</p>
                <p class="m-0 text-sm">Para a janela do QZ não voltar: no ícone do QZ, Advanced, Site Manager, botão +, Create New. Confirme criar e instalar. Cole aqui o digital-certificate.txt e o private-key.pem da pasta que aparecer na área de trabalho. Salve, teste e, no único aviso, marque Remember e Allow.</p>
                <mat-form-field appearance="outline" class="w-full" subscriptSizing="dynamic">
                  <mat-label>Nome da impressora</mat-label>
                  <input matInput name="impressoraNome" [(ngModel)]="impressoraNome" />
                </mat-form-field>
                <mat-form-field appearance="outline" class="w-full" subscriptSizing="dynamic">
                  <mat-label>Certificado</mat-label>
                  <textarea matInput rows="4" name="certificadoQz" [(ngModel)]="certificadoQz" autocomplete="off"></textarea>
                </mat-form-field>
                <mat-form-field appearance="outline" class="w-full" subscriptSizing="dynamic">
                  <mat-label>Chave privada</mat-label>
                  <textarea matInput rows="4" name="chaveQz" [(ngModel)]="chaveQz" autocomplete="off"></textarea>
                </mat-form-field>
                @if (impressorasEncontradas().length) {
                  <label class="flex flex-col gap-1">Impressoras deste computador
                    <select class="rounded border p-2" name="impressoraLista" [(ngModel)]="impressoraNome">
                      @for (nome of impressorasEncontradas(); track nome) {
                        <option [value]="nome">{{ nome }}</option>
                      }
                    </select>
                  </label>
                }
                <div class="flex flex-wrap gap-2">
                  <button mat-stroked-button type="button" (click)="buscarImpressoras()">Buscar impressoras</button>
                  <button mat-flat-button color="primary" type="button" (click)="salvarImpressora()">Salvar</button>
                  <button mat-stroked-button type="button" (click)="testarImpressora()">Testar impressão</button>
                </div>
                @if (retornoImpressora()) { <p class="m-0 text-sm">{{ retornoImpressora() }}</p> }
              </div>
            </mat-tab>
          </mat-tab-group>
        </mat-card-content>
      </mat-card>
    </main>
  `,
})
export class Admin implements OnDestroy {
  protected id = '';
  identificador = '';
  local = '';
  senha = '';
  protected readonly titulo = signal('');
  protected readonly andamento = signal<{ comparecimento: number; status: string } | null>(null);
  protected readonly urnas = signal<UrnaCadastrada[]>([]);
  protected readonly hashZeresima = signal<string | null>(null);
  protected readonly erro = signal('');
  protected readonly confirmando = signal(false);
  protected readonly listaCandidatos = signal<Candidato[]>([]);
  protected readonly apurados = signal<Candidato[]>([]);
  protected readonly filtroCargo = signal<'TODOS' | Cargo>('TODOS');
  protected readonly filtroId = signal('');
  protected readonly comparecimento = signal(0);
  nomeCandidato = '';
  cargoCandidato: Cargo = 'PRESBITERO';
  editandoId: string | null = null;
  fotoAtual: string | null = null;
  integrantesForm: IntegranteForm[] = [];
  nomeUsuario = '';
  loginUsuario = '';
  senhaUsuario = '';
  perfilUsuario: 'ADMIN' | 'MESARIO' = 'MESARIO';
  senhas: Record<string, string> = {};
  private fotoData = '';
  private relogio?: ReturnType<typeof setInterval>;
  protected readonly usuarios = signal<UsuarioAcesso[]>([]);
  protected readonly impressorasEncontradas = signal<string[]>([]);
  protected readonly retornoImpressora = signal('');
  impressoraNome = '';
  certificadoQz = '';
  chaveQz = '';

  constructor(
    private readonly router: Router,
    private readonly impressora: ImpressoraService,
  ) {
    this.impressoraNome = this.impressora.nome();
    this.certificadoQz = this.impressora.certificado();
    this.chaveQz = this.impressora.chave();
    if (lerSessao()?.perfil !== 'ADMIN') void this.router.navigateByUrl('/');
    else {
      void this.carregar();
      void this.carregarUsuarios();
      this.relogio = setInterval(() => void this.carregar(), 3000);
    }
  }

  ngOnDestroy() {
    if (this.relogio) clearInterval(this.relogio);
  }

  async buscarImpressoras() {
    this.erro.set('');
    this.retornoImpressora.set('');
    try {
      const lista = await this.impressora.listarImpressoras();
      this.impressorasEncontradas.set(lista);
      if (!lista.length) this.erro.set('Nenhuma impressora foi encontrada.');
    } catch (error) {
      this.impressorasEncontradas.set([]);
      this.erro.set(error instanceof Error ? error.message : 'falha ao buscar impressoras');
    }
  }

  async salvarImpressora() {
    this.impressora.definirImpressora(this.impressoraNome);
    this.impressoraNome = this.impressora.nome();
    try {
      await this.impressora.definirCredenciais(this.certificadoQz, this.chaveQz);
      this.erro.set('');
      this.retornoImpressora.set(this.certificadoQz.trim() && this.chaveQz.trim()
        ? 'Impressora e certificado salvos neste computador.'
        : 'Impressora salva neste computador.');
    } catch (error) {
      this.erro.set(error instanceof Error ? error.message : 'falha ao salvar o certificado');
    }
  }

  async testarImpressora() {
    this.impressora.definirImpressora(this.impressoraNome);
    this.erro.set('');
    this.retornoImpressora.set('');
    try {
      await this.impressora.testarImpressao();
      this.retornoImpressora.set('Teste enviado para a impressora.');
    } catch (error) {
      this.erro.set(error instanceof Error ? error.message : 'A impressão falhou.');
    }
  }

  protected status() {
    return this.andamento()?.status ?? '';
  }

  protected prontas() {
    const urnas = this.urnas();
    return urnas.length > 0 && urnas.every((urna) => urna.aberta && urna.logada);
  }

  protected porCargo() {
    const cargo = this.filtroCargo();
    return this.apurados().filter((candidato) => cargo === 'TODOS' || candidato.cargo === cargo);
  }

  protected visiveis() {
    const id = this.filtroId();
    return this.porCargo().filter((candidato) => !id || candidato.id === id);
  }

  protected loginAtual() {
    return lerSessao()?.matricula ?? '';
  }

  rotuloPerfil(perfil: UsuarioAcesso['perfil']) {
    return perfil === 'ADMIN' ? 'Administrador' : 'Mesário';
  }

  cargo(cargo: Cargo) {
    if (cargo === 'PRESBITERO') return 'Presbítero';
    if (cargo === 'DIACONO') return 'Diácono';
    return 'Chapa';
  }

  filtrarCargo(cargo: 'TODOS' | Cargo) {
    this.filtroCargo.set(cargo);
    this.filtroId.set('');
  }

  largura(candidato: Candidato) {
    const totalDe = (item: Candidato) => (item.sim ?? 0) + (item.nao ?? 0) + (item.branco ?? 0);
    const maximo = Math.max(1, ...this.visiveis().map(totalDe));
    const total = totalDe(candidato);
    return total ? (total / maximo) * 100 : 100;
  }

  parte(valor: number, candidato: Candidato) {
    const total = (candidato.sim ?? 0) + (candidato.nao ?? 0) + (candidato.branco ?? 0);
    return total ? (valor / total) * 100 : 0;
  }

  async carregar() {
    try {
      const eleicao = await api<{ id: string; titulo: string; hash_zeresima: string | null }>('/eleicoes/atual');
      this.id = eleicao.id;
      this.titulo.set(eleicao.titulo);
      this.hashZeresima.set(eleicao.hash_zeresima);
      this.andamento.set(await api(`/admin/eleicoes/${this.id}/andamento`));
      this.urnas.set(await api(`/admin/eleicoes/${this.id}/urnas`));
      this.listaCandidatos.set(await api(`/admin/eleicoes/${this.id}/candidatos`));
      if (this.status() === 'APURADA') {
        const boletim = await api<{ totais: Totais }>(`/eleicoes/${this.id}/boletim`);
        this.montar(boletim.totais);
        this.erro.set('');
      }
    } catch (error) {
      this.erro.set(error instanceof Error ? error.message : 'erro');
    }
  }

  async carregarUsuarios() {
    try {
      this.usuarios.set(await api<UsuarioAcesso[]>('/admin/usuarios'));
    } catch (error) {
      this.erro.set(error instanceof Error ? error.message : 'erro');
    }
  }

  async criarUsuario() {
    this.erro.set('');
    try {
      await api('/admin/usuarios', {
        method: 'POST',
        body: JSON.stringify({
          nome: this.nomeUsuario,
          login: this.loginUsuario,
          senha: this.senhaUsuario,
          perfil: this.perfilUsuario,
        }),
      });
      this.nomeUsuario = '';
      this.loginUsuario = '';
      this.senhaUsuario = '';
      this.perfilUsuario = 'MESARIO';
      await this.carregarUsuarios();
    } catch (error) {
      this.erro.set(error instanceof Error ? error.message : 'erro');
    }
  }

  async redefinirSenha(usuario: UsuarioAcesso) {
    this.erro.set('');
    try {
      await api(`/admin/usuarios/${usuario.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ senha: this.senhas[usuario.id] ?? '' }),
      });
      this.senhas[usuario.id] = '';
      await this.carregarUsuarios();
    } catch (error) {
      this.erro.set(error instanceof Error ? error.message : 'erro');
    }
  }

  async alternarUsuario(usuario: UsuarioAcesso) {
    this.erro.set('');
    try {
      await api(`/admin/usuarios/${usuario.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ ativo: !usuario.ativo }),
      });
      await this.carregarUsuarios();
    } catch (error) {
      this.erro.set(error instanceof Error ? error.message : 'erro');
    }
  }

  async cadastrar() {
    this.erro.set('');
    try {
      await api(`/admin/eleicoes/${this.id}/urnas`, {
        method: 'POST',
        body: JSON.stringify({ identificador: this.identificador, local: this.local }),
      });
      this.identificador = '';
      this.local = '';
      await this.carregar();
    } catch (error) {
      this.erro.set(error instanceof Error ? error.message : 'erro');
    }
  }

  lerFoto(evento: Event) {
    const arquivo = (evento.target as HTMLInputElement).files?.[0];
    if (!arquivo) {
      this.fotoData = '';
      return;
    }
    void prepararFoto(arquivo)
      .then((foto) => {
        this.fotoData = foto;
      })
      .catch(() => {
        this.fotoData = '';
        this.erro.set('não foi possível ler a foto');
      });
  }

  foto(caminho: string) {
    return `${apiBase()}/${caminho}`;
  }

  adicionarIntegrante() {
    this.integrantesForm = [...this.integrantesForm, { nome: '', cargo: '', fotoData: '', fotoUrl: null }];
  }

  removerIntegrante(indice: number) {
    this.integrantesForm = this.integrantesForm.filter((_, atual) => atual !== indice);
  }

  lerFotoIntegrante(evento: Event, indice: number) {
    const arquivo = (evento.target as HTMLInputElement).files?.[0];
    const pessoa = this.integrantesForm[indice];
    if (!pessoa || !arquivo) return;
    void prepararFoto(arquivo)
      .then((foto) => {
        pessoa.fotoData = foto;
        this.integrantesForm = [...this.integrantesForm];
      })
      .catch(() => {
        this.erro.set('não foi possível ler a foto');
      });
  }

  editar(candidato: Candidato) {
    this.editandoId = candidato.id;
    this.nomeCandidato = candidato.nome;
    this.cargoCandidato = candidato.cargo;
    this.fotoData = '';
    this.fotoAtual = candidato.fotoUrl ?? null;
    this.integrantesForm = (candidato.integrantes ?? []).map((pessoa) => ({
      nome: pessoa.nome,
      cargo: pessoa.cargo,
      fotoData: '',
      fotoUrl: pessoa.fotoUrl ?? null,
    }));
  }

  cancelarEdicao() {
    this.editandoId = null;
    this.nomeCandidato = '';
    this.cargoCandidato = 'PRESBITERO';
    this.fotoData = '';
    this.fotoAtual = null;
    this.integrantesForm = [];
  }

  async salvarCandidato() {
    this.erro.set('');
    try {
      const corpo = {
        nome: this.nomeCandidato,
        cargo: this.cargoCandidato,
        fotoBase64: this.fotoData || undefined,
        integrantes:
          this.cargoCandidato === 'CHAPA'
            ? this.integrantesForm.map((pessoa) => ({
                nome: pessoa.nome,
                cargo: pessoa.cargo,
                fotoBase64: pessoa.fotoData || undefined,
                fotoUrl: pessoa.fotoUrl,
              }))
            : [],
      };
      const caminho = this.editandoId
        ? `/admin/eleicoes/${this.id}/candidatos/${this.editandoId}`
        : `/admin/eleicoes/${this.id}/candidatos`;
      await api(caminho, { method: this.editandoId ? 'PATCH' : 'POST', body: JSON.stringify(corpo) });
      this.cancelarEdicao();
      await this.carregar();
    } catch (error) {
      this.erro.set(error instanceof Error ? error.message : 'erro');
    }
  }

  async mover(candidatoId: string, direcao: -1 | 1) {
    this.erro.set('');
    const lista = this.listaCandidatos();
    const indice = lista.findIndex((candidato) => candidato.id === candidatoId);
    const destino = indice + direcao;
    if (indice < 0 || destino < 0 || destino >= lista.length) return;
    const ids = lista.map((candidato) => candidato.id);
    const [id] = ids.splice(indice, 1);
    ids.splice(destino, 0, id);
    try {
      this.listaCandidatos.set(await api(`/admin/eleicoes/${this.id}/candidatos/ordem`, {
        method: 'PATCH',
        body: JSON.stringify({ ids }),
      }));
    } catch (error) {
      this.erro.set(error instanceof Error ? error.message : 'erro');
    }
  }

  async removerCandidato(candidatoId: string) {
    this.erro.set('');
    try {
      await api(`/admin/eleicoes/${this.id}/candidatos/${candidatoId}`, { method: 'DELETE' });
      await this.carregar();
    } catch (error) {
      this.erro.set(error instanceof Error ? error.message : 'erro');
    }
  }

  async remover(urnaId: string) {
    this.erro.set('');
    try {
      await api(`/admin/eleicoes/${this.id}/urnas/${urnaId}`, { method: 'DELETE' });
      await this.carregar();
    } catch (error) {
      this.erro.set(error instanceof Error ? error.message : 'erro');
    }
  }

  async zeresima() {
    await this.enviar(`/admin/eleicoes/${this.id}/zeresima`, '{}');
  }

  async abrir() {
    await this.enviar(`/admin/eleicoes/${this.id}/abrir`, '{}');
  }

  async encerrar() {
    await this.enviar(`/admin/eleicoes/${this.id}/encerrar`, JSON.stringify({ senha: this.senha }));
    if (!this.erro()) this.cancelarEncerramento();
  }

  async apurar() {
    this.erro.set('');
    try {
      const resposta = await api<{ totais: Totais }>(`/admin/eleicoes/${this.id}/apurar`, {
        method: 'POST',
        body: '{}',
      });
      this.montar(resposta.totais);
      await this.carregar();
    } catch (error) {
      this.erro.set(error instanceof Error ? error.message : 'erro');
    }
  }

  cancelarEncerramento() {
    this.confirmando.set(false);
    this.senha = '';
  }

  sair() {
    sair();
    void this.router.navigateByUrl('/');
  }

  private async enviar(caminho: string, body: string) {
    this.erro.set('');
    try {
      await api(caminho, { method: 'POST', body });
      await this.carregar();
    } catch (error) {
      this.erro.set(error instanceof Error ? error.message : 'erro');
    }
  }

  private montar(totais: Totais) {
    this.comparecimento.set(totais.comparecimento);
    this.apurados.set(totais.candidatos);
  }
}

interface PreparoAuditoria {
  status: string;
  votos: number;
  papeisAceitos: number;
  boletimPublicado: boolean;
  conciliacaoOk: boolean;
  urnas: { identificador: string; local: string | null; votos: number }[];
}

interface PapelAceito {
  codigo: string;
  linhas: string[];
}

interface UrnaApurada {
  identificador: string;
  local: string | null;
  votos: number;
  candidatos: Candidato[];
}

interface BoletimPublicado {
  totais: {
    titulo: string;
    comparecimento: number;
    papeisAceitos: number;
    candidatos: Candidato[];
    urnas?: UrnaApurada[];
  };
  hash: string;
  assinatura: string;
  algoritmo: string;
  geradoEm: string;
  urnas?: UrnaApurada[];
}

@Component({
  selector: 'app-auditor',
  imports: [FormsModule, MatButton, MatCard, MatCardContent, MatFormField, MatLabel, MatInput],
  template: `
    <main class="auditoria mx-auto mt-4 max-w-3xl px-4">
      <mat-card class="no-print">
        <mat-card-content class="flex flex-col gap-4">
          <header class="flex items-center justify-between gap-4">
            <div>
              <h1 class="m-0 text-2xl">Auditoria</h1>
              @if (preparo(); as dados) {
                <p class="m-0 text-sm">Eleição {{ fase(dados.status) }}</p>
              }
            </div>
            <button mat-stroked-button type="button" (click)="sair()">Sair</button>
          </header>
          <section class="flex flex-col gap-2 rounded-lg border border-neutral-200 p-3">
            <button mat-flat-button color="primary" type="button" (click)="integridade()">Verificar cadeia</button>
            <p class="m-0 text-sm">Pode usar agora, em qualquer fase. Percorre o registro de auditoria e aponta o primeiro elo quebrado.</p>
          </section>
          <section class="flex flex-col gap-2 rounded-lg border border-neutral-200 p-3">
            @if (!confirmandoPapeis()) {
              <button mat-flat-button color="primary" type="button" (click)="pedirSenha()" [disabled]="!podeConciliar()">Conciliar papéis</button>
            } @else {
              <form class="flex flex-col gap-2" (ngSubmit)="confirmarPapeis()">
                <p class="m-0 text-sm">Digite a senha do auditor para confirmar. Com a senha certa, os papéis aceitos aparecem.</p>
                <mat-form-field appearance="outline" class="w-full" subscriptSizing="dynamic">
                  <mat-label>Senha do auditor</mat-label>
                  <input matInput name="senhaAuditor" type="password" [(ngModel)]="senha" autocomplete="current-password" />
                </mat-form-field>
                <div class="flex flex-wrap gap-2">
                  <button mat-flat-button color="primary" type="submit">Confirmar papéis</button>
                  <button mat-stroked-button type="button" (click)="cancelarPapeis()">Cancelar</button>
                </div>
              </form>
            }
            @if (erro()) { <p class="aviso" role="alert">{{ erro() }}</p> }
            <p class="m-0 text-sm">{{ textoConciliar() }}</p>
            @if (preparo(); as dados) {
              @if (dados.urnas.length) {
                <ul class="m-0 list-disc pl-5 text-sm">
                  @for (urna of dados.urnas; track urna.identificador) {
                    <li>{{ urna.identificador }}{{ urna.local ? ' · ' + urna.local : '' }}: {{ quantidade(urna.votos) }}</li>
                  }
                </ul>
              } @else {
                <p class="m-0 text-sm">Nenhuma urna cadastrada.</p>
              }
              <p class="m-0 text-sm">Total nas urnas: {{ quantidade(dados.votos) }}. Papéis aceitos no sistema: {{ dados.papeisAceitos }}.</p>
            }
            @if (papeis().length || conciliacao()) {
              <p class="m-0 text-sm">{{ textoPapeis() }}</p>
              <ul class="m-0 flex list-none flex-col gap-2 p-0">
                @for (papel of papeis(); track papel.codigo) {
                  <li class="rounded-lg border border-neutral-200 px-3 py-2 text-sm">
                    <strong>{{ papel.codigo }}</strong>
                    @for (linha of papel.linhas; track linha) {
                      <p class="m-0">{{ linha }}</p>
                    }
                  </li>
                }
              </ul>
            }
          </section>
          <section class="flex flex-col gap-2 rounded-lg border border-neutral-200 p-3">
            <button mat-stroked-button type="button" (click)="conciliar(true)" [disabled]="!podeDivergir()">Induzir divergência</button>
            <p class="m-0 text-sm">{{ textoDivergir() }}</p>
          </section>
          <section class="flex flex-col gap-2 rounded-lg border border-neutral-200 p-3">
            <button mat-flat-button color="primary" type="button" (click)="boletim()" [disabled]="!podeBoletim()">Boletim</button>
            <p class="m-0 text-sm">{{ textoBoletim() }}</p>
          </section>
          @if (saida()) { <pre class="overflow-auto rounded-lg bg-slate-900 p-4 text-slate-200">{{ saida() }}</pre> }
        </mat-card-content>
      </mat-card>
      @if (boletimDoc(); as doc) {
        <article class="boletim-a4" id="boletim-auditoria">
          <h2>BOLETIM DE URNA</h2>
          <p>{{ doc.totais.titulo }}</p>
          <p>Gerado em {{ quando(doc.geradoEm) }}</p>
          @for (item of doc.totais.candidatos; track item.id) {
            <p>{{ item.nome }} ({{ cargo(item.cargo) }}): Sim {{ item.sim ?? 0 }} · Não {{ item.nao ?? 0 }} · Branco {{ item.branco ?? 0 }}</p>
          }
          <p>Comparecimento: {{ doc.totais.comparecimento }}</p>
          <p>Papéis aceitos: {{ doc.totais.papeisAceitos }}</p>
          @for (urna of doc.urnas ?? doc.totais.urnas ?? []; track urna.identificador) {
            <h3>{{ urna.identificador }}{{ urna.local ? ' · ' + urna.local : '' }} · {{ urna.votos }} {{ urna.votos === 1 ? 'voto' : 'votos' }}</h3>
            @for (item of urna.candidatos; track item.id) {
              <p>{{ item.nome }} ({{ cargo(item.cargo) }}): Sim {{ item.sim ?? 0 }} · Não {{ item.nao ?? 0 }} · Branco {{ item.branco ?? 0 }}</p>
            }
          }
          <p class="miudo">Hash: {{ doc.hash }}</p>
          <p class="miudo">Assinatura {{ doc.algoritmo }}: {{ doc.assinatura }}</p>
          <p class="linha-assinatura">Mesário</p>
          <p class="linha-assinatura">Presidente</p>
          <p class="linha-assinatura">Secretário</p>
          <button class="no-print" mat-flat-button color="primary" type="button" (click)="imprimirBoletim()">Imprimir A4</button>
        </article>
      }
    </main>
  `,
})
export class Auditor {
  private id = '';
  senha = '';
  protected readonly saida = signal('');
  protected readonly erro = signal('');
  protected readonly preparo = signal<PreparoAuditoria | null>(null);
  protected readonly confirmandoPapeis = signal(false);
  protected readonly papeis = signal<PapelAceito[]>([]);
  protected readonly conciliacao = signal('');
  protected readonly boletimDoc = signal<BoletimPublicado | null>(null);

  constructor(private readonly router: Router) {
    if (lerSessao()?.perfil !== 'AUDITOR') void this.router.navigateByUrl('/');
    else void this.preparar();
  }

  async preparar() {
    this.id = (await api<{ id: string }>('/eleicoes/atual')).id;
    await this.carregarPreparo();
  }

  fase(status: string) {
    if (status === 'CONFIGURADA') return 'configurada';
    if (status === 'ABERTA') return 'aberta';
    if (status === 'ENCERRADA') return 'encerrada';
    if (status === 'APURADA') return 'apurada';
    return status.toLowerCase();
  }

  quantidade(votos: number) {
    return votos === 1 ? '1 voto' : `${votos} votos`;
  }

  podeConciliar() {
    const status = this.preparo()?.status;
    return status === 'ENCERRADA' || status === 'APURADA';
  }

  podeDivergir() {
    return this.podeConciliar() && (this.preparo()?.papeisAceitos ?? 0) > 0;
  }

  podeBoletim() {
    return this.preparo()?.boletimPublicado === true;
  }

  textoConciliar() {
    const dados = this.preparo();
    if (!dados) return 'Carregando a quantidade de votos das urnas.';
    if (!this.podeConciliar()) {
      return `A eleição está ${this.fase(dados.status)}. Peça ao administrador para encerrá-la. Os códigos dos votos impressos só ficam disponíveis depois do encerramento. A lista abaixo é a quantidade de papéis que cada urna precisa entregar.`;
    }
    if (dados.votos !== dados.papeisAceitos) {
      return 'A eleição já está encerrada. Abra as urnas e separe os votos impressos. A quantidade de papéis aceitos ainda difere dos votos depositados; a apuração exige que os dois números sejam iguais.';
    }
    return 'Pode usar. Abra cada urna e separe os votos impressos. O botão pede a senha do auditor. Com a senha certa, os papéis aceitos aparecem e a conciliação compara com o registro digital.';
  }

  textoPapeis() {
    const n = this.papeis().length;
    const estado = this.conciliacao() === 'OK' ? 'sem divergência' : 'com divergência';
    if (!n) return `Nenhum papel aceito apareceu. Conciliação ${estado}.`;
    const quantidade = n === 1 ? '1 papel apareceu' : `${n} papéis apareceram`;
    return `${quantidade}. Conciliação ${estado}.`;
  }

  cargo(cargo: Cargo) {
    if (cargo === 'PRESBITERO') return 'Presbítero';
    if (cargo === 'DIACONO') return 'Diácono';
    return 'Chapa';
  }

  quando(iso: string) {
    return new Date(iso).toLocaleString('pt-BR');
  }

  pedirSenha() {
    if (!this.podeConciliar()) return;
    this.erro.set('');
    this.confirmandoPapeis.set(true);
  }

  cancelarPapeis() {
    this.confirmandoPapeis.set(false);
    this.senha = '';
    this.erro.set('');
  }

  textoDivergir() {
    const dados = this.preparo();
    if (!dados) return 'Carregando.';
    if (!this.podeConciliar()) {
      return 'Espere o administrador encerrar a eleição. Este botão usa os mesmos códigos da conciliação.';
    }
    if (dados.papeisAceitos < 1) {
      return 'A eleição está encerrada sem voto impresso aceito. Este botão precisa de pelo menos um papel aceito para alterar a assinatura.';
    }
    return 'Pode usar. Altera de propósito a assinatura do primeiro papel aceito para a conciliação acusar divergência e bloquear a apuração. Serve para demonstração.';
  }

  textoBoletim() {
    const dados = this.preparo();
    if (!dados) return 'Carregando.';
    if (dados.boletimPublicado) return 'Pode usar. O administrador já publicou o boletim na apuração. O botão abre a folha A4 com os totais, o hash e a assinatura.';
    if (!dados.conciliacaoOk) {
      return 'Ainda falta conciliar os papéis sem divergência. Depois disso, o administrador apura a eleição e o boletim passa a existir aqui.';
    }
    return 'A conciliação já está em ordem. Peça ao administrador para apurar a eleição. O boletim só aparece depois dessa apuração.';
  }

  async integridade() {
    await this.executar('/auditoria/verificar-integridade');
  }

  async boletim() {
    if (!this.podeBoletim()) return;
    this.erro.set('');
    try {
      this.boletimDoc.set(await api<BoletimPublicado>(`/eleicoes/${this.id}/boletim`));
      this.saida.set('');
    } catch (error) {
      this.boletimDoc.set(null);
      this.saida.set(error instanceof Error ? error.message : 'erro');
    }
  }

  imprimirBoletim() {
    window.print();
  }

  async confirmarPapeis() {
    if (!this.podeConciliar()) return;
    this.erro.set('');
    try {
      const resposta = await api<{ status: string; papeis: PapelAceito[] }>(
        `/auditoria/eleicoes/${this.id}/papeis`,
        { method: 'POST', body: JSON.stringify({ senha: this.senha }) },
      );
      this.papeis.set(resposta.papeis);
      this.conciliacao.set(resposta.status);
      this.senha = '';
      this.confirmandoPapeis.set(false);
      await this.carregarPreparo();
    } catch (error) {
      this.papeis.set([]);
      this.conciliacao.set('');
      this.erro.set(error instanceof Error ? error.message : 'erro');
    }
  }

  async conciliar(divergir: boolean) {
    if (divergir ? !this.podeDivergir() : !this.podeConciliar()) return;
    try {
      const itens = await api<{ codigoValidacao: string; assinatura: string }[]>(
        `/auditoria/eleicoes/${this.id}/codigos-aceitos`,
      );
      if (divergir && itens[0]) itens[0] = { ...itens[0], assinatura: `${itens[0].assinatura}\nDIVERGENTE` };
      this.saida.set(JSON.stringify(await api('/auditoria/conciliacao', {
        method: 'POST',
        body: JSON.stringify({ eleicaoId: this.id, modo: 'COMPLETO', itens }),
      }), null, 2));
      await this.carregarPreparo();
    } catch (error) {
      this.saida.set(error instanceof Error ? error.message : 'erro');
    }
  }

  private async carregarPreparo() {
    this.preparo.set(await api<PreparoAuditoria>(`/auditoria/eleicoes/${this.id}/preparo`));
  }

  sair() {
    sair();
    void this.router.navigateByUrl('/');
  }

  private async executar(caminho: string) {
    try {
      this.saida.set(JSON.stringify(await api(caminho), null, 2));
    } catch (error) {
      this.saida.set(error instanceof Error ? error.message : 'erro');
    }
  }
}

@Component({
  selector: 'app-validador',
  imports: [FormsModule, MatButton, MatCard, MatCardContent, MatFormField, MatLabel, MatInput],
  template: `
    <main class="mx-auto mt-4 max-w-lg px-4">
      <mat-card>
        <mat-card-content class="flex flex-col gap-4">
          <h1 class="m-0 text-2xl">Validador do voto impresso</h1>
          <form class="flex flex-col gap-2" (ngSubmit)="validar()">
            <mat-form-field appearance="outline" class="w-full" subscriptSizing="dynamic">
              <mat-label>Código</mat-label>
              <input matInput name="codigo" [(ngModel)]="codigo" />
            </mat-form-field>
            <button mat-flat-button color="primary" type="submit">Consultar</button>
          </form>
          @if (saida()) { <pre class="overflow-auto rounded-lg bg-slate-900 p-4 text-slate-200">{{ saida() }}</pre> }
        </mat-card-content>
      </mat-card>
    </main>
  `,
})
export class Validador {
  codigo = '';
  protected readonly saida = signal('');

  async validar() {
    try {
      this.saida.set(JSON.stringify(await api(`/publico/voto-impresso/${this.codigo.trim()}`), null, 2));
    } catch (error) {
      this.saida.set(error instanceof Error ? error.message : 'erro');
    }
  }
}

function prepararFoto(arquivo: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const imagem = new Image();
    const url = URL.createObjectURL(arquivo);
    imagem.onload = () => {
      URL.revokeObjectURL(url);
      const maximo = 1280;
      const escala = Math.min(1, maximo / Math.max(imagem.width, imagem.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(imagem.width * escala));
      canvas.height = Math.max(1, Math.round(imagem.height * escala));
      const contexto = canvas.getContext('2d');
      if (!contexto) {
        reject(new Error('foto'));
        return;
      }
      contexto.drawImage(imagem, 0, 0, canvas.width, canvas.height);
      resolve(canvas.toDataURL('image/jpeg', 0.82));
    };
    imagem.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('foto'));
    };
    imagem.src = url;
  });
}
