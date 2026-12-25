import { KNOWN_VERSION_TAGS, parseSongTitle } from './dedupe.ts';
import { normalizeKey } from './normalize.ts';
import type { Credit } from './schemas.ts';

/** Créditos, marcas de versión y si parece la versión oficial, deducidos de un video de YouTube. */
export interface DetectedCredits {
  credits: Credit[];
  versionTags: string[];
  official: boolean;
}

/** Marcas que nunca son la versión oficial del artista, aunque la suba su canal. */
const NOT_OFFICIAL = new Set(['remix', 'sped up', 'slowed', 'nightcore']);

const SPLIT = /^(.+?)\s+[-–—]\s+(.+)$/;
const GROUP = /[([【]([^)\]】]*)[)\]】]/g;
const FEAT = /^(?:feat\.?|ft\.?|featuring)\s+(.+)$/i;
const LOOSE_FEAT = /(?:^|\s)(?:feat\.?|ft\.?|featuring)\s+(.+)$/i;
const REMIX = /^(.*?)\s*remix$/i;
const COVER = /^(?:cover\s+(?:de|by|of)\s+(.+)|(.+?)\s+cover)$/i;
/** "(Official Remix)", "(Extended Remix)": no nombran a nadie. */
const NOT_A_NAME = /^(official|oficial|original|extended|radio|club|the)$/i;

/** El grupo ("Soda Stereo Cover", "DJ Kolo Remix") nombra al original o al remixer. */
function groupNamesSomeone(inner: string): boolean {
  const t = inner.trim();
  const name = (REMIX.exec(t)?.[1] ?? COVER.exec(t)?.[1] ?? COVER.exec(t)?.[2])?.trim();
  return Boolean(name) && !NOT_A_NAME.test(name!);
}

/** El texto tiene un "(X Remix)" o "(X cover)" con un nombre de verdad. */
function namesSomeone(text: string): boolean {
  return [...text.matchAll(GROUP)].some(([, inner]) => groupNamesSomeone(inner!));
}

/**
 * En "Canción (X Cover) - Intérprete" la canción va primero; al bajarlo, yt-dlp la toma como artista. Devuelve el
 * nombre de la canción sin el grupo del crédito ("Persiana Americana"), o null si el título no viene en ese orden.
 */
export function reversedSongTitle(title: string): string | null {
  const split = SPLIT.exec(title);
  if (!split || !namesSomeone(split[1]!)) return null;
  const song = split[1]!
    .replace(GROUP, (group, inner: string) => (groupNamesSomeone(inner) ? ' ' : group))
    .replace(/\s+/g, ' ')
    .trim();
  return song || null;
}

/** Nombre del canal sin " - Topic", "VEVO" ni " Official". */
function channelName(channel: string | null): string {
  return (channel ?? '')
    .replace(/\s*-\s*topic$/i, '')
    .replace(/vevo$/i, '')
    .replace(/\s*official$/i, '')
    .trim();
}

/**
 * Créditos de un video: el artista principal (de YouTube Music, de "Artista - Canción" o del canal), el remixer de
 * "(X Remix)", el original de "(X cover)" / "(cover de X)" y los invitados de "feat.". Los nombres quedan tal como
 * vienen, con mayúsculas y tildes.
 */
