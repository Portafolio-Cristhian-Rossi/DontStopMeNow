import { describe, expect, it } from 'vitest';
import type { CleanupEntry } from '../src/core/cleanup.ts';
import { cleanupNotice, trackMarks } from '../src/core/text.ts';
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

describe('cleanupNotice', () => {
  const entry = (kind: CleanupEntry['kind'], name: string): CleanupEntry => ({
    kind,
    id: name,
    name,
    removedAt: 0,
  });

  it('una sola cosa dice su nombre', () => {
    expect(cleanupNotice([entry('album', 'Disco')], 60)).toBe(
      'Se quitó «Disco»: no lo escuchabas hace 60 días',
    );
    expect(cleanupNotice([entry('playlist', 'Viaje')], 30)).toBe(
      'Se quitó «Viaje»: no la escuchabas hace 30 días',
    );
  });

  it('varias se cuentan por tipo', () => {
    expect(cleanupNotice([entry('album', 'A'), entry('album', 'B'), entry('playlist', 'L')], 30)).toBe(
      'Se quitaron 2 álbumes y 1 lista que no escuchabas hace 30 días',
    );
    expect(cleanupNotice([entry('playlist', 'L1'), entry('playlist', 'L2')], 90)).toBe(
      'Se quitaron 2 listas que no escuchabas hace 90 días',
    );
  });
});
