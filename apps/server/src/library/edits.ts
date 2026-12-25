import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import {
  normalizeKey,
  reversedSongTitle,
  type Credit,
  type EditTracksRequest,
  type LibraryEditsFile,
} from '@dsmn/shared';
import type { EventBus } from '../events.ts';
import { HttpError } from '../http/errors.ts';
import { refreshAlbums } from '../scan/reconcile.ts';
import { bumpRevision } from './revision.ts';

/** Álbum de cada canción, para comparar antes y después de un arreglo. */
const albumsByTrack = (db: DatabaseSync) =>
  new Map(
    (db.prepare('SELECT id, album_id FROM tracks').all() as { id: string; album_id: string }[]).map((r) => [
      r.id,
      r.album_id,
    ]),
  );

/**
 * Corre un arreglo en una transacción, rearma los álbumes y anota los que cambiaron de id: un álbum viejo que ya no
 * existe y cuyas canciones fueron todas a un mismo álbum nuevo. Los celulares usan eso para seguir lo marcado.
 */
function applyArrangement(db: DatabaseSync, bus: EventBus, change: () => void): void {
  db.exec('BEGIN');
  try {
    const before = albumsByTrack(db);
    change();
    refreshAlbums(db);
    const after = albumsByTrack(db);
    const destinations = new Map<string, Set<string>>();
    for (const [trackId, oldAlbum] of before) {
      const newAlbum = after.get(trackId);
      if (newAlbum === undefined) continue;
      destinations.set(oldAlbum, (destinations.get(oldAlbum) ?? new Set()).add(newAlbum));
    }
    const stillThere = new Set(after.values());
    const now = Date.now();
    const record = db.prepare(
      'INSERT INTO album_moves (old_id, new_id, moved_at) VALUES (?, ?, ?) ' +
        'ON CONFLICT (old_id) DO UPDATE SET new_id = excluded.new_id, moved_at = excluded.moved_at',
    );
    const follow = db.prepare('UPDATE album_moves SET new_id = ?, moved_at = ? WHERE new_id = ?');
    for (const [oldAlbum, targets] of destinations) {
      if (stillThere.has(oldAlbum) || targets.size !== 1) continue;
      const newAlbum = [...targets][0]!;
      // Quien seguía un movimiento anterior hacia el álbum viejo también tiene que llegar al nuevo.
      follow.run(newAlbum, now, oldAlbum);
      record.run(oldAlbum, newAlbum, now);
    }
    db.prepare('DELETE FROM album_moves WHERE old_id = new_id').run();
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
  bumpRevision(db, bus);
}

function fingerprintsOf(db: DatabaseSync, trackIds: string[]): string[] {
  const get = db.prepare('SELECT fingerprint FROM tracks WHERE id = ?');
  const fingerprints = new Set<string>();
  for (const id of trackIds) {
    const row = get.get(id) as { fingerprint: string } | undefined;
    if (!row) throw new HttpError(404, 'not_found', 'Canción inexistente');
    fingerprints.add(row.fingerprint);
  }
  return [...fingerprints];
}

function saveCredits(db: DatabaseSync, fingerprint: string, credits: { name: string; role: string }[]): void {
  db.prepare('DELETE FROM track_credits WHERE fingerprint = ?').run(fingerprint);
  const insert = db.prepare(
    'INSERT INTO track_credits (fingerprint, position, name, role) VALUES (?, ?, ?, ?)',
  );
  credits.forEach((c, i) => insert.run(fingerprint, i, c.name.trim(), c.role));
}

const saveVersion = (db: DatabaseSync, fingerprint: string, tags: string[]) =>
  db
    .prepare(
      'INSERT INTO track_version (fingerprint, tags) VALUES (?, ?) ON CONFLICT (fingerprint) DO UPDATE SET tags = excluded.tags',
    )
    .run(fingerprint, JSON.stringify(tags));

/** Corrige los datos de una o varias canciones (por huella: todas las copias del archivo cambian juntas). */
export function editTracks(db: DatabaseSync, bus: EventBus, req: EditTracksRequest): void {
  if (req.title !== undefined && req.trackIds.length > 1) {
    throw new HttpError(400, 'bad_request', 'El título se cambia de a una canción');
  }
  if (req.credits && !req.credits.some((c) => c.role === 'main')) {
    throw new HttpError(400, 'bad_request', 'Falta el artista principal');
  }
  const fingerprints = fingerprintsOf(db, req.trackIds);
  const touchesEdit = req.title !== undefined || req.album !== undefined || req.albumArtist !== undefined;

  applyArrangement(db, bus, () => {
    const current = db.prepare('SELECT title, album, album_artist FROM track_edits WHERE fingerprint = ?');
    const upsert = db.prepare(
      `INSERT INTO track_edits (fingerprint, title, album, album_artist, updated_at) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT (fingerprint) DO UPDATE SET title = excluded.title, album = excluded.album,
         album_artist = excluded.album_artist, updated_at = excluded.updated_at`,
    );
    for (const fp of fingerprints) {
      if (touchesEdit) {
        const row = current.get(fp) as {
          title: string | null;
          album: string | null;
          album_artist: string | null;
        };
        upsert.run(
          fp,
          req.title ?? row?.title ?? null,
          req.album ?? row?.album ?? null,
          req.albumArtist !== undefined ? req.albumArtist : (row?.album_artist ?? null),
          Date.now(),
        );
      }
      if (req.credits) saveCredits(db, fp, req.credits);
      if (req.versionTags) saveVersion(db, fp, req.versionTags);
    }
  });
}

/** Une un artista con otro: todo lo acreditado a `alias` pasa a mostrarse como `artist`. */
export function setAlias(db: DatabaseSync, bus: EventBus, alias: string, artist: string): void {
  if (normalizeKey(alias) === normalizeKey(artist)) {
    throw new HttpError(400, 'bad_request', 'No se puede unir un artista consigo mismo');
  }
  applyArrangement(db, bus, () => {
    db.prepare(
      `INSERT INTO artist_aliases (alias_key, alias, artist) VALUES (?, ?, ?)
       ON CONFLICT (alias_key) DO UPDATE SET alias = excluded.alias, artist = excluded.artist`,
    ).run(normalizeKey(alias), alias.trim(), artist.trim());
  });
}

/** Separa un artista que se había unido con otro. */
export function removeAlias(db: DatabaseSync, bus: EventBus, alias: string): void {
  applyArrangement(db, bus, () => {
    db.prepare('DELETE FROM artist_aliases WHERE alias_key = ?').run(normalizeKey(alias));
  });
}

export function exportEdits(db: DatabaseSync): LibraryEditsFile {
  const edits = (
    db
      .prepare('SELECT fingerprint, title, album, album_artist FROM track_edits ORDER BY fingerprint')
      .all() as {
      fingerprint: string;
      title: string | null;
      album: string | null;
      album_artist: string | null;
    }[]
  ).map((r) => ({ fingerprint: r.fingerprint, title: r.title, album: r.album, albumArtist: r.album_artist }));

  const byFingerprint = new Map<
    string,
    { name: string; role: 'main' | 'original' | 'remixer' | 'featured' }[]
  >();
  for (const r of db
    .prepare('SELECT fingerprint, name, role FROM track_credits ORDER BY fingerprint, position')
    .all() as { fingerprint: string; name: string; role: 'main' | 'original' | 'remixer' | 'featured' }[]) {
    byFingerprint.set(r.fingerprint, [
      ...(byFingerprint.get(r.fingerprint) ?? []),
      { name: r.name, role: r.role },
    ]);
  }
  const credits = [...byFingerprint].map(([fingerprint, list]) => ({ fingerprint, credits: list }));

  const versions = (
    db.prepare('SELECT fingerprint, tags FROM track_version ORDER BY fingerprint').all() as {
      fingerprint: string;
      tags: string;
    }[]
  ).map((r) => ({ fingerprint: r.fingerprint, tags: JSON.parse(r.tags) as string[] }));

  const aliases = (
    db.prepare('SELECT alias, artist FROM artist_aliases ORDER BY alias_key').all() as {
      alias: string;
      artist: string;
    }[]
  ).map((r) => ({ alias: r.alias, artist: r.artist }));

  return { version: 1, edits, credits, versions, aliases };
}

/** Carga un respaldo: reemplaza lo que trae (por huella o por artista) y deja lo demás como estaba. */
export function importEdits(db: DatabaseSync, bus: EventBus, file: LibraryEditsFile): void {
  applyArrangement(db, bus, () => {
    const edit = db.prepare(
      `INSERT INTO track_edits (fingerprint, title, album, album_artist, updated_at) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT (fingerprint) DO UPDATE SET title = excluded.title, album = excluded.album,
         album_artist = excluded.album_artist, updated_at = excluded.updated_at`,
    );
    for (const e of file.edits) edit.run(e.fingerprint, e.title, e.album, e.albumArtist, Date.now());
    for (const c of file.credits) saveCredits(db, c.fingerprint, c.credits);
    for (const v of file.versions) saveVersion(db, v.fingerprint, v.tags);
    const alias = db.prepare(
      `INSERT INTO artist_aliases (alias_key, alias, artist) VALUES (?, ?, ?)
       ON CONFLICT (alias_key) DO UPDATE SET alias = excluded.alias, artist = excluded.artist`,
    );
    for (const a of file.aliases) {
      if (normalizeKey(a.alias) !== normalizeKey(a.artist))
        alias.run(normalizeKey(a.alias), a.alias, a.artist);
    }
  });
}

/** Ruta comparable: absoluta y, en Windows, sin distinguir mayúsculas. */
const pathKey = (p: string) => {
  const abs = path.resolve(p);
  return process.platform === 'win32' ? abs.toLowerCase() : abs;
};

/**
 * Créditos y marcas elegidos en la vista previa de una descarga, para las canciones ya escaneadas. Los arreglos que
 * la canción ya tenía (hechos a mano o de una descarga anterior) ganan: solo se completa lo que falta.
 */
export function saveDownloadCredits(
  db: DatabaseSync,
  bus: EventBus,
  root: { id: number; path: string },
  items: { filePath: string; title?: string; credits: Credit[] | null; versionTags: string[] | null }[],
): void {
  if (items.length === 0) return;
  const byPath = new Map(
    (
      db.prepare('SELECT fingerprint, rel_path FROM tracks WHERE root_id = ?').all(root.id) as {
        fingerprint: string;
        rel_path: string;
      }[]
    ).map((t) => [pathKey(path.join(root.path, t.rel_path)), t.fingerprint]),
  );
  const hasCredits = db.prepare('SELECT 1 FROM track_credits WHERE fingerprint = ? LIMIT 1');
  const hasVersion = db.prepare('SELECT 1 FROM track_version WHERE fingerprint = ?');
  const hasEdit = db.prepare('SELECT 1 FROM track_edits WHERE fingerprint = ?');
  const addTitle = db.prepare(
    'INSERT INTO track_edits (fingerprint, title, album, album_artist, updated_at) VALUES (?, ?, NULL, NULL, ?)',
  );
  const pending = items
    .map((item) => ({ ...item, fingerprint: byPath.get(pathKey(item.filePath)) }))
    .filter((item): item is typeof item & { fingerprint: string } => item.fingerprint !== undefined);
  if (pending.length === 0) return;

  applyArrangement(db, bus, () => {
    for (const item of pending) {
      if (item.credits?.some((c) => c.role === 'main') && !hasCredits.get(item.fingerprint)) {
        saveCredits(db, item.fingerprint, item.credits);
      }
      if (item.versionTags && !hasVersion.get(item.fingerprint))
        saveVersion(db, item.fingerprint, item.versionTags);
      // "Canción (X Cover) - Intérprete": yt-dlp dejó la canción como artista; el título se corrige acá.
      const song = item.title ? reversedSongTitle(item.title) : null;
      if (song && !hasEdit.get(item.fingerprint)) addTitle.run(item.fingerprint, song, Date.now());
    }
  });
}
