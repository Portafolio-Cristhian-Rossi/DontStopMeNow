import { VARIOUS_ARTISTS } from './constants.ts';
import { normalizeKey } from './normalize.ts';
import type { Album, Catalog, Credit, Track } from './schemas.ts';

/** Ids de canción de cada sección de la página de un artista. */
export interface ArtistSections {
  /** Suyas: es el artista principal y no es remix ni cover. */
  songs: string[];
  /** Remixes de sus canciones (o hechos por él como principal). */
  remixes: string[];
  /** Covers que otros hicieron de sus canciones. */
  versions: string[];
  /** Covers que él hizo de canciones de otros. */
  covers: string[];
  /** Donde aparece como invitado o como remixer. */
  appearsIn: string[];
}

export interface ArtistIndexEntry {
  name: string;
  albumIds: string[];
  coverId: string | null;
  sections: ArtistSections;
  /** Lo que suena con "Reproducir": las suyas y sus covers (o, si no tiene, todo donde aparece). */
  playIds: string[];
}

type Section = keyof ArtistSections;

/** Créditos de una canción; los servidores viejos solo mandan `artist`, que vale como principal. */
export const creditsOf = (track: Track): Credit[] => track.credits ?? [{ name: track.artist, role: 'main' }];

function sectionFor(role: Credit['role'], tags: string[]): Section {
  const remix = tags.includes('remix');
  const cover = tags.includes('cover');
  if (role === 'main') return remix ? 'remixes' : cover ? 'covers' : 'songs';
  if (role === 'original') return remix ? 'remixes' : 'versions';
  return 'appearsIn';
}

/** Prioridad cuando el mismo artista tiene varios créditos en una canción: queda en una sola sección. */
const ROLE_ORDER: Credit['role'][] = ['main', 'original', 'remixer', 'featured'];

/**
 * Artistas de la biblioteca con sus canciones repartidas en secciones. Cada canción cuenta para sus créditos y, si su
 * álbum no es de "Varios artistas", también para el artista del álbum. Los nombres se comparan sin distinguir
 * mayúsculas y se muestra el primero que aparece. El orden de las canciones sigue al de los álbumes.
 */
export function buildArtistIndex(catalog: Pick<Catalog, 'albums' | 'tracks'>): ArtistIndexEntry[] {
  const byId = new Map(catalog.tracks.map((t) => [t.id, t]));
  const albumOf = new Map<string, Album>();
  const ordered: Track[] = [];
  for (const album of catalog.albums) {
    for (const id of album.trackIds) {
      const t = byId.get(id);
      if (t && !albumOf.has(id)) {
        albumOf.set(id, album);
        ordered.push(t);
      }
    }
  }
  for (const t of catalog.tracks) if (!albumOf.has(t.id)) ordered.push(t);

  const entries = new Map<string, ArtistIndexEntry>();
  const entry = (name: string) => {
    const key = normalizeKey(name);
    let e = entries.get(key);
    if (!e) {
      e = {
        name,
        albumIds: [],
        coverId: null,
        sections: { songs: [], remixes: [], versions: [], covers: [], appearsIn: [] },
        playIds: [],
      };
      entries.set(key, e);
    }
    return e;
  };

  for (const track of ordered) {
    const album = albumOf.get(track.id);
    const credits = [...creditsOf(track)];
    if (album && album.artist !== VARIOUS_ARTISTS) credits.push({ name: album.artist, role: 'main' });
    const best = new Map<string, Credit>();
    for (const credit of credits) {
      const key = normalizeKey(credit.name);
      if (!key || key === normalizeKey(VARIOUS_ARTISTS)) continue;
      const current = best.get(key);
      if (!current || ROLE_ORDER.indexOf(credit.role) < ROLE_ORDER.indexOf(current.role))
        best.set(key, credit);
    }
    const tags = track.versionTags ?? [];
    for (const credit of best.values()) {
      const e = entry(credit.name);
      const section = sectionFor(credit.role, tags);
      e.sections[section].push(track.id);
      if ((section === 'songs' || section === 'covers') && album && !e.albumIds.includes(album.id)) {
        e.albumIds.push(album.id);
      }
    }
  }

  for (const e of entries.values()) {
    const own = [...e.sections.songs, ...e.sections.covers];
    const all = own.length ? own : [...e.sections.remixes, ...e.sections.versions, ...e.sections.appearsIn];
    e.playIds = [...new Set(all)];
    const albums = e.albumIds.map((id) => catalog.albums.find((a) => a.id === id));
    e.coverId =
      albums.find((a) => a?.coverId)?.coverId ??
      e.playIds.map((id) => byId.get(id)?.coverId).find((c) => c) ??
      null;
  }

  return [...entries.values()].sort((a, b) => a.name.localeCompare(b.name, 'es'));
}
