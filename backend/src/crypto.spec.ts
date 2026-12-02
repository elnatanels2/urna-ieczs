import { blocoHorario, hashVoto, hashZeresima, resumoCedula, sha256 } from './crypto.js';

describe('crypto', () => {
  it('reproduz o hash da zerésima', () => {
    const a = hashZeresima({
      eleicaoId: 'e1',
      titulo: 'Oficiais 2026',
      candidatos: [
        { id: 'b', nome: 'B', cargo: 'DIACONO' },
        { id: 'a', nome: 'A', cargo: 'PRESBITERO' },
      ],
    });
    const b = hashZeresima({
      eleicaoId: 'e1',
      titulo: 'Oficiais 2026',
      candidatos: [
        { id: 'a', nome: 'A', cargo: 'PRESBITERO' },
        { id: 'b', nome: 'B', cargo: 'DIACONO' },
      ],
    });
    expect(a).toBe(b);
    expect(a).toHaveLength(64);
  });

  it('hash do voto não inclui o eleitor', () => {
    const escolhas = [
      { candidatoId: 'b', escolha: 'NAO' },
      { candidatoId: 'a', escolha: 'SIM' },
    ];
    const hash = hashVoto({
      eleicaoId: 'e',
      urnaId: 'u',
      codigo: 'AB12CD34EF56',
      escolhas,
    });
    expect(hash).toBe(sha256(`e|u|${resumoCedula(escolhas)}|AB12CD34EF56`));
    expect(resumoCedula(escolhas)).toBe('a|SIM;b|NAO');
    expect(hash.includes('membro')).toBe(false);
  });

  it('arredonda o bloco para a hora', () => {
    const bloco = blocoHorario('UTC', new Date('2026-11-12T21:47:08Z'));
    expect(bloco).toBe('2026-11-12 21:00:00');
  });
});
