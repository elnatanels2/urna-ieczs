import { CODEPAGE_PC860, COLUNAS } from './impressora.config';

const ESC = '\x1B';
const GS = '\x1D';

/** Monta comandos ESC/POS em texto Unicode. O QZ Tray converte com encoding CP860. */
export class EscPosBuilder {
  private readonly partes: string[] = [];

  constructor() {
    this.partes.push(`${ESC}@`);
    this.partes.push(`${ESC}t${String.fromCharCode(CODEPAGE_PC860)}`);
  }

  /** ESC a n: 0 esquerda, 1 centro, 2 direita. */
  alinhar(modo: 0 | 1 | 2): this {
    return this.comando(`${ESC}a${String.fromCharCode(modo)}`);
  }

  /** ESC E n: 1 liga o negrito, 0 desliga. */
  negrito(ativo: boolean): this {
    return this.comando(`${ESC}E${ativo ? '\x01' : '\x00'}`);
  }

  /** GS ! n: 0 normal, 0x11 altura e largura duplas. */
  tamanho(n: number): this {
    return this.comando(`${GS}!${String.fromCharCode(n)}`);
  }

  /** ESC d n avança n linhas. */
  avancar(linhas = 1): this {
    return this.comando(`${ESC}d${String.fromCharCode(linhas)}`);
  }

  separador(): this {
    return this.linha('-'.repeat(COLUNAS));
  }

  /** Uma linha de até 48 colunas. O que passar é cortado com reticências. */
  linha(texto: string): this {
    const limpo = texto.replace(/\r?\n/g, ' ');
    const curto = limpo.length > COLUNAS ? `${limpo.slice(0, COLUNAS - 1)}…` : limpo;
    this.partes.push(curto, '\n');
    return this;
  }

  /** Reparte o texto em linhas de 48 colunas sem descartar caracteres. */
  quebrar(texto: string): this {
    const limpo = texto.replace(/\r?\n/g, ' ');
    if (!limpo) return this.linha('');
    for (let i = 0; i < limpo.length; i += COLUNAS) this.partes.push(limpo.slice(i, i + COLUNAS), '\n');
    return this;
  }

  /** GS V 66 0 corta o papel de forma parcial. */
  corteParcial(): this {
    return this.comando(`${GS}V\x42\x00`);
  }

  /** GS V 65 0 corta o papel por completo. */
  corteTotal(): this {
    return this.comando(`${GS}V\x41\x00`);
  }

  texto(): string {
    return this.partes.join('');
  }

  private comando(bytes: string): this {
    this.partes.push(bytes);
    return this;
  }
}
