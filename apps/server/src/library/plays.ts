import type { DatabaseSync } from 'node:sqlite';
import type { PlayRequest } from '@dsmn/shared';
import { HttpError } from '../http/errors.ts';

/**
 * Guarda una escucha por la huella de la canción (sobrevive a mover el archivo). Repetida no se duplica. No sube la
 * revisión: las escuchas no cambian el catálogo.
 */
export function recordPlay(db: DatabaseSync, req: PlayRequest, source: string): void {
  const row = db.prepare('SELECT fingerprint FROM tracks WHERE id = ?').get(req.trackId) as
    { fingerprint: string } | undefined;
  if (!row) throw new HttpError(404, 'not_found', 'Canción inexistente');
  db.prepare(
    'INSERT OR IGNORE INTO plays (id, fingerprint, played_at, ms_played, source) VALUES (?, ?, ?, ?, ?)',
  ).run(req.id, row.fingerprint, req.playedAt, req.msPlayed, source);
}
