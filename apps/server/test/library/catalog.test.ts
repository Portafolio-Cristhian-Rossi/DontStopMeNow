import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { beforeEach, describe, expect, it } from 'vitest';
import { EventBus } from '../../src/events.ts';
import { buildCatalog } from '../../src/library/catalog.ts';
import { createPlaylist } from '../../src/library/playlists.ts';
import { refreshAlbums } from '../../src/scan/reconcile.ts';
import { CatalogSchema, albumId } from '@dsmn/shared';
import { createScanner, type Scanner } from '../../src/scan/scanner.ts';
import { addRootRow, makeDb, makeLibrary, tmpDir } from '../helpers/fixtures.ts';
import { makeMp3 } from '../helpers/mp3.ts';

let db: DatabaseSync;
let bus: EventBus;
let scanner: Scanner;

beforeEach(async () => {
  db = makeDb();
  bus = new EventBus();
  scanner = createScanner({ db, bus, coversDir: await tmpDir() });
});

const titles = (ids: string[], cat: ReturnType<typeof buildCatalog>) =>
  ids.map((id) => cat.tracks.find((t) => t.id === id)!.title);

describe('buildCatalog', () => {
  it('lista de carpeta incluye subcarpetas y se actualiza sola', async () => {
    const dir = await makeLibrary({
      'Chill/a.mp3': makeMp3({ title: 'a' }),
      'Chill/Más/b.mp3': makeMp3({ title: 'b' }),
      'Otros/c.mp3': makeMp3({ title: 'c' }),
    });
    const rootId = addRootRow(db, dir);
    await scanner.scanAll();
    const pl = createPlaylist(db, bus, { type: 'folder', name: 'Chill', rootId, folderRelPath: 'Chill' });
    expect(titles(pl.trackIds, buildCatalog(db, 's'))).toEqual(['a', 'b']);
    expect(pl.folder).toEqual({ rootId, relPath: 'Chill' });

    await writeFile(join(dir, 'Chill', 'd.mp3'), makeMp3({ title: 'd' }));
    await scanner.scanAll();
    const cat = buildCatalog(db, 's');
    expect(titles(cat.playlists[0]!.trackIds, cat)).toEqual(['a', 'd', 'b']); // orden por ruta: Chill/d.mp3 < Chill/Más/b.mp3
  });

  it('arma álbumes ordenados por disco y pista, con serverId y revisión', async () => {
    const dir = await makeLibrary({
      '2.mp3': makeMp3({ title: 'dos', artist: 'Q', album: 'J', track: '2' }),
      '1.mp3': makeMp3({ title: 'uno', artist: 'Q', album: 'J', track: '1' }),
    });
    addRootRow(db, dir);
    await scanner.scanAll();
    const cat = buildCatalog(db, 'srv');
    expect(cat).toMatchObject({ serverId: 'srv', revision: 1 });
    expect(cat.albums).toHaveLength(1);
    expect(titles(cat.albums[0]!.trackIds, cat)).toEqual(['uno', 'dos']);
    expect(cat.tracks[0]).toMatchObject({ format: 'mp3', available: true, albumId: cat.albums[0]!.id });
  });

  it('marca no disponibles las canciones de raíces offline', async () => {
    const dir = await makeLibrary({ 'x.mp3': makeMp3({}) });
    addRootRow(db, dir);
    await scanner.scanAll();
    db.prepare("UPDATE roots SET status = 'offline'").run();
    expect(buildCatalog(db, 's').tracks[0]!.available).toBe(false);
  });
  it('aplica créditos y marcas guardados por huella', async () => {
    const dir = await makeLibrary({
      'c.mp3': makeMp3({ title: 'De música ligera (cover)', artist: 'Canal X' }),
    });
    addRootRow(db, dir);
    await scanner.scanAll();
    const fp = buildCatalog(db, 's').tracks[0]!.fingerprint;
    const credit = db.prepare(
      'INSERT INTO track_credits (fingerprint, position, name, role) VALUES (?, ?, ?, ?)',
    );
    credit.run(fp, 0, 'Fulana', 'main');
    credit.run(fp, 1, 'Soda Stereo', 'original');
    db.prepare('INSERT INTO track_version (fingerprint, tags) VALUES (?, ?)').run(
      fp,
      JSON.stringify(['cover']),
    );
    refreshAlbums(db);
    expect(buildCatalog(db, 's').tracks[0]).toMatchObject({
      artist: 'Fulana',
      credits: [
        { name: 'Fulana', role: 'main' },
        { name: 'Soda Stereo', role: 'original' },
      ],
      versionTags: ['cover'],
    });
  });

  it('un álbum corregido reagrupa la canción en su álbum nuevo', async () => {
    const dir = await makeLibrary({ 'x.mp3': makeMp3({ title: 'x', artist: 'Q', album: 'Viejo' }) });
    addRootRow(db, dir);
    await scanner.scanAll();
    const fp = buildCatalog(db, 's').tracks[0]!.fingerprint;
    db.prepare(
      'INSERT INTO track_edits (fingerprint, title, album, album_artist, updated_at) VALUES (?, NULL, ?, ?, 0)',
    ).run(fp, 'Clásicos', 'Varios');
    refreshAlbums(db);
    const cat = buildCatalog(db, 's');
    const id = albumId('Varios', 'Clásicos');
    expect(cat.tracks[0]!.albumId).toBe(id);
    expect(cat.albums).toEqual([expect.objectContaining({ id, title: 'Clásicos', artist: 'Varios' })]);
  });

  it('el celular puede leer el catálogo aunque una etiqueta o un alias traigan un nombre muy largo', async () => {
    const long = 'Orquesta '.repeat(30).trim();
    const dir = await makeLibrary({ 'a.mp3': makeMp3({ title: 'a', artist: long }) });
    addRootRow(db, dir);
    await scanner.scanAll();
    db.prepare('INSERT INTO artist_aliases (alias_key, alias, artist) VALUES (?, ?, ?)').run(
      'otro',
      'Otro',
      'x'.repeat(400),
    );
    const cat = buildCatalog(db, 's');
    expect(cat.tracks[0]!.credits).toEqual([{ name: long, role: 'main' }]);
    expect(() => CatalogSchema.parse(cat)).not.toThrow();
  });

  it('manda los álbumes movidos recientes', async () => {
    db.prepare('INSERT INTO album_moves (old_id, new_id, moved_at) VALUES (?, ?, ?)').run(
      'a',
      'b',
      Date.now(),
    );
    db.prepare('INSERT INTO album_moves (old_id, new_id, moved_at) VALUES (?, ?, ?)').run('c', 'd', 0);
    expect(buildCatalog(db, 's').albumMoves).toEqual({ a: 'b' });
  });

  it('manda los álbumes que salieron de otro, si existen', async () => {
    db.prepare("INSERT INTO albums (id, title, artist) VALUES ('b', 'Demos', 'X')").run();
    const add = db.prepare('INSERT INTO album_splits (old_id, new_id, moved_at) VALUES (?, ?, ?)');
    add.run('a', 'b', Date.now());
    add.run('a', 'ya-no-existe', Date.now());
    add.run('c', 'b', 0);
    expect(buildCatalog(db, 's').albumSplits).toEqual({ a: ['b'] });
  });

  it('no manda un movimiento si el álbum viejo volvió a existir', async () => {
    db.prepare("INSERT INTO albums (id, title, artist) VALUES ('a', 'Signos', 'Soda Stereo')").run();
    db.prepare('INSERT INTO album_moves (old_id, new_id, moved_at) VALUES (?, ?, ?)').run(
      'a',
      'b',
      Date.now(),
    );
    expect(buildCatalog(db, 's').albumMoves).toBeUndefined();
  });
});
