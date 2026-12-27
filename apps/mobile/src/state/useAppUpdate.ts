import Constants from 'expo-constants';
import { useEffect, useState } from 'react';
import { APK_ASSET, RELEASES_PAGE, checkAppUpdate, type AppUpdate } from '../core/appUpdate.ts';
import type { FetchLike } from '../core/types.ts';

/** Versión instalada (la de app.json al compilar). */
export const INSTALLED_VERSION = Constants.expoConfig?.version ?? '0.0.0';
/** Enlace que siempre baja el APK de la última versión, por si no se pudo consultar GitHub. */
export const LATEST_APK_URL = `${RELEASES_PAGE}/latest/download/${APK_ASSET}`;

export type AppUpdateState =
  { status: 'checking' } | { status: 'unknown' } | { status: 'done'; update: AppUpdate };

/** Se consulta una vez por sesión y la comparten Ajustes y Descargas; si falló, se reintenta al volver a pedirla. */
let check: Promise<AppUpdate | null> | null = null;

export function useAppUpdate(): AppUpdateState {
  const [state, setState] = useState<AppUpdateState>({ status: 'checking' });
  useEffect(() => {
    let alive = true;
    const job = (check ??= checkAppUpdate({
      fetch: fetch as unknown as FetchLike,
      installed: INSTALLED_VERSION,
    }));
    void job.then((update) => {
      if (!update && check === job) check = null;
      if (alive) setState(update ? { status: 'done', update } : { status: 'unknown' });
    });
    return () => {
      alive = false;
    };
  }, []);
  return state;
}
