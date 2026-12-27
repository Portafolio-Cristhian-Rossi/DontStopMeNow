import { compareVersions, parseVersion } from '@dsmn/shared';
import type { FetchLike } from './types.ts';

/** De dónde salen las versiones de la app (el mismo repo que publica la de la compu). */
const REPO = 'Portafolio-Cristhian-Rossi/DontStopMeNow';
export const LATEST_RELEASE_API = `https://api.github.com/repos/${REPO}/releases/latest`;
export const RELEASES_PAGE = `https://github.com/${REPO}/releases`;
/** Nombre del APK que sube cada versión (ver .github/workflows/release.yml). */
export const APK_ASSET = 'DontStopMeNow-android.apk';

export interface AppUpdate {
  /** Última versión publicada. */
  latest: string;
  /** Es más nueva que la instalada y trae APK. */
  newer: boolean;
  /** Dónde se baja: el APK directo o, si esa versión no lo trae, la página de versiones. */
  downloadUrl: string;
}

/**
 * Consulta en GitHub la última versión publicada y la compara con la instalada. null si no se pudo saber (sin
 * internet, GitHub limitó las consultas, respuesta rara): no es un error para la persona.
 */
export async function checkAppUpdate(opts: {
  fetch: FetchLike;
  installed: string;
  timeoutMs?: number;
}): Promise<AppUpdate | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), opts.timeoutMs ?? 10_000);
  try {
    const res = await opts.fetch(LATEST_RELEASE_API, {
      headers: { Accept: 'application/vnd.github+json' },
      signal: controller.signal,
    });
    if (res.status !== 200) return null;
    const body = (await res.json()) as {
      tag_name?: unknown;
      assets?: { name?: unknown; browser_download_url?: unknown }[];
    };
    const latest = typeof body.tag_name === 'string' ? body.tag_name.replace(/^v/, '') : '';
    if (!parseVersion(latest)) return null;
    const apk = (body.assets ?? []).find((a) => a.name === APK_ASSET);
    const apkUrl = typeof apk?.browser_download_url === 'string' ? apk.browser_download_url : null;
    return {
      latest,
      newer: apkUrl !== null && compareVersions(latest, opts.installed) > 0,
      downloadUrl: apkUrl ?? RELEASES_PAGE,
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}
