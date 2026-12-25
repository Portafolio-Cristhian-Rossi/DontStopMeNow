import { useQuery } from '@tanstack/react-query';
import { api } from './client.ts';

export const queryKeys = {
  catalog: ['catalog'],
  roots: ['roots'],
  issues: ['issues'],
  devices: ['devices'],
  ytdlp: ['ytdlp'],
  downloadJobs: ['download-jobs'],
  ytSources: ['yt-sources'],
  pairingCode: ['pairing-code'],
  update: ['update'],
  libraryEdits: ['library-edits'],
} as const;

const UPDATE_REFRESH_MS = 30 * 60 * 1000;

export const useCatalog = () => useQuery({ queryKey: queryKeys.catalog, queryFn: api.catalog });
export const useRoots = () => useQuery({ queryKey: queryKeys.roots, queryFn: api.roots });
export const useIssues = () => useQuery({ queryKey: queryKeys.issues, queryFn: api.issues });
export const useDevices = (opts: { refetchInterval?: number } = {}) =>
  useQuery({ queryKey: queryKeys.devices, queryFn: api.devices, ...opts });
export const useYtDlp = () => useQuery({ queryKey: queryKeys.ytdlp, queryFn: api.ytdlpStatus });
export const useDownloadJobs = () =>
  useQuery({ queryKey: queryKeys.downloadJobs, queryFn: api.downloadJobs });
/** Estado de la actualización del programa; el servidor consulta GitHub solo, acá se relee cada media hora. */
export const useUpdate = () =>
  useQuery({ queryKey: queryKeys.update, queryFn: api.updateStatus, refetchInterval: UPDATE_REFRESH_MS });
export const useYtSources = () => useQuery({ queryKey: queryKeys.ytSources, queryFn: api.ytSources });
/** Arreglos de la biblioteca (alias de artistas, ediciones): para "Incluye" y "Separar". */
export const useLibraryEdits = () => useQuery({ queryKey: queryKeys.libraryEdits, queryFn: api.exportEdits });
