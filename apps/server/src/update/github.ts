import { createHash } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

/** Repo del que salen las versiones; DSMN_UPDATE_API lo reemplaza para probar con un servidor falso. */
export const REPO = 'Portafolio-Cristhian-Rossi/DontStopMeNow';
export const DEFAULT_API = `https://api.github.com/repos/${REPO}`;
export const RELEASES_URL = `https://github.com/${REPO}/releases`;
export const CHECKSUMS_ASSET = 'SHA256SUMS.txt';

export class UpdateError extends Error {}

export interface ReleaseAsset {
  name: string;
  url: string;
  size: number;
}

export interface Release {
  version: string;
  notes: string;
  url: string;
  publishedAt: string;
  assets: ReleaseAsset[];
}

interface GithubRelease {
  tag_name?: unknown;
  body?: unknown;
  html_url?: unknown;
  published_at?: unknown;
  assets?: { name?: unknown; browser_download_url?: unknown; size?: unknown }[];
}

const str = (v: unknown): string => (typeof v === 'string' ? v : '');

/** Última versión publicada (GitHub ya excluye borradores y pre-releases de /releases/latest). */
export async function fetchLatestRelease(opts: {
  api: string;
  userAgent: string;
  fetchFn?: typeof fetch;
}): Promise<Release> {
  const fetchFn = opts.fetchFn ?? fetch;
  let res: Response;
  try {
    res = await fetchFn(`${opts.api}/releases/latest`, {
      headers: { accept: 'application/vnd.github+json', 'user-agent': opts.userAgent },
      signal: AbortSignal.timeout(15_000),
    });
  } catch {
    throw new UpdateError('No se pudo consultar GitHub: revisá la conexión a internet');
  }
  if (res.status === 404) throw new UpdateError('Todavía no hay versiones publicadas');
  if (res.status === 403 || res.status === 429) {
    throw new UpdateError('GitHub limitó las consultas por un rato: probá de nuevo más tarde');
  }
  if (!res.ok) throw new UpdateError(`GitHub respondió ${res.status}`);
  const data = (await res.json()) as GithubRelease;
  const version = str(data.tag_name).replace(/^v/, '');
  if (!parseVersion(version)) throw new UpdateError(`Versión publicada inválida: ${str(data.tag_name)}`);
  return {
    version,
    notes: str(data.body),
    url: str(data.html_url) || RELEASES_URL,
    publishedAt: str(data.published_at),
    assets: (data.assets ?? [])
      .map((a) => ({
        name: str(a.name),
        url: str(a.browser_download_url),
        size: typeof a.size === 'number' ? a.size : 0,
      }))
      .filter((a) => a.name && a.url),
  };
}

/** `1.2.3` o `1.2.3-algo`; lo que no tenga esa forma es null. */
export function parseVersion(v: string): { nums: [number, number, number]; pre: string } | null {
  const m = /^(\d+)\.(\d+)\.(\d+)(?:-(.+))?$/.exec(v.replace(/^v/, ''));
  if (!m) return null;
  return { nums: [Number(m[1]), Number(m[2]), Number(m[3])], pre: m[4] ?? '' };
}

/** Negativo si a < b, positivo si a > b. Una pre-versión (`1.0.0-beta`) es menor que la final. */
export function compareVersions(a: string, b: string): number {
  const pa = parseVersion(a);
  const pb = parseVersion(b);
  if (!pa || !pb) return 0;
  for (let i = 0; i < 3; i++) {
    const diff = pa.nums[i]! - pb.nums[i]!;
    if (diff !== 0) return diff;
  }
  if (pa.pre === pb.pre) return 0;
  if (!pa.pre) return 1;
  if (!pb.pre) return -1;
  return pa.pre < pb.pre ? -1 : 1;
}

/** Líneas `hash  nombre` (o `hash *nombre`) de sha256sum. */
export function parseChecksums(text: string): Map<string, string> {
  const sums = new Map<string, string>();
  for (const line of text.split(/\r?\n/)) {
    const m = /^([0-9a-fA-F]{64})\s+\*?(.+?)\s*$/.exec(line);
    if (m) sums.set(m[2]!, m[1]!.toLowerCase());
  }
  return sums;
}

/** Baja un archivo de texto chico (la lista de sumas). */
export async function fetchText(
  url: string,
  userAgent: string,
  fetchFn: typeof fetch = fetch,
): Promise<string> {
  let res: Response;
  try {
    res = await fetchFn(url, { headers: { 'user-agent': userAgent }, signal: AbortSignal.timeout(30_000) });
  } catch {
    throw new UpdateError('No se pudo bajar la actualización: revisá la conexión a internet');
  }
  if (!res.ok) throw new UpdateError(`No se pudo bajar ${url} (${res.status})`);
  return res.text();
}

/** Baja `url` a `dest` informando el avance, y devuelve el SHA-256 de lo bajado. */
export async function downloadFile(opts: {
  url: string;
  dest: string;
  userAgent: string;
  onProgress?: (fraction: number | null) => void;
  fetchFn?: typeof fetch;
}): Promise<string> {
  const fetchFn = opts.fetchFn ?? fetch;
  let res: Response;
  try {
    res = await fetchFn(opts.url, { headers: { 'user-agent': opts.userAgent } });
  } catch {
    throw new UpdateError('No se pudo bajar la actualización: revisá la conexión a internet');
  }
  if (!res.ok || !res.body) throw new UpdateError(`No se pudo bajar la actualización (${res.status})`);
  const total = Number(res.headers.get('content-length')) || 0;
  const hash = createHash('sha256');
  let received = 0;
  opts.onProgress?.(total ? 0 : null);
  const body = Readable.fromWeb(res.body as import('node:stream/web').ReadableStream<Uint8Array>);
  body.on('data', (chunk: Buffer) => {
    hash.update(chunk);
    received += chunk.length;
    if (total) opts.onProgress?.(Math.min(received / total, 1));
  });
  try {
    await pipeline(body, createWriteStream(opts.dest));
  } catch {
    throw new UpdateError('Se cortó la descarga de la actualización');
  }
  return hash.digest('hex');
}
