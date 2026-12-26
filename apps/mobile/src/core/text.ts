import { KNOWN_VERSION_TAGS, creditNote, versionLabel, type Track } from '@dsmn/shared';
import type { CleanupEntry } from './cleanup.ts';

/** "1 canción", "3 canciones": el número con la palabra en singular o plural. */
export const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** Marcas de versión y de quién es ("Remix · remix de DJ Kolo"), con las mismas etiquetas que la web. */
export function trackMarks(track: Track): string | null {
  const tags = (track.versionTags ?? []).filter((t) => KNOWN_VERSION_TAGS.includes(t)).map(versionLabel);
  const note = creditNote(track.credits ?? []);
  const parts = note ? [...tags, note] : tags;
  return parts.length > 0 ? parts.join(' · ') : null;
}

/** Aviso de la limpieza automática: el nombre si es una sola cosa; si no, cuántos álbumes y listas. */
export function cleanupNotice(entries: CleanupEntry[], days: number): string {
  const only = entries.length === 1 ? entries[0] : undefined;
  if (only) {
    return `Se quitó «${only.name}»: no ${only.kind === 'album' ? 'lo' : 'la'} escuchabas hace ${days} días`;
  }
  const albums = entries.filter((e) => e.kind === 'album').length;
  const lists = entries.length - albums;
  const parts = [
    albums > 0 ? plural(albums, 'álbum', 'álbumes') : null,
    lists > 0 ? plural(lists, 'lista', 'listas') : null,
  ].filter(Boolean);
  return `Se quitaron ${parts.join(' y ')} que no escuchabas hace ${days} días`;
}
