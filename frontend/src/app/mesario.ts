import { Component, OnDestroy, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButton } from '@angular/material/button';
import { MatCard, MatCardContent } from '@angular/material/card';
import { MatFormField, MatLabel } from '@angular/material/form-field';
import { MatInput } from '@angular/material/input';
import { MatOption, MatSelect } from '@angular/material/select';
import { api, gravarSessao, lerSessao, sair } from './api';

interface UrnaCadastrada {
  identificador: string;
  local: string | null;
  logada?: boolean;
  etapa?: string | null;
  indice?: number;
  total?: number;
}

@Component({
  selector: 'app-mesario',
  imports: [FormsModule, MatCard, MatCardContent, MatFormField, MatLabel, MatInput, MatSelect, MatOption, MatButton],
  template: `
    <main class="mx-auto mt-4 max-w-lg px-4">
      <mat-card>
        <mat-card-content class="flex flex-col gap-4">
          <header class="flex items-center justify-between gap-4">
            <h1 class="m-0 text-2xl">Mesa do mesário</h1>
            @if (autenticado()) { <button mat-stroked-button type="button" (click)="encerrar()">Sair</button> }
          </header>
          @if (!autenticado()) {
            <form class="flex flex-col gap-2" (ngSubmit)="entrar()">
              <mat-form-field appearance="outline" class="w-full" subscriptSizing="dynamic">
                <mat-label>Login</mat-label>
                <input matInput name="login" [(ngModel)]="login" autocomplete="username" />
              </mat-form-field>
              <mat-form-field appearance="outline" class="w-full" subscriptSizing="dynamic">
                <mat-label>Senha</mat-label>
                <input matInput name="senha" type="password" [(ngModel)]="senha" autocomplete="current-password" />
              </mat-form-field>
              <button mat-flat-button color="primary" type="submit">Entrar</button>
            </form>
          } @else {
            <form class="flex flex-col gap-2" (ngSubmit)="liberar()">
              <mat-form-field appearance="outline" class="w-full" subscriptSizing="dynamic">
                <mat-label>Urna</mat-label>
                <mat-select name="urna" [(ngModel)]="identificador">
                  @for (urna of urnas(); track urna.identificador) {
                    <mat-option [value]="urna.identificador">{{ urna.identificador }}{{ urna.local ? ' — ' + urna.local : '' }}</mat-option>
                  }
                </mat-select>
              </mat-form-field>
              <mat-form-field appearance="outline" class="w-full" subscriptSizing="dynamic">
                <mat-label>CPF do eleitor</mat-label>
                <input matInput name="cpf" [(ngModel)]="cpf" inputmode="numeric" autocomplete="off" />
              </mat-form-field>
              <button mat-flat-button color="primary" type="submit">Liberar urna</button>
            </form>
            <p class="rounded border border-neutral-300 bg-neutral-50 px-3 py-3 text-lg" role="status">{{ passo() }}</p>
            <p>A pessoa não precisa estar cadastrada. A liberação vai para a urna escolhida.</p>
          }
          @if (aviso()) { <p role="status">{{ aviso() }}</p> }
          @if (erro()) { <p class="aviso" role="alert">{{ erro() }}</p> }
        </mat-card-content>
      </mat-card>
    </main>
  `,
})
export class Mesario implements OnDestroy {
  login = 'mesario';
  senha = 'mesario123';
  cpf = '';
  identificador = '';
  protected readonly autenticado = signal(lerSessao()?.perfil === 'MESARIO');
  protected readonly urnas = signal<UrnaCadastrada[]>([]);
  protected readonly aviso = signal('');
  protected readonly erro = signal('');
  private eleicaoId = '';
  private relogio?: ReturnType<typeof setInterval>;

  constructor() {
    if (this.autenticado()) void this.carregarUrnas();
  }

  ngOnDestroy() {
    if (this.relogio) clearInterval(this.relogio);
  }

  async entrar() {
    this.erro.set('');
    try {
      const resposta = await api<{ accessToken: string; nome: string; matricula: string; perfil: string }>(
        '/auth/login',
        { method: 'POST', body: JSON.stringify({ login: this.login, senha: this.senha }) },
      );
      if (resposta.perfil !== 'MESARIO') throw new Error('use o login do mesário');
      gravarSessao(resposta);
      this.autenticado.set(true);
      await this.carregarUrnas();
    } catch (error) {
      this.erro.set(error instanceof Error ? error.message : 'falha no login');
    }
  }

  async liberar() {
    this.erro.set('');
    this.aviso.set('');
    try {
      if (!this.eleicaoId) {
        this.eleicaoId = (await api<{ id: string }>('/eleicoes/atual')).id;
      }
      if (!this.identificador) throw new Error('escolha a urna');
      await api(`/mesario/eleicoes/${this.eleicaoId}/liberar`, {
        method: 'POST',
        body: JSON.stringify({ cpf: this.cpf, identificador: this.identificador }),
      });
      this.aviso.set('Urna liberada.');
      this.cpf = '';
    } catch (error) {
      this.erro.set(error instanceof Error ? error.message : 'falha ao liberar');
    }
  }

  encerrar() {
    sair();
    this.autenticado.set(false);
    if (this.relogio) clearInterval(this.relogio);
    this.relogio = undefined;
  }

  protected passo() {
    const urna = this.urnas().find((item) => item.identificador === this.identificador);
    if (!urna?.logada) return 'Aguardando a urna';
    if (urna.etapa === 'candidato' && urna.indice && urna.total) return `Candidato ${urna.indice} de ${urna.total}`;
    if (urna.etapa === 'confirmacao') return 'Tela de confirmação';
    if (urna.etapa === 'validacao') return 'Validação do voto';
    if (urna.etapa === 'final') return 'Tela final';
    if (urna.etapa === 'boletim') return 'Boletim de urna';
    if (urna.etapa === 'abertura') return 'Zerésima';
    return 'Aguardando liberação';
  }

  private async carregarUrnas() {
    await this.atualizarUrnas();
    if (this.relogio) return;
    this.relogio = setInterval(() => void this.atualizarUrnas(), 1000);
  }

  private async atualizarUrnas() {
    try {
      const lista = await api<UrnaCadastrada[]>('/urnas');
      this.urnas.set(lista);
      if (!this.identificador || !lista.some((urna) => urna.identificador === this.identificador)) {
        this.identificador = lista[0]?.identificador ?? '';
      }
    } catch (error) {
      if (!this.urnas().length) this.erro.set(error instanceof Error ? error.message : 'falha ao carregar as urnas');
    }
  }
}
