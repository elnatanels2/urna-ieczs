import { Injectable, NgZone } from '@angular/core';
import qz from 'qz-tray';
import { EscPosBuilder } from './esc-pos-builder';
import { CHAVE_CERTIFICADO, CHAVE_IMPRESSORA, CHAVE_PRIVADA, IMPRESSORA_PADRAO } from './impressora.config';
import { assinarSha512 } from './assinatura';

export class QzIndisponivelError extends Error {
  constructor() {
    super('O QZ Tray não está aberto. Abra o aplicativo neste computador.');
    this.name = 'QzIndisponivelError';
  }
}

export class ImpressoraNaoEncontradaError extends Error {
  constructor(nome: string) {
    super(`A impressora ${nome} não foi encontrada.`);
    this.name = 'ImpressoraNaoEncontradaError';
  }
}

export class FalhaImpressaoError extends Error {
  constructor(detalhe?: string) {
    super(detalhe ? `A impressão falhou. ${detalhe}` : 'A impressão falhou.');
    this.name = 'FalhaImpressaoError';
  }
}

@Injectable({ providedIn: 'root' })
export class ImpressoraService {
  private seguro = false;

  constructor(private readonly zona: NgZone) {}

  nome(): string {
    const salvo = localStorage.getItem(CHAVE_IMPRESSORA)?.trim();
    return salvo || IMPRESSORA_PADRAO;
  }

  definirImpressora(nome: string): void {
    const limpo = nome.trim();
    if (!limpo) return;
    localStorage.setItem(CHAVE_IMPRESSORA, limpo);
  }

  certificado(): string {
    return localStorage.getItem(CHAVE_CERTIFICADO) ?? '';
  }

  chave(): string {
    return localStorage.getItem(CHAVE_PRIVADA) ?? '';
  }

  async definirCredenciais(certificado: string, chave: string): Promise<void> {
    gravar(CHAVE_CERTIFICADO, certificado);
    gravar(CHAVE_PRIVADA, chave);
    await this.soltar();
  }

  async listarImpressoras(): Promise<string[]> {
    await this.conectar();
    return nomesDe(await this.naZona(qz.printers.details()));
  }

  async imprimirComandos(payload: string): Promise<void> {
    await this.conectar();
    try {
      await this.enviar(payload);
    } catch (error) {
      if (error instanceof ImpressoraNaoEncontradaError) throw error;
      if (!this.caiu(error)) throw new FalhaImpressaoError(textoDe(error));
      await this.soltar();
      await this.conectar();
      try {
        await this.enviar(payload);
      } catch (deNovo) {
        if (deNovo instanceof ImpressoraNaoEncontradaError) throw deNovo;
        throw new FalhaImpressaoError(textoDe(deNovo));
      }
    }
  }

  async testarImpressao(): Promise<void> {
    const payload = new EscPosBuilder().linha('Teste TM-T20').avancar(3).corteParcial().texto();
    await this.imprimirComandos(payload);
  }

  private async conectar(): Promise<void> {
    this.configurarSeguranca();
    if (qz.websocket.isActive()) return;
    try {
      await this.naZona(qz.websocket.connect());
    } catch {
      throw new QzIndisponivelError();
    }
  }

  private async enviar(payload: string): Promise<void> {
    const nome = this.nome();
    // No QZ 2.3 a página de código fica na config. encoding CP860 combina com ESC t 3.
    // No Mac, forceRaw manda os bytes direto na USB. No Windows a opção não existe.
    const config = qz.configs.create(nome, {
      encoding: 'CP860',
      forceRaw: /Mac/i.test(navigator.userAgent),
    });
    try {
      await this.naZona(qz.print(config, [{ type: 'raw', format: 'command', flavor: 'plain', data: payload }]));
    } catch (error) {
      if (this.caiu(error)) throw error;
      if (/blocked/i.test(textoDe(error))) {
        throw new FalhaImpressaoError('O QZ Tray bloqueou o pedido. No ícone do QZ, desmarque Block anonymous requests e clique em Allow sem marcar Remember.');
      }
      if (impressoraAusente(error)) throw new ImpressoraNaoEncontradaError(nome);
      throw error;
    }
  }

  private async soltar(): Promise<void> {
    try {
      if (qz.websocket.isActive()) await this.naZona(qz.websocket.disconnect());
    } catch {
      // A próxima conexão abre o socket de novo.
    }
  }

  /** A resposta do QZ chega fora da zona do Angular. Sem isso a tela não muda depois do Allow. */
  private naZona<T>(promessa: Promise<T>): Promise<T> {
    return promessa.then((valor) => this.zona.run(() => valor));
  }

  private caiu(error: unknown): boolean {
    const texto = error instanceof Error ? error.message : '';
    return /websocket|ECONN|connection closed|unable to establish|not active/i.test(texto);
  }

  /**
   * Sem certificado, o QZ trata o pedido como anônimo e a janela volta sempre.
   * Com o certificado criado no Site Manager deste QZ, Allow + Remember grava
   * e as próximas impressões não pedem confirmação. Vale no Mac e no Windows.
   */
  private configurarSeguranca(): void {
    if (this.seguro) return;
    this.seguro = true;
    qz.api.setPromiseType((resolver) => new Promise(resolver));
    qz.security.setSignatureAlgorithm('SHA512');
    qz.security.setCertificatePromise((resolve, reject) => {
      const certificado = localStorage.getItem(CHAVE_CERTIFICADO)?.trim();
      if (certificado) resolve(certificado);
      else reject();
    });
    qz.security.setSignaturePromise((dados) => (resolve, reject) => {
      const chave = localStorage.getItem(CHAVE_PRIVADA)?.trim();
      if (!chave) {
        resolve();
        return;
      }
      try {
        resolve(assinarSha512(chave, dados));
      } catch (error) {
        reject(error);
      }
    });
  }
}

function gravar(chave: string, valor: string): void {
  const limpo = valor.trim();
  if (limpo) localStorage.setItem(chave, limpo);
  else localStorage.removeItem(chave);
}

function textoDe(error: unknown): string {
  return error instanceof Error ? error.message : '';
}

function impressoraAusente(error: unknown): boolean {
  const texto = textoDe(error).toLowerCase();
  return texto.includes('not found') || texto.includes('could not be found') || texto.includes('no printer');
}

function nomesDe(valor: unknown): string[] {
  const lista = Array.isArray(valor) ? valor : [valor];
  return lista.flatMap((item) => {
    if (typeof item === 'string') return [item];
    if (item && typeof item === 'object' && 'name' in item && typeof item.name === 'string') return [item.name];
    return [];
  });
}
