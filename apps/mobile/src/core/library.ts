import {
  buildArtistIndex,
  creditsOf,
  normalizeKey,
  resolveSelection,
  searchKey,
  type Album,
  type ArtistIndexEntry,
  type Catalog,
  type Playlist,
  type Selection,
  type Track,
} from '@dsmn/shared';
import { plural } from './text.ts';

/** Id de la lista especial Favoritas en la app (no choca con los de las listas, que son UUID). */
export const FAVORITES_ID = 'favoritas';

/**
 * Un artista con lo suyo que está descargado, repartido en secciones (canciones, remixes, covers…); `playIds` es lo
 * que suena con Reproducir.
 */
export type ArtistEntry = ArtistIndexEntry;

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
  const artists = buildArtistIndex({ albums, tracks, artistImages: catalog.artistImages });
  const seen = new Set<string>();
  const favorites = tracks
    .filter((t) => t.favoritedAt)
    .sort((a, b) => b.favoritedAt! - a.favoritedAt!)
    .filter((t) => !seen.has(t.fingerprint) && seen.add(t.fingerprint));

  return { albums, artists, playlists, tracks, favorites };
}

/** "3 canciones · 1 álbum" (las propias, covers incluidos) o, si solo aparece en canciones de otros, "2 apariciones". */
export function artistDetails(artist: ArtistEntry): string {
  const songs = artist.sections.songs.length + artist.sections.covers.length;
  if (songs === 0) return plural(artist.playIds.length, 'aparición', 'apariciones');
  return `${plural(songs, 'canción', 'canciones')} · ${plural(artist.albumIds.length, 'álbum', 'álbumes')}`;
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

/** El artista de la canción con pantalla propia: uno de sus principales o, si no, cualquiera donde aparezca. */
export function artistPageFor(track: Track, view: LibraryView): string | null {
  const has = (a: ArtistEntry) => Object.values(a.sections).some((ids) => ids.includes(track.id));
  const mains = new Set(
    creditsOf(track)
      .filter((c) => c.role === 'main')
      .map((c) => normalizeKey(c.name)),
  );
  const own = view.artists.find((a) => mains.has(normalizeKey(a.name)) && has(a));
  return (own ?? view.artists.find(has))?.name ?? null;
}

/** Los otros álbumes descargados del mismo artista del álbum, por año (sin año al final) y título. */
export function moreFromArtist(view: LibraryView, album: Album): Album[] {
  const key = normalizeKey(album.artist);
  return view.albums
    .filter((a) => a.id !== album.id && normalizeKey(a.artist) === key)
    .sort((a, b) => (a.year ?? Infinity) - (b.year ?? Infinity) || a.title.localeCompare(b.title, 'es'));
}

interface SearchEntry {
  track: Track;
  key: string;
  haystack: string;
}

/** Claves de búsqueda de cada canción, calculadas una vez por catálogo (no en cada letra que se escribe). */
const searchIndex = new WeakMap<Catalog, SearchEntry[]>();

function searchEntries(catalog: Catalog): SearchEntry[] {
  let entries = searchIndex.get(catalog);
  if (!entries) {
    const albumTitle = new Map(catalog.albums.map((a) => [a.id, a.title]));
    entries = catalog.tracks.map((track) => {
      const key = searchKey(track.title);
      const haystack = `${key} ${searchKey(track.artist)} ${searchKey(albumTitle.get(track.albumId) ?? '')}`;
      return { track, key, haystack };
    });
    searchIndex.set(catalog, entries);
  }
  return entries;
}

/**
 * Busca en toda la música de la compu (no solo lo descargado) por título, artista o álbum. Una por huella, sin
 * las que ya están en `exclude` (ni sus copias). Primero las que empiezan con la consulta, cada grupo por título.
 */
export function searchTracks(catalog: Catalog, query: string, exclude: Set<string>, limit = 200): Track[] {
  const q = searchKey(query.trim());
  if (!q) return [];
  const taken = new Set(catalog.tracks.filter((t) => exclude.has(t.id)).map((t) => t.fingerprint));
  const starts: SearchEntry[] = [];
  const rest: SearchEntry[] = [];
  for (const entry of searchEntries(catalog)) {
    if (taken.has(entry.track.fingerprint) || !entry.haystack.includes(q)) continue;
    taken.add(entry.track.fingerprint);
    (entry.key.startsWith(q) ? starts : rest).push(entry);
  }
  // Las claves ya están en minúsculas y sin tildes: compararlas directo da el mismo orden y es mucho más rápido
  // que localeCompare, que en el celular es lento con miles de canciones.
  const byTitle = (a: SearchEntry, b: SearchEntry) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0);
  return [...starts.sort(byTitle), ...rest.sort(byTitle)].slice(0, limit).map((e) => e.track);
}
