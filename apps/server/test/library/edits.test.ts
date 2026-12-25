import type { DatabaseSync } from 'node:sqlite';
import { albumId } from '@dsmn/shared';
import { beforeEach, describe, expect, it } from 'vitest';
import { getRevision } from '../../src/db/meta.ts';
import { EventBus } from '../../src/events.ts';
import { buildCatalog } from '../../src/library/catalog.ts';
import { editTracks, exportEdits, importEdits, removeAlias, setAlias } from '../../src/library/edits.ts';
import { createScanner } from '../../src/scan/scanner.ts';
import { addRootRow, makeDb, makeLibrary, tmpDir } from '../helpers/fixtures.ts';
import { makeMp3 } from '../helpers/mp3.ts';

let db: DatabaseSync;
let bus: EventBus;
let ids: Record<string, string>;

async function library(target: DatabaseSync) {
  const dir = await makeLibrary({
    'uno.mp3': makeMp3({ title: 'uno', artist: 'Soda Stereo', album: 'Signos' }),
    'dos.mp3': makeMp3({ title: 'dos', artist: 'Soda Stereo', album: 'Signos' }),
    'tres.mp3': makeMp3({ title: 'tres (cover)', artist: '7clouds Rock', album: 'Covers' }),
  });
  addRootRow(target, dir);
  await createScanner({ db: target, bus, coversDir: await tmpDir() }).scanAll();
  return Object.fromEntries(
    (target.prepare('SELECT id, title FROM tracks').all() as { id: string; title: string }[]).map((r) => [
      r.title,
      r.id,
    ]),
  );
}

const moves = () =>
  db
    .prepare('SELECT old_id, new_id FROM album_moves')
    .all()
    .map((r) => ({ ...r }));
const track = (title: string) => buildCatalog(db, 's').tracks.find((t) => t.id === ids[title])!;

beforeEach(async () => {
  db = makeDb();
  bus = new EventBus();
  ids = await library(db);
});

