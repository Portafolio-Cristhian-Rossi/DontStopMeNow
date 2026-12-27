import { describe, expect, it } from 'vitest';
import { revealOffset } from '../src/ui/keyboard.ts';

// Pantalla de 800 de alto; con el teclado abierto se ve de 0 a 500.
const visible = { top: 0, bottom: 500 };

describe('revealOffset', () => {
  it('un campo que queda debajo del teclado sube hasta quedar arriba, con margen', () => {
    // El campo va de 600 a 648: hay que subir 648 + 16 - 500.
    expect(revealOffset({ y: 600, height: 48 }, visible)).toBe(164);
  });

  it('un campo tapado a medias también sube', () => {
    expect(revealOffset({ y: 470, height: 48 }, visible, 16)).toBe(34);
  });

  it('un campo que ya se ve no mueve nada', () => {
    expect(revealOffset({ y: 200, height: 48 }, visible)).toBe(0);
  });

  it('un campo que quedó arriba, fuera de la vista, baja', () => {
    expect(revealOffset({ y: 40, height: 48 }, { top: 100, bottom: 500 })).toBe(-76);
  });

  it('un campo más alto que lo que se ve queda con su comienzo a la vista', () => {
    expect(revealOffset({ y: 300, height: 600 }, visible)).toBe(284);
  });
});
