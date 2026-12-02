import { Component, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButton } from '@angular/material/button';
import { MatCard, MatCardContent } from '@angular/material/card';
import { MatFormField, MatLabel } from '@angular/material/form-field';
import { MatInput } from '@angular/material/input';
import { Router, RouterLink } from '@angular/router';
import { api, gravarSessao } from './api';

@Component({
  selector: 'app-login',
  imports: [FormsModule, RouterLink, MatCard, MatCardContent, MatFormField, MatLabel, MatInput, MatButton],
  template: `
    <main class="mx-auto mt-4 max-w-lg px-4">
      <mat-card>
        <mat-card-content class="flex flex-col gap-4">
          <p class="m-0 text-sm text-[#308050]">Justiça da associação</p>
          <h1 class="m-0 text-2xl">Identificação</h1>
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
          @if (erro()) { <p class="aviso" role="alert">{{ erro() }}</p> }
          <aside class="text-sm">
            <p>Demonstração</p>
            <ul class="list-disc space-y-1 pl-5">
              <li>Admin: admin / admin123</li>
              <li><a routerLink="/mesario">Máquina do mesário</a>: mesario / mesario123</li>
              <li>Auditor: auditor / auditor123</li>
              <li><a routerLink="/urna/SECAO-1">Urna</a> em tela cheia, liberada pelo CPF</li>
            </ul>
          </aside>
        </mat-card-content>
      </mat-card>
    </main>
  `,
})
export class Login {
  login = '';
  senha = '';
  protected readonly erro = signal('');

  constructor(private readonly router: Router) {}

  async entrar() {
    this.erro.set('');
    try {
      const resposta = await api<{
        accessToken: string;
        nome: string;
        matricula: string;
        perfil: string;
      }>('/auth/login', {
        method: 'POST',
        body: JSON.stringify({ login: this.login, senha: this.senha }),
      });
      gravarSessao(resposta);
      const destino =
        resposta.perfil === 'ADMIN' ? '/admin' : resposta.perfil === 'AUDITOR' ? '/auditor' : resposta.perfil === 'MESARIO' ? '/mesario' : '';
      if (!destino) {
        this.erro.set('O eleitor vota na urna, depois que o mesário libera o CPF.');
        return;
      }
      await this.router.navigateByUrl(destino);
    } catch (error) {
      this.erro.set(error instanceof Error ? error.message : 'falha no login');
    }
  }
}
