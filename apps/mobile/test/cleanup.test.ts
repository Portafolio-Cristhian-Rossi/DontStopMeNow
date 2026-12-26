import type { Selection } from '@dsmn/shared';
import { describe, expect, it } from 'vitest';
import { planCleanup, type CleanupInput } from '../src/core/cleanup.ts';
import { makeCatalog } from './helpers.ts';

const DAY = 86_400_000;
const AL1: Selection = { kind: 'album', id: 'al1' };
const P1: Selection = { kind: 'playlist', id: 'p1' };

/** al1 = t1,t2 («Disco»); p1 = t2,t3 («Lista»); todo marcado en 0 y sin escuchas. */
function input(over: Partial<CleanupInput> = {}): CleanupInput {
  const selection = over.selection ?? [AL1];
  return {
    catalog: makeCatalog(),
    selection,
    marks: new Map(selection.map((s) => [`${s.kind}:${s.id}`, 0])),
    lastPlays: new Map(),
    settings: { days: 30, includePlaylists: false },
    now: 100 * DAY,
    protectedTrackIds: new Set(),
    ...over,
  };
}

describe('planCleanup', () => {
  it('apagada no quita nada', () => {
    expect(planCleanup(input({ settings: { days: null, includePlaylists: true } }))).toEqual([]);
  });

  it('quita el álbum sin escuchas pasado el plazo', () => {
    expect(planCleanup(input())).toEqual([{ kind: 'album', id: 'al1', name: 'Disco', removedAt: 100 * DAY }]);
  });

  it('una escucha reciente de cualquier canción lo salva', () => {
    // t2 también está en la lista: aunque haya sonado desde ahí, cuenta para el álbum.
    expect(planCleanup(input({ lastPlays: new Map([['t2', 90 * DAY]]) }))).toEqual([]);
  });

  it('lo recién marcado no se quita', () => {
    expect(planCleanup(input({ marks: new Map([['album:al1', 80 * DAY]]) }))).toEqual([]);
  });

  it('las listas solo con la opción', () => {
    const selection = [AL1, P1];
    expect(planCleanup(input({ selection })).map((e) => e.id)).toEqual(['al1']);
    expect(planCleanup(input({ selection, settings: { days: 30, includePlaylists: true } }))).toEqual([
      { kind: 'album', id: 'al1', name: 'Disco', removedAt: 100 * DAY },
      { kind: 'playlist', id: 'p1', name: 'Lista', removedAt: 100 * DAY },
    ]);
  });

  it('favoritas nunca', () => {
    expect(
      planCleanup(
        input({
          selection: [{ kind: 'favorites', id: 'x' }],
          settings: { days: 30, includePlaylists: true },
        }),
      ),
    ).toEqual([]);
  });

  it('no quita lo que tiene la canción que suena', () => {
    expect(planCleanup(input({ protectedTrackIds: new Set(['t1']) }))).toEqual([]);
  });

  it('ignora lo que ya no está en el catálogo', () => {
    expect(planCleanup(input({ selection: [{ kind: 'album', id: 'zz' }] }))).toEqual([]);
  });

  it('justo en el plazo no se quita', () => {
    expect(planCleanup(input({ now: 30 * DAY }))).toEqual([]);
  });

  it('sin fecha de marcado cuenta como recién marcado', () => {
    expect(planCleanup(input({ marks: new Map() }))).toEqual([]);
  });
});
