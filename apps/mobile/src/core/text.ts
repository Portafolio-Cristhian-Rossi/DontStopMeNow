import { KNOWN_VERSION_TAGS, creditNote, versionLabel, type Track } from '@dsmn/shared';

/** "1 canción", "3 canciones": el número con la palabra en singular o plural. */
export const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** Marcas de versión y de quién es ("Remix · remix de DJ Kolo"), con las mismas etiquetas que la web. */
export function trackMarks(track: Track): string | null {
  const tags = (track.versionTags ?? []).filter((t) => KNOWN_VERSION_TAGS.includes(t)).map(versionLabel);
  const note = creditNote(track.credits ?? []);
  const parts = note ? [...tags, note] : tags;
  return parts.length > 0 ? parts.join(' · ') : null;
}
