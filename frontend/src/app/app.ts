import { Component, signal } from '@angular/core';
import { NavigationEnd, Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { lerSessao, sair, type Sessao } from './api';
import { VERSAO } from './versao';

function ajustarPaginaTermica() {
  let estilo = document.getElementById('pagina-termica');
  if (!(estilo instanceof HTMLStyleElement)) {
    estilo = document.createElement('style');
    estilo.id = 'pagina-termica';
    document.head.appendChild(estilo);
  }
  if (document.documentElement.classList.contains('folha-a4')) {
    estilo.textContent = '';
    return;
  }
  const cupom = document.querySelector('.cupom');
  const px = cupom instanceof HTMLElement ? cupom.offsetHeight : 400;
  const mm = Math.max(50, Math.ceil((px * 25.4) / 96) + 8);
  estilo.textContent = `@page { size: 80mm ${mm}mm; margin: 2mm; }`;
}

interface ItemMenu {
  rotulo: string;
  rota: string;
  icone: string;
  exato: boolean;
}

@Component({
  imports: [RouterOutlet, RouterLink, RouterLinkActive],
  selector: 'app-root',
  template: `
    @if (!quiosque()) {
      <div class="app-shell">
        <aside class="menu" [class.recolhido]="recolhido()">
          <div class="menu-topo">
            <a class="menu-logo" routerLink="/" aria-label="Igreja Congregacional Zona Sul">
              <img src="logo.jpg" alt="" />
            </a>
            <button type="button" class="menu-toggle" (click)="alternar()" [attr.aria-expanded]="!recolhido()" aria-label="Recolher ou expandir o menu">
              <span class="material-icons">{{ recolhido() ? 'chevron_right' : 'chevron_left' }}</span>
            </button>
          </div>
          <nav class="menu-nav" aria-label="Principal">
            @for (item of itens(); track item.rota) {
              <a [routerLink]="item.rota" routerLinkActive="ativo" [routerLinkActiveOptions]="{ exact: item.exato }" [attr.title]="recolhido() ? item.rotulo : null">
                <span class="material-icons" aria-hidden="true">{{ item.icone }}</span>
                <span class="rotulo">{{ item.rotulo }}</span>
              </a>
            }
          </nav>
          <div class="menu-rodape">
            <div class="menu-usuario">
              <span class="material-icons" aria-hidden="true">account_circle</span>
              <span class="rotulo">
                <strong>{{ sessao()?.nome || 'Visitante' }}</strong>
                <small>{{ sessao()?.perfil || 'Sem sessão' }}</small>
              </span>
              @if (sessao()) {
                <button type="button" class="menu-sair" (click)="encerrar()" aria-label="Sair">
                  <span class="material-icons">logout</span>
                </button>
              }
            </div>
            <p class="menu-versao">v{{ versao }}</p>
          </div>
        </aside>
        <div class="app-conteudo">
          <router-outlet />
        </div>
      </div>
    } @else {
      <router-outlet />
    }
  `,
})
export class App {
  protected readonly versao = VERSAO;
  protected readonly quiosque = signal(location.pathname.startsWith('/urna'));
  protected readonly recolhido = signal(false);
  protected readonly sessao = signal<Sessao | null>(lerSessao());
  private readonly catalogo = {
    login: { rotulo: 'Login', rota: '/', icone: 'login', exato: true },
    mesario: { rotulo: 'Mesário', rota: '/mesario', icone: 'badge', exato: false },
    admin: { rotulo: 'Administração', rota: '/admin', icone: 'admin_panel_settings', exato: false },
    auditor: { rotulo: 'Auditoria', rota: '/auditor', icone: 'fact_check', exato: false },
    validador: { rotulo: 'Validador', rota: '/validar', icone: 'verified', exato: false },
    urna: { rotulo: 'Urna', rota: '/urna/SECAO-1', icone: 'how_to_vote', exato: false },
  };

  constructor(private readonly router: Router) {
    this.aplicarRota(this.router.url);
    this.router.events.subscribe((evento) => {
      if (evento instanceof NavigationEnd) this.aplicarRota(evento.urlAfterRedirects);
    });
    window.addEventListener('beforeprint', ajustarPaginaTermica);
  }

  protected itens(): ItemMenu[] {
    const perfil = this.sessao()?.perfil;
    if (perfil === 'ADMIN') return [this.catalogo.admin];
    if (perfil === 'MESARIO') return [this.catalogo.mesario, this.catalogo.urna];
    if (perfil === 'AUDITOR') return [this.catalogo.auditor, this.catalogo.validador];
    return [this.catalogo.login, this.catalogo.validador];
  }

  private aplicarRota(url: string) {
    this.quiosque.set(url.startsWith('/urna'));
    this.sessao.set(lerSessao());
    const caminho = url.split('?')[0];
    document.documentElement.classList.toggle('folha-a4', caminho.startsWith('/admin') || caminho.startsWith('/auditor'));
    if (this.sessao()?.perfil === 'MESARIO' && !caminho.startsWith('/mesario') && !caminho.startsWith('/urna')) {
      void this.router.navigateByUrl('/mesario');
    }
  }

  protected alternar() {
    this.recolhido.update((valor) => !valor);
  }

  protected async encerrar() {
    sair();
    this.sessao.set(null);
    await this.router.navigateByUrl('/');
  }
}
