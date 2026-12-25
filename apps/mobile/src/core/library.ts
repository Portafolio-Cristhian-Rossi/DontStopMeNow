import {
  VARIOUS_ARTISTS,
  resolveSelection,
  type Album,
  type Catalog,
  type Playlist,
  type Selection,
  type Track,
} from '@dsmn/shared';

/** Id de la lista especial Favoritas en la app (no choca con los de las listas, que son UUID). */
export const FAVORITES_ID = 'favoritas';

/** Un artista con todo lo suyo que está descargado, en orden de álbum. */
export interface ArtistEntry {
  name: string;
  albumIds: string[];
  trackIds: string[];
  coverId: string | null;
}

export interface LibraryView {
  albums: Album[];
  artists: ArtistEntry[];
  playlists: Playlist[];
  tracks: Track[];
  /** Favoritas descargadas, la última marcada primero (una vez por huella aunque haya copias). */
  favorites: Track[];
}

/** La biblioteca que se puede escuchar sin conexión: solo lo que ya está descargado. */
export function libraryView(catalog: Catalog, downloadedIds: Set<string>): LibraryView {
  const keep = (ids: string[]) => ids.filter((id) => downloadedIds.has(id));
  const albums = catalog.albums
    .map((a) => ({ ...a, trackIds: keep(a.trackIds) }))
    .filter((a) => a.trackIds.length > 0);
  const playlists = catalog.playlists
    .map((p) => ({ ...p, trackIds: keep(p.trackIds) }))
    .filter((p) => p.trackIds.length > 0);

  const tracks = catalog.tracks.filter((t) => downloadedIds.has(t.id));
  const artists = buildArtists(albums, tracks);
  const seen = new Set<string>();
  const favorites = tracks
    .filter((t) => t.favoritedAt)
    .sort((a, b) => b.favoritedAt! - a.favoritedAt!)
    .filter((t) => !seen.has(t.fingerprint) && seen.add(t.fingerprint));

  return { albums, artists, playlists, tracks, favorites };
}

/**
 * Cada canción cuenta para el artista de su álbum; en los álbumes de "Varios artistas" (playlists bajadas de
 * YouTube) cuenta además para su propio artista, así se puede escuchar a cada uno por separado.
 */
function buildArtists(albums: Album[], tracks: Track[]): ArtistEntry[] {
  const byId = new Map(tracks.map((t) => [t.id, t]));
  const entries = new Map<string, ArtistEntry>();
  const entry = (name: string) => {
    let e = entries.get(name);
    if (!e) entries.set(name, (e = { name, albumIds: [], trackIds: [], coverId: null }));
    return e;
  };
  const add = (e: ArtistEntry, album: Album, trackId: string) => {
    if (!e.albumIds.includes(album.id)) e.albumIds.push(album.id);
    if (!e.trackIds.includes(trackId)) e.trackIds.push(trackId);
    e.coverId ??= album.coverId ?? byId.get(trackId)?.coverId ?? null;
  };
  for (const album of albums) {
    for (const id of album.trackIds) {
      add(entry(album.artist), album, id);
      const own = byId.get(id)?.artist;
      if (album.artist === VARIOUS_ARTISTS && own && own !== album.artist) add(entry(own), album, id);
    }
  }
  return [...entries.values()].sort((a, b) => a.name.localeCompare(b.name, 'es'));
}

/** Función que suma tamaños de canciones; arma el índice una sola vez por catálogo. */
export function sizeLookup(catalog: Catalog): (trackIds: string[]) => number {
  const sizes = new Map(catalog.tracks.map((t) => [t.id, t.size]));
  return (trackIds) => trackIds.reduce((sum, id) => sum + (sizes.get(id) ?? 0), 0);
}

/** Cuántas canciones distintas y cuántos bytes suma la selección (las compartidas cuentan una vez). */
export function selectionSummary(
  catalog: Catalog,
  selection: Selection[],
): { trackCount: number; bytes: number } {
  const ids = resolveSelection(catalog, selection).trackIds;
  return { trackCount: ids.size, bytes: sizeLookup(catalog)([...ids]) };
}

export function entrySize(catalog: Catalog, trackIds: string[]): number {
  return sizeLookup(catalog)(trackIds);
}
