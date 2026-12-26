import type { Catalog, Selection } from '@dsmn/shared';

/** Plazos que se pueden elegir en Ajustes ("Quitar lo que no escucho hace…"). */
export const CLEANUP_DAYS = [30, 60, 90, 180] as const;

const DAY_MS = 86_400_000;

export interface CleanupSettings {
  /** null = Nunca (apagada). */
  days: number | null;
  /** Si está apagado, solo se quitan álbumes. */
  includePlaylists: boolean;
}

export const DEFAULT_CLEANUP: CleanupSettings = { days: null, includePlaylists: false };

/** Algo que la limpieza desmarcó: se muestra en el aviso y en "Quitado últimamente". */
export interface CleanupEntry {
  kind: 'album' | 'playlist';
  id: string;
  name: string;
  removedAt: number;
}

export interface CleanupInput {
  catalog: Catalog;
  selection: Selection[];
  /** Cuándo se marcó cada cosa (clave `kind:id`). */
  marks: Map<string, number>;
  /** Última vez que sonó cada canción en el celular. */
  lastPlays: Map<string, number>;
  settings: CleanupSettings;
  now: number;
  /** Canciones que no se pueden tocar (la que suena). */
  protectedTrackIds: Set<string>;
}

/**
 * Qué desmarcar porque no se escucha hace más del plazo. Cuenta lo más reciente entre cuándo se marcó y la
 * última escucha de cualquiera de sus canciones (sin importar desde dónde sonó). Favoritas nunca se quitan.
 */
export function planCleanup(input: CleanupInput): CleanupEntry[] {
  const { catalog, settings, now } = input;
  if (settings.days === null) return [];
  const limit = settings.days * DAY_MS;
  const albums = new Map(catalog.albums.map((a) => [a.id, a]));
  const playlists = new Map(catalog.playlists.map((p) => [p.id, p]));
  const out: CleanupEntry[] = [];

  for (const sel of input.selection) {
    let found: { kind: CleanupEntry['kind']; name: string; trackIds: string[] } | undefined;
    if (sel.kind === 'album') {
      const album = albums.get(sel.id);
      found = album && { kind: 'album', name: album.title, trackIds: album.trackIds };
    } else if (sel.kind === 'playlist' && settings.includePlaylists) {
      const playlist = playlists.get(sel.id);
      found = playlist && { kind: 'playlist', name: playlist.name, trackIds: playlist.trackIds };
    }
    if (!found || found.trackIds.some((id) => input.protectedTrackIds.has(id))) continue;

    let active = input.marks.get(`${sel.kind}:${sel.id}`) ?? now;
    for (const id of found.trackIds) active = Math.max(active, input.lastPlays.get(id) ?? 0);
    if (now - active > limit) {
      out.push({ kind: found.kind, id: sel.id, name: found.name, removedAt: now });
    }
  }
  return out;
}