export function detectCredits(title: string, channel: string | null, ytArtists?: string[]): DetectedCredits {
  const parsedTags = parseSongTitle(title, channel).tags.filter((t) => KNOWN_VERSION_TAGS.includes(t));
  const split = SPLIT.exec(title);
  let mainName = split ? split[1]!.trim() : channelName(channel);
  let rest = split ? split[2]! : title;
  // "Canción (X Cover) - Intérprete": un cover o remix con nombre del lado izquierdo dice que ahí está la canción y
  // el intérprete a la derecha (hasta el próximo guion: "- Live In Studio" no es parte del nombre).
  if (split && namesSomeone(split[1]!)) {
    rest = split[1]!;
    mainName = (SPLIT.exec(split[2]!)?.[1] ?? split[2]!).trim();
  }

  const extra: Credit[] = [];
  const add = (name: string | undefined, role: Credit['role']) => {
    const clean = name?.trim();
    if (clean && !NOT_A_NAME.test(clean)) extra.push({ name: clean, role });
  };

  // "Artista ft. Otro - Canción": el invitado también puede venir del lado del artista.
  const featInMain = LOOSE_FEAT.exec(mainName);
  if (featInMain) {
    add(featInMain[1], 'featured');
    mainName = mainName.slice(0, featInMain.index).trim();
  }

  rest = rest.replace(GROUP, (_group, inner: string) => {
    const text = inner.trim();
    const feat = FEAT.exec(text);
    const remix = REMIX.exec(text);
    const cover = COVER.exec(text);
    if (feat) add(feat[1], 'featured');
    else if (remix) add(remix[1], 'remixer');
    else if (cover) add(cover[1] ?? cover[2], 'original');
    return ' ';
  });
  const looseFeat = LOOSE_FEAT.exec(rest.trim());
  if (looseFeat) add(looseFeat[1], 'featured');

  const fromYt = (ytArtists ?? []).map((a) => a.trim()).filter(Boolean);
  const mains: Credit[] = fromYt.length
    ? fromYt.map((name, i) => ({ name, role: i === 0 ? 'main' : 'featured' }))
    : mainName
      ? [{ name: mainName, role: 'main' }]
      : [];
  const seen = new Set(mains.map((c) => normalizeKey(c.name)));
  const credits = [...mains, ...extra.filter((c) => !seen.has(normalizeKey(c.name)))];
  // Si se nombra al original o al remixer, la marca va aunque el título la escriba de otra forma.
  const versionTags = [...parsedTags];
  const ensure = (role: Credit['role'], tag: string) => {
    if (credits.some((c) => c.role === role) && !versionTags.includes(tag)) versionTags.push(tag);
  };
  ensure('original', 'cover');
  ensure('remixer', 'remix');

  const sameAsChannel =
    Boolean(split) && mainName !== '' && normalizeKey(channelName(channel)) === normalizeKey(mainName);
  const officialChannel = /\s-\s*topic$/i.test(channel ?? '') || /vevo$/i.test(channel ?? '');
  const official =
    credits.length > 0 &&
    !versionTags.some((t) => NOT_OFFICIAL.has(t)) &&
    (fromYt.length > 0 || officialChannel || sameAsChannel);

  return { credits, versionTags, official };
}

/** Nombre en español de cada marca de versión conocida, para mostrarla. */
const VERSION_LABELS: Record<string, string> = {
  live: 'En vivo',
  remix: 'Remix',
  acoustic: 'Acústico',
  extended: 'Extended',
  'sped up': 'Sped up',
  slowed: 'Slowed',
  nightcore: 'Nightcore',
  instrumental: 'Instrumental',
  cover: 'Cover',
  karaoke: 'Karaoke',
  demo: 'Demo',
  'radio edit': 'Radio edit',
  unplugged: 'Unplugged',
};

/** Cómo se muestra una marca de versión; las que no son conocidas quedan tal cual. */
export const versionLabel = (tag: string): string => VERSION_LABELS[tag] ?? tag;

/** Nota corta de los créditos extra: "cover de X", "remix de X" o "con X"; null si solo hay principales. */
export function creditNote(credits: Credit[]): string | null {
  const names = (role: Credit['role']) =>
    credits
      .filter((c) => c.role === role)
      .map((c) => c.name)
      .join(', ');
  const parts = [
    names('original') && `cover de ${names('original')}`,
    names('remixer') && `remix de ${names('remixer')}`,
    names('featured') && `con ${names('featured')}`,
  ].filter(Boolean);
  return parts.length ? parts.join(' · ') : null;
}
