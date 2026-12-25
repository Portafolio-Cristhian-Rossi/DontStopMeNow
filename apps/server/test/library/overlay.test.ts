import { describe, expect, it } from 'vitest';
import { effectiveMeta, resolveArtist, type Overlay } from '../../src/library/overlay.ts';

const overlay = (partial: Partial<Overlay> = {}): Overlay => ({
  edits: new Map(),
  credits: new Map(),
  versions: new Map(),
  aliases: new Map(),
  ...partial,
});

const tag = {
  fingerprint: 'f1',
  title: 'Persiana Americana',
  artist: 'Soda Stereo',
  album: 'Signos',
  albumArtist: null,
};

describe('resolveArtist', () => {
  it('sigue un alias sin importar mayúsculas', () => {
    const o = overlay({ aliases: new Map([['7clouds rock', 'Soda Stereo']]) });
    expect(resolveArtist('7CLOUDS ROCK', o)).toBe('Soda Stereo');
    expect(resolveArtist('Fulana', o)).toBe('Fulana');
  });

  it('sigue una cadena de alias', () => {
    const o = overlay({
      aliases: new Map([
        ['a', 'B'],
        ['b', 'C'],
      ]),
    });
    expect(resolveArtist('A', o)).toBe('C');
  });

  it('un ciclo de alias no se cuelga', () => {
    const o = overlay({
      aliases: new Map([
        ['a', 'B'],
        ['b', 'A'],
      ]),
    });
    expect(['A', 'B']).toContain(resolveArtist('A', o));
  });
});

describe('effectiveMeta', () => {
  it('sin arreglos devuelve la etiqueta con el artista como principal', () => {
    expect(effectiveMeta(tag, overlay())).toEqual({
      title: 'Persiana Americana',
      artist: 'Soda Stereo',
      album: 'Signos',
      albumArtist: null,
      credits: [{ name: 'Soda Stereo', role: 'main' }],
      versionTags: [],
    });
  });

  it('aplica el álbum corregido', () => {
    const o = overlay({ edits: new Map([['f1', { title: null, album: 'Clásicos', albumArtist: null }]]) });
    expect(effectiveMeta(tag, o).album).toBe('Clásicos');
  });

  it('con créditos guardados el artista son los principales y pasan por los alias', () => {
    const o = overlay({
      credits: new Map([
        [
          'f1',
          [
            { name: 'Fulana', role: 'main' },
            { name: 'Mengana', role: 'main' },
            { name: 'soda', role: 'original' },
          ],
        ],
      ]),
      aliases: new Map([['soda', 'Soda Stereo']]),
    });
    const eff = effectiveMeta(tag, o);
    expect(eff.artist).toBe('Fulana, Mengana');
    expect(eff.credits[2]).toEqual({ name: 'Soda Stereo', role: 'original' });
  });

  it('sin marcas guardadas las deduce del título', () => {
    expect(effectiveMeta({ ...tag, title: 'Persiana Americana (Remix)' }, overlay()).versionTags).toEqual([
      'remix',
    ]);
  });
});
