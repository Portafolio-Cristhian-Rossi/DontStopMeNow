import { describe, expect, it } from 'vitest';
import { refreshAlbums } from '../../src/scan/reconcile.ts';
import { makeDb } from '../helpers/fixtures.ts';

describe('refreshAlbums con bibliotecas grandes', () => {
  it('30000 canciones se reagrupan en menos de 1 s (corre en cada edición)', () => {
    const db = makeDb();
    db.prepare("INSERT INTO roots (id, path, status, created_at) VALUES (1, '/m', 'online', 0)").run();
    const insert = db.prepare(
      `INSERT INTO tracks (id, root_id, rel_path, size, mtime, fingerprint, title, artist, album, duration_ms, format, album_id, updated_at)
       VALUES (?, 1, ?, 1, 0, ?, ?, ?, ?, 1, 'mp3', 'x', 0)`,
    );
    db.exec('BEGIN');
    for (let i = 0; i < 30000; i++) {
      const a = Math.floor(i / 12);
      insert.run(`t${i}`, `${a}/${i}.mp3`, `fp${i}`, `Tema ${i} (Live)`, `Artista ${a % 900}`, `Disco ${a}`);
    }
    db.exec('COMMIT');
    refreshAlbums(db); // primera vez: asigna los ids
    const t0 = performance.now();
    refreshAlbums(db);
    // Antes del arreglo tardaba ~1,3 s; con la compu cargada, lo arreglado ronda 0,4–0,65 s.
    expect(performance.now() - t0).toBeLessThan(1000);
    expect(db.prepare('SELECT COUNT(*) AS n FROM albums').get()).toEqual({ n: 2500 });
  });
});