describe('editTracks', () => {
  it('mover todas las canciones de un álbum registra el álbum movido', () => {
    editTracks(db, bus, { trackIds: [ids.uno!, ids.dos!], album: 'Clásicos' });
    expect(moves()).toEqual([
      { old_id: albumId('Soda Stereo', 'Signos'), new_id: albumId('Soda Stereo', 'Clásicos') },
    ]);
    expect(track('uno').albumId).toBe(albumId('Soda Stereo', 'Clásicos'));
  });

  describe('varias canciones: solo cambia lo que se toca', () => {
    beforeEach(() => {
      editTracks(db, bus, {
        trackIds: [ids['tres (cover)']!],
        credits: [
          { name: '7clouds Rock', role: 'main' },
          { name: 'Soda Stereo', role: 'original' },
        ],
        versionTags: ['cover'],
      });
    });

    it('mainArtists cambia los principales y deja el original y las marcas de cada una', () => {
      editTracks(db, bus, { trackIds: [ids['tres (cover)']!, ids.uno!], mainArtists: ['Fulana'] });
      expect(track('tres (cover)')).toMatchObject({
        credits: [
          { name: 'Fulana', role: 'main' },
          { name: 'Soda Stereo', role: 'original' },
        ],
        versionTags: ['cover'],
      });
      expect(track('uno').credits).toEqual([{ name: 'Fulana', role: 'main' }]);
    });

    it('addCredits suma un invitado sin tocar el principal', () => {
      editTracks(db, bus, {
        trackIds: [ids['tres (cover)']!, ids.uno!],
        addCredits: [{ name: 'Charly', role: 'featured' }],
      });
      expect(track('tres (cover)').credits).toEqual([
        { name: '7clouds Rock', role: 'main' },
        { name: 'Soda Stereo', role: 'original' },
        { name: 'Charly', role: 'featured' },
      ]);
      expect(track('uno').credits).toEqual([
        { name: 'Soda Stereo', role: 'main' },
        { name: 'Charly', role: 'featured' },
      ]);
    });

    it('addVersionTags suma marcas a las que ya tenía cada una', () => {
      editTracks(db, bus, { trackIds: [ids['tres (cover)']!, ids.uno!], addVersionTags: ['live'] });
      expect(track('tres (cover)').versionTags).toEqual(['cover', 'live']);
      expect(track('uno').versionTags).toEqual(['live']);
    });
  });

  it('mover una sola de dos canciones anota de qué álbum salió, sin moverlo', () => {
    editTracks(db, bus, { trackIds: [ids.uno!], album: 'Clásicos' });
    expect(moves()).toEqual([]);
    expect(
      db
        .prepare('SELECT old_id, new_id FROM album_splits')
        .all()
        .map((r) => ({ ...r })),
    ).toEqual([{ old_id: albumId('Soda Stereo', 'Signos'), new_id: albumId('Soda Stereo', 'Clásicos') }]);
  });

  it('cambia título, créditos y marcas, y sube la revisión', () => {
    const before = getRevision(db);
    editTracks(db, bus, {
      trackIds: [ids['tres (cover)']!],
      title: 'De música ligera',
      credits: [
        { name: 'Fulana', role: 'main' },
        { name: 'Soda Stereo', role: 'original' },
      ],
      versionTags: ['cover'],
    });
    expect(track('tres (cover)')).toMatchObject({
      title: 'De música ligera',
      artist: 'Fulana',
      versionTags: ['cover'],
    });
    expect(getRevision(db)).toBeGreaterThan(before);
  });

  it('rechaza el título con varias canciones y créditos sin principal', () => {
    expect(() => editTracks(db, bus, { trackIds: [ids.uno!, ids.dos!], title: 'x' })).toThrow();
    expect(() =>
      editTracks(db, bus, { trackIds: [ids.uno!], credits: [{ name: 'X', role: 'featured' }] }),
    ).toThrow();
  });

  it('una canción inexistente da 404', () => {
    expect(() => editTracks(db, bus, { trackIds: ['nada'], album: 'x' })).toThrow(/inexistente/);
  });
});

describe('alias de artistas', () => {
  it('unir un artista lo agrupa con el otro y separar lo devuelve', () => {
    setAlias(db, bus, '7clouds Rock', 'Soda Stereo');
    expect(track('tres (cover)').artist).toBe('Soda Stereo');
    expect(moves()).toEqual([
      { old_id: albumId('7clouds Rock', 'Covers'), new_id: albumId('Soda Stereo', 'Covers') },
    ]);
    removeAlias(db, bus, '7CLOUDS ROCK');
    expect(track('tres (cover)').artist).toBe('7clouds Rock');
  });

  it('no deja unir un artista consigo mismo', () => {
    expect(() => setAlias(db, bus, 'Soda Stereo', 'soda stereo')).toThrow();
  });
});

describe('exportar e importar', () => {
  it('importar en otra biblioteca deja el mismo catálogo efectivo', async () => {
    editTracks(db, bus, { trackIds: [ids.uno!], album: 'Clásicos', versionTags: ['live'] });
    editTracks(db, bus, {
      trackIds: [ids['tres (cover)']!],
      credits: [
        { name: 'Fulana', role: 'main' },
        { name: 'Soda Stereo', role: 'original' },
      ],
    });
    setAlias(db, bus, 'Fulana', 'Fulana Música');
    const file = exportEdits(db);
    expect(file.version).toBe(1);

    const other = makeDb();
    await library(other);
    importEdits(other, bus, JSON.parse(JSON.stringify(file)));
    const strip = (target: DatabaseSync) =>
      buildCatalog(target, 's')
        .tracks.map(({ title, artist, albumId: a, credits, versionTags }) => ({
          title,
          artist,
          albumId: a,
          credits,
          versionTags,
        }))
        .sort((x, y) => x.title.localeCompare(y.title));
    expect(strip(other)).toEqual(strip(db));
  });
});
