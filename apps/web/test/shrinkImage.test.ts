import { describe, expect, it } from 'vitest';
import { squareCrop } from '../src/components/shrinkImage.ts';

describe('squareCrop', () => {
  it('recorta el centro de una foto apaisada y la deja de 600×600', () => {
    expect(squareCrop(1600, 900, 600)).toEqual({ sx: 350, sy: 0, side: 900, out: 600 });
  });

  it('recorta el centro de una vertical', () => {
    expect(squareCrop(800, 1200, 600)).toEqual({ sx: 0, sy: 200, side: 800, out: 600 });
  });

  it('una imagen chica no se agranda', () => {
    expect(squareCrop(300, 400, 600)).toEqual({ sx: 0, sy: 50, side: 300, out: 300 });
  });
});
