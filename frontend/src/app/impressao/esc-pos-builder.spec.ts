import { COLUNAS } from './impressora.config';
import { EscPosBuilder } from './esc-pos-builder';

describe('EscPosBuilder', () => {
  it('limita a linha a 48 colunas', () => {
    const texto = 'B'.repeat(COLUNAS);
    const payload = new EscPosBuilder().linha(texto).texto();
    expect(payload).toContain(`${texto}\n`);
    expect(payload).not.toContain('…');
  });

  it('trunca texto longo', () => {
    const payload = new EscPosBuilder().linha('A'.repeat(60)).texto();
    expect(payload).toContain(`${'A'.repeat(COLUNAS - 1)}…\n`);
    expect(payload).not.toContain('A'.repeat(COLUNAS));
  });

  it('inclui o corte parcial e a página PC860', () => {
    const payload = new EscPosBuilder().corteParcial().texto();
    expect(payload).toContain('\x1D\x56\x42\x00');
    expect(payload).toContain('\x1Bt\x03');
  });
});
