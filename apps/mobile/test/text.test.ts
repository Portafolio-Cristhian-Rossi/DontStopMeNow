import { describe, expect, it } from 'vitest';
import { trackMarks } from '../src/core/text.ts';
import { makeTrack } from './helpers.ts';

describe('trackMarks', () => {
  it('sin marcas ni créditos extra no muestra nada', () => {
    expect(trackMarks(makeTrack('t1'))).toBeNull();
    expect(trackMarks(makeTrack('t1', { credits: [{ name: 'Artista', role: 'main' }] }))).toBeNull();
  });

  it('marcas conocidas con las etiquetas de la web y de quién es', () => {
    const remix = makeTrack('t1', {
      versionTags: ['remix', 'p3r ver'],
      credits: [
        { name: 'Soda Stereo', role: 'main' },
        { name: 'DJ Kolo', role: 'remixer' },
      ],
    });
    expect(trackMarks(remix)).toBe('Remix · remix de DJ Kolo');
    const cover = makeTrack('t2', {
      versionTags: ['cover'],
      credits: [
        { name: 'Fulana', role: 'main' },
        { name: 'Soda Stereo', role: 'original' },
      ],
    });
    expect(trackMarks(cover)).toBe('Cover · cover de Soda Stereo');
  });
});
