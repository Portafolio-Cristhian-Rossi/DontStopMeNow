import { VARIOUS_ARTISTS } from '@dsmn/shared';

/**
 * La receta de descarga del usuario (D:\Music\Descargar Playlist.txt), adaptada a bajar de a una canción: sin
 * --embed-subs (no hace nada en MP3) y sin --sleep-interval (la pausa entre canciones la maneja la cola).
 */
const RECIPE = [
  '-x',
  '--audio-format',
  'mp3',
  '--add-metadata',
  '--embed-thumbnail',
  '--convert-thumbnails',
  'jpg',
  '--sleep-requests',
  '2',
  '--postprocessor-args',
  'ffmpeg:-id3v2_version 3',
];

/** "Artista - Canción" en el título del video: separa artista y título (si no tiene guion, queda el canal). */
const SPLIT_TITLE = ['--parse-metadata', 'title:(?P<artist>.+?)\\s+[-–—]\\s+(?P<title>.+)'];

/** Ruido de YouTube entre paréntesis o corchetes: "(Lyrics)", "[Official Video]", "(video oficial)". */
const NOISE_IN_GROUPS =
  '(?i)\\s*[(\\[][^)\\]]*\\b(?:official|oficial|lyrics?|letra|video oficial|audio|hd|4k|visualizer)\\b[^)\\]]*[)\\]]';
/** Ruido suelto al final: "… HD", "… OFICIAL". */
const NOISE_AT_END = '(?i)\\s+(?:hd|4k|oficial|official)$';
const CLEAN_TITLE = [
  '--replace-in-metadata',
  'title',
  NOISE_IN_GROUPS,
  '',
  '--replace-in-metadata',
  'title',
  NOISE_AT_END,
  '',
];

/** Separador interno de `albumArgs`: no aparece en títulos reales. */
const SEP = '<<dsmn>>';

/** Texto literal dentro de una plantilla de yt-dlp: el % se duplica y los dos puntos se escapan. */
const literal = (text: string) => text.replace(/%/g, '%%').replace(/:/g, '\\:');

/**
 * Para las canciones de una playlist: si YouTube no trae álbum, el álbum pasa a ser el nombre de la playlist
 * y el artista del álbum "Varios artistas", así la Biblioteca las agrupa en un solo álbum. La expresión solo
 * coincide cuando el álbum venía vacío, así que no pisa el álbum real de YouTube Music.
 */
export function albumArgs(album: string): string[] {
  const from = `%(album|)s${SEP}${literal(album)}${SEP}${VARIOUS_ARTISTS}`;
  return ['--parse-metadata', `${from}:^${SEP}(?P<album>.+)${SEP}(?P<album_artist>.+)$`];
}

/** Lista los videos de un link sin bajar nada. */
export const PREVIEW_ARGS = ['--flat-playlist', '-J', '--no-warnings'];

/** Líneas que el adaptador interpreta: progreso y archivo final. */
const PROGRESS_TEMPLATE =
  'download:dsmn-progress %(progress.downloaded_bytes)s %(progress.total_bytes)s %(progress.total_bytes_estimate)s';
const FILE_TEMPLATE = 'after_move:dsmn-file %(filepath)s';

/** Ancho de la numeración "NN - Título": tres dígitos para playlists de más de 99 videos. */
export function numberWidthFor(playlistSize: number): 2 | 3 {
  return playlistSize > 99 ? 3 : 2;
}

export function outputTemplate(position: number | null, numberWidth: number): string {
  if (position === null) return '%(title)s.%(ext)s';
  return `${String(position).padStart(numberWidth, '0')} - %(title)s.%(ext)s`;
}

export function buildDownloadArgs(o: {
  videoUrl: string;
  destDir: string;
  tempDir: string;
  position: number | null;
  numberWidth: number;
  /** Nombre de la playlist, que pasa a ser el álbum; null en un video suelto. */
  album?: string | null;
}): string[] {
  return [
    ...RECIPE,
    ...SPLIT_TITLE,
    ...CLEAN_TITLE,
    ...(o.album ? albumArgs(o.album) : []),
    '--no-playlist',
    '--newline',
    // --print implica --quiet, que oculta el progreso.
    '--progress',
    '--no-warnings',
    '-P',
    `home:${o.destDir}`,
    '-P',
    `temp:${o.tempDir}`,
    '-o',
    outputTemplate(o.position, o.numberWidth),
    '--progress-template',
    PROGRESS_TEMPLATE,
    '--print',
    FILE_TEMPLATE,
    '--',
    o.videoUrl,
  ];
}
