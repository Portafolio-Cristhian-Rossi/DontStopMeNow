import type { DatabaseSync } from 'node:sqlite';
import { artistImageKey } from '@dsmn/shared';
import type { EventBus } from '../events.ts';
import { HttpError } from '../http/errors.ts';
import { saveCover } from '../scan/covers.ts';
import { bumpRevision } from './revision.ts';

/** Lo más que pesa una imagen importada (la web ya la manda achicada a 600×600; esto es un tope de seguridad). */
export const ARTIST_IMAGE_MAX_BYTES = 2 * 1024 * 1024;

/** Formatos que se aceptan al importar, reconocidos por su contenido y no por lo que dice el pedido. */
export function sniffImage(data: Uint8Array): string | null {
  const starts = (bytes: number[], at = 0) => bytes.every((b, i) => data[at + i] === b);
  if (starts([0xff, 0xd8, 0xff])) return 'image/jpeg';
  if (starts([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'image/png';
  if (starts([0x52, 0x49, 0x46, 0x46]) && starts([0x57, 0x45, 0x42, 0x50], 8)) return 'image/webp';
  return null;
}

/** Imágenes elegidas: clave del artista → id de portada. */
export function loadArtistImages(db: DatabaseSync): Record<string, string> {
  const rows = db.prepare('SELECT artist_key, cover_id FROM artist_images').all() as {
    artist_key: string;
    cover_id: string;
  }[];
  return Object.fromEntries(rows.map((r) => [r.artist_key, r.cover_id]));
}

/** Usa como imagen del artista una portada que ya está guardada. */
export function setArtistImage(db: DatabaseSync, bus: EventBus, artist: string, coverId: string): void {
  if (!db.prepare('SELECT 1 FROM covers WHERE id = ?').get(coverId)) {
    throw new HttpError(404, 'not_found', 'Portada inexistente');
  }
  const key = artistImageKey(artist);
  if (!key) throw new HttpError(400, 'bad_request', 'Falta el artista');
  db.prepare(
    `INSERT INTO artist_images (artist_key, cover_id, updated_at) VALUES (?, ?, ?)
     ON CONFLICT (artist_key) DO UPDATE SET cover_id = excluded.cover_id, updated_at = excluded.updated_at`,
  ).run(key, coverId, Date.now());
  bumpRevision(db, bus);
}

/** Guarda una imagen importada como portada y la usa para el artista; devuelve su id. */
export function importArtistImage(
  db: DatabaseSync,
  bus: EventBus,
  coversDir: string,
  artist: string,
  data: Buffer,
): string {
  const mime = sniffImage(data);
  if (!mime) throw new HttpError(400, 'bad_request', 'El archivo no es una imagen JPG, PNG o WebP');
  const coverId = saveCover(db, coversDir, { mime, data });
  setArtistImage(db, bus, artist, coverId);
  return coverId;
}

/** Vuelve a la imagen automática (la portada de uno de sus álbumes). */
export function clearArtistImage(db: DatabaseSync, bus: EventBus, artist: string): void {
  const result = db.prepare('DELETE FROM artist_images WHERE artist_key = ?').run(artistImageKey(artist));
  if (result.changes > 0) bumpRevision(db, bus);
}
