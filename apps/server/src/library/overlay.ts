import type { DatabaseSync } from 'node:sqlite';
import { KNOWN_VERSION_TAGS, normalizeKey, parseSongTitle, type Credit } from '@dsmn/shared';

/** Datos corregidos a mano; null deja el de la etiqueta del archivo. */
export interface TrackEdit {
  title: string | null;
  album: string | null;
  albumArtist: string | null;
}

/**
 * Lo que la biblioteca guarda encima de las etiquetas de los archivos: ediciones, créditos y marcas por huella, y
 * alias de artistas por nombre (clave `normalizeKey`).
 */
export interface Overlay {
  edits: Map<string, TrackEdit>;
  credits: Map<string, Credit[]>;
  versions: Map<string, string[]>;
  aliases: Map<string, string>;
}

/** Datos de una canción como los leyó el escaneo. */
export interface TagMeta {
  fingerprint: string;
  title: string;
  artist: string;
  album: string;
  albumArtist: string | null;
}

export interface EffectiveMeta {
  title: string;
  artist: string;
  album: string;
  albumArtist: string | null;
  credits: Credit[];
  versionTags: string[];
}

const MAX_ALIAS_STEPS = 10;

export function loadOverlay(db: DatabaseSync): Overlay {
  const edits = new Map<string, TrackEdit>();
  for (const r of db.prepare('SELECT fingerprint, title, album, album_artist FROM track_edits').all() as {
    fingerprint: string;
    title: string | null;
    album: string | null;
    album_artist: string | null;
  }[]) {
    edits.set(r.fingerprint, { title: r.title, album: r.album, albumArtist: r.album_artist });
  }

  const credits = new Map<string, Credit[]>();
  for (const r of db
    .prepare('SELECT fingerprint, name, role FROM track_credits ORDER BY fingerprint, position')
    .all() as { fingerprint: string; name: string; role: Credit['role'] }[]) {
    const list = credits.get(r.fingerprint) ?? [];
    list.push({ name: r.name, role: r.role });
    credits.set(r.fingerprint, list);
  }

  const versions = new Map<string, string[]>();
  for (const r of db.prepare('SELECT fingerprint, tags FROM track_version').all() as {
    fingerprint: string;
    tags: string;
  }[]) {
    versions.set(r.fingerprint, JSON.parse(r.tags) as string[]);
  }

  const aliases = new Map<string, string>();
  for (const r of db.prepare('SELECT alias_key, artist FROM artist_aliases').all() as {
    alias_key: string;
    artist: string;
  }[]) {
    aliases.set(r.alias_key, r.artist);
  }

  return { edits, credits, versions, aliases };
}

/** Nombres ya resueltos de cada overlay: el mismo artista aparece en miles de canciones y normalizar es caro. */
const resolvedCache = new WeakMap<Overlay, Map<string, string>>();

/** El artista al que apunta un nombre siguiendo los alias; corta las cadenas largas y los ciclos. */
export function resolveArtist(name: string, overlay: Overlay): string {
  let cache = resolvedCache.get(overlay);
  if (!cache) resolvedCache.set(overlay, (cache = new Map()));
  const hit = cache.get(name);
  if (hit !== undefined) return hit;
  let current = name;
  const seen = new Set<string>();
  for (let i = 0; i < MAX_ALIAS_STEPS; i++) {
    const key = normalizeKey(current);
    if (seen.has(key)) break;
    seen.add(key);
    const next = overlay.aliases.get(key);
    if (next === undefined) break;
    current = next;
  }
  cache.set(name, current);
  return current;
}

/** La canción con los arreglos aplicados: lo único que ven los álbumes y el catálogo. */
export function effectiveMeta(tag: TagMeta, overlay: Overlay, opts: { tags?: boolean } = {}): EffectiveMeta {
  const edit = overlay.edits.get(tag.fingerprint);
  const title = edit?.title ?? tag.title;
  const stored = overlay.credits.get(tag.fingerprint);
  const credits = (stored?.length ? stored : [{ name: tag.artist, role: 'main' as const }]).map((c) => ({
    name: resolveArtist(c.name, overlay),
    role: c.role,
  }));
  const mains = credits.filter((c) => c.role === 'main').map((c) => c.name);
  const albumArtist = edit?.albumArtist ?? tag.albumArtist;
  return {
    title,
    artist: mains.length ? mains.join(', ') : resolveArtist(tag.artist, overlay),
    album: edit?.album ?? tag.album,
    albumArtist: albumArtist === null ? null : resolveArtist(albumArtist, overlay),
    credits,
    // Las marcas cuestan (se analiza el título) y armar álbumes no las usa: `tags: false` las saltea.
    versionTags:
      opts.tags === false
        ? []
        : (overlay.versions.get(tag.fingerprint) ??
          parseSongTitle(title, null).tags.filter((t) => KNOWN_VERSION_TAGS.includes(t))),
  };
}
