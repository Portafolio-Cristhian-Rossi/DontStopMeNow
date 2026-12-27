import { formatBytes, type Catalog, type Selection } from '@dsmn/shared';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { AppState } from 'react-native';
import { checkServerAt, resolveServerUrl, type ServerCheck } from '../core/discovery.ts';
import { ServerUnreachableError, UnauthorizedError, createServerClient } from '../core/http.ts';
import { applyPending, flushPending, newPlaylistId, type PendingChange } from '../core/pending.ts';
import { relocateDownloads, type RelocateReport } from '../core/relocate.ts';
import type { CleanupEntry, CleanupSettings } from '../core/cleanup.ts';
import { LocalStore, type StoredDownload } from '../core/store.ts';
import {
  InsufficientSpaceError,
  TargetWriteError,
  coverPath,
  runSync,
  type SyncProgress,
  type SyncReport,
} from '../core/syncEngine.ts';
import type { Discovery, FetchLike, FileStore, PairedServer } from '../core/types.ts';
import {
  createDiscovery,
  createDownloader,
  createFileStore,
  openSqlDb,
  pickFolder,
} from '../native/index.ts';

const appFetch = fetch as unknown as FetchLike;
/** El progreso se publica como mucho cada 250 ms para no re-renderizar de más. */
const PROGRESS_THROTTLE_MS = 250;
const KEEP_AWAKE_TAG = 'dsmn-sync';
/** Ajuste guardado: dirección de la carpeta elegida para la música; sin él, la memoria del celular. */
const MUSIC_FOLDER = 'musicFolder';
/** Servidor al que pertenecen los cambios pendientes: si se vincula otro, se descartan. */
const PENDING_SERVER = 'pendingServerId';
/** Para mandar un cambio enseguida no se espera mucho: si no responde, va en la próxima sincronización. */
const QUICK_TIMEOUT_MS = 5000;
/** Al volver a la app sin conexión, se busca la compu de nuevo, pero no más seguido que esto. */
const FOREGROUND_RETRY_MS = 30_000;

export interface SyncState {
  running: boolean;
  report: SyncReport | null;
  error: string | null;
  /** El servidor rechazó el token: hay que volver a vincular. */
  revoked?: boolean;
}

export interface RelocateState {
  running: boolean;
  done: number;
  total: number;
  report: RelocateReport | null;
}

/** Algo que se pide a la compu con el token del celular. */
export interface RemoteSource {
  uri: string;
  headers: Record<string, string>;
}

export interface AppValue {
  server: PairedServer | null;
  /** Carpeta elegida donde se guarda la música nueva (por ejemplo en la SD); null = memoria del celular. */
  musicFolder: string | null;
  relocation: RelocateState;
  catalog: Catalog | null;
  downloads: StoredDownload[];
  downloadedIds: Set<string>;
  selection: Selection[];
  sync: SyncState;
  /** null mientras no se sabe; false si la última vez no se encontró el servidor. */
  online: boolean | null;
  discovery: Discovery;
  store: LocalStore;
  files: FileStore;
  /** El reproductor registra acá cómo saber qué canción suena (no se borra al sincronizar). */
  setPlayingTrackProvider(fn: () => string | null): void;
  /** Espacio libre del destino; null si es una carpeta elegida (Android no lo informa). */
  freeBytes(): number | null;
  /** URI local de una portada, o null si no está en el celular. */
  coverUri(coverId: string | null): string | null;
  /**
   * La portada pedida a la compu (con el token), solo si está conectada; sirve para ver lo que todavía no se
   * bajó. Queda en la caché de imágenes, no entre lo descargado.
   */
  remoteCover(coverId: string | null): RemoteSource | null;
  /** URL de una canción en la compu para escucharla sin bajarla (vista previa); null sin conexión. */
  remoteTrack(trackId: string): RemoteSource | null;
  pair(server: PairedServer): Promise<void>;
  /**
   * La compu cambió de dirección y no se encontró sola: comprueba que en `address` esté la misma compu y, si está,
   * sigue con el mismo vínculo (sin volver a escanear el QR) y sincroniza.
   */
  relink(address: string): Promise<ServerCheck>;
  unpair(): Promise<void>;
  toggle(sel: Selection): void;
  startSync(): Promise<void>;
  stopSync(): void;
  deleteAllDownloads(): Promise<void>;
  /** Abre el selector de carpetas; devuelve false si se canceló. */
  pickMusicFolder(): Promise<boolean>;
  storeInternally(): void;
  /** Lleva lo ya descargado al destino actual. */
  relocate(): Promise<void>;
  /** Cuántas canciones bajadas no están en el destino actual (se pueden mover). */
  outsideTarget(): number;
  /** Cambios de favoritas y listas que todavía no llegaron a la compu (las escuchas no cuentan). */
  pendingCount: number;
  /** Manda pronto los cambios pendientes (por ejemplo, una escucha recién encolada por el reproductor). */
  sendPending(): void;
  setFavorite(trackId: string, on: boolean): void;
  /** Crea una lista (queda marcada para bajar) y devuelve su id. */
  createPlaylist(name: string, trackIds?: string[]): string;
  renamePlaylist(id: string, name: string): void;
  deletePlaylist(id: string): void;
  addToPlaylist(id: string, trackIds: string[]): void;
  removeFromPlaylist(id: string, trackId: string): void;
  /** Limpieza automática: plazo y si incluye listas. */
  cleanup: CleanupSettings;
  setCleanup(settings: CleanupSettings): void;
  /** Lo que la limpieza quitó últimamente, lo más reciente primero. */
  cleanupHistory: CleanupEntry[];
  /** Lo que quitó la última limpieza, para el aviso (un objeto nuevo cada vez); null si todavía nada. */
  lastCleaned: { entries: CleanupEntry[] } | null;
  /** Vuelve a marcar lo quitado (cuenta como recién marcado) y lo saca del historial. */
  remark(entries: CleanupEntry[]): void;
}

const AppContext = createContext<AppValue | null>(null);
const ProgressContext = createContext<SyncProgress | null>(null);

export function useApp(): AppValue {
  const value = useContext(AppContext);
  if (!value) throw new Error('useApp fuera de AppProvider');
  return value;
}

/** Progreso de la sincronización en curso (contexto aparte: cambia seguido). */
export const useSyncProgress = () => useContext(ProgressContext);

function syncErrorMessage(err: unknown): string {
  if (err instanceof UnauthorizedError) return 'El servidor revocó este celular. Volvé a vincularlo.';
  if (err instanceof ServerUnreachableError) return new ServerUnreachableError().message;
  if (err instanceof TargetWriteError)
    return 'No se pudo guardar en la carpeta elegida (¿se llenó o se sacó la tarjeta?). Elegila de nuevo o volvé a la memoria del celular.';
  if (err instanceof InsufficientSpaceError)
    return `Faltan ${formatBytes(err.missingBytes)} de espacio libre.`;
  return err instanceof Error ? err.message : String(err);
}

export function AppProvider({ children }: { children: ReactNode }) {
  const deps = useMemo(() => {
    const store = new LocalStore(openSqlDb());
    return {
      store,
      files: createFileStore(() => store.getSetting(MUSIC_FOLDER)),
      downloader: createDownloader(),
      discovery: createDiscovery(),
    };
  }, []);
  const { store, files } = deps;

  const read = useCallback(
    () => ({
      server: store.getServer(),
      catalog: store.getCatalog()?.catalog ?? null,
      downloads: store.getDownloads(),
      selection: store.getSelection(),
      musicFolder: store.getSetting(MUSIC_FOLDER),
      pending: store.getPending().map((p) => p.change),
      cleanup: store.getCleanupSettings(),
      cleanupHistory: store.cleanupHistory(),
    }),
    [store],
  );
  const [local, setLocal] = useState(read);
  const reload = useCallback(() => setLocal(read()), [read]);
  const downloadedIds = useMemo(() => new Set(local.downloads.map((d) => d.trackId)), [local.downloads]);
  // Lo que ve la app: el catálogo guardado con los cambios hechos en el celular aplicados encima.
  const catalog = useMemo(
    () => (local.catalog ? applyPending(local.catalog, local.pending) : null),
    [local.catalog, local.pending],
  );

  const [sync, setSync] = useState<SyncState>({ running: false, report: null, error: null });
  const [progress, setProgress] = useState<SyncProgress | null>(null);
  const [online, setOnline] = useState<boolean | null>(null);
  const [lastCleaned, setLastCleaned] = useState<{ entries: CleanupEntry[] } | null>(null);
  const controller = useRef<AbortController | null>(null);
  const playingTrack = useRef<() => string | null>(() => null);
  const running = useRef<Promise<void> | null>(null);
  const [relocation, setRelocation] = useState<RelocateState>({
    running: false,
    done: 0,
    total: 0,
    report: null,
  });
  const relocating = useRef(false);
  const flushing = useRef<Promise<void> | null>(null);

  const startSync = useCallback((): Promise<void> => {
    const server = store.getServer();
    if (!server || relocating.current) return Promise.resolve();
    if (running.current) return running.current;
    const abort = new AbortController();
    controller.current = abort;
    setSync({ running: true, report: null, error: null });
    setProgress(null);
    let lastEmit = 0;

    const job = (async () => {
      try {
        await flushing.current;
        const url = await resolveServerUrl(server, { fetch: appFetch, discovery: deps.discovery });
        if (!url) throw new ServerUnreachableError();
        if (url !== server.url) store.updateServerUrl(url);
        setOnline(true);
        const client = createServerClient({ baseUrl: url, token: server.token, fetch: appFetch });
        const report = await runSync({
          client,
          store,
          files,
          downloader: deps.downloader,
          signal: abort.signal,
          protectedTrackIds: new Set([playingTrack.current()].filter((id): id is string => id !== null)),
          onCleaned: (entries) => setLastCleaned({ entries }),
          onProgress: (p) => {
            const now = Date.now();
            if (p.phase === 'downloading' && now - lastEmit < PROGRESS_THROTTLE_MS) return;
            lastEmit = now;
            setProgress(p);
          },
        });
        setSync({ running: false, report, error: null });
      } catch (err) {
        if (err instanceof ServerUnreachableError) setOnline(false);
        setSync({
          running: false,
          report: null,
          error: syncErrorMessage(err),
          revoked: err instanceof UnauthorizedError,
        });
      } finally {
        controller.current = null;
        running.current = null;
        setProgress(null);
        reload();
      }
    })();
    running.current = job;
    return job;
  }, [deps, store, files, reload]);

  const stopSync = useCallback(() => controller.current?.abort(), []);

  /**
   * Manda enseguida los cambios pendientes si la compu estaba a mano, y trae el catálogo actualizado (sin él, el
   * cambio "desaparecería" al salir de la cola). Si falla no pasa nada: van en la próxima sincronización.
   */
  const flushSoon = useCallback(() => {
    const server = store.getServer();
    if (!server || online !== true || flushing.current) return;
    const job = (async () => {
      try {
        // Si está sincronizando, se espera: lo que mande esa sincronización ya no estará en la cola.
        await running.current;
        const client = createServerClient({
          baseUrl: server.url,
          token: server.token,
          fetch: appFetch,
          timeoutMs: QUICK_TIMEOUT_MS,
        });
        if ((await flushPending({ store, client })) === 0) return;
        const fetched = await client.catalog(store.getCatalog()?.etag);
        if (!fetched.notModified) store.setCatalog(fetched.catalog, fetched.etag);
      } catch {
        // Queda pendiente.
      } finally {
        flushing.current = null;
        reload();
      }
    })();
    flushing.current = job;
  }, [store, online, reload]);

  const edit = useCallback(
    (change: PendingChange) => {
      store.addPending(change);
      reload();
      flushSoon();
    },
    [store, reload, flushSoon],
  );

  /** Detiene la sincronización en curso y espera a que termine (para no pisarse con otra acción). */
  const stopAndWait = useCallback(async () => {
    controller.current?.abort();
    await running.current;
  }, []);

  // Si la app pasa a segundo plano, las descargas se pausan (y se retoman la próxima vez). Si vuelve sin haber
  // encontrado la compu (por ejemplo, cambió de IP o de WiFi mientras tanto), la busca de nuevo sola.
  const onlineRef = useRef(online);
  const lastRetry = useRef(0);
  useEffect(() => {
    onlineRef.current = online;
  }, [online]);
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'background') controller.current?.abort();
      // Como mucho cada 30 s: cambiar de app varias veces lejos de casa no tiene que barrer la red cada vez.
      if (state !== 'active' || onlineRef.current !== false || !store.getServer()) return;
      if (Date.now() - lastRetry.current < FOREGROUND_RETRY_MS) return;
      lastRetry.current = Date.now();
      void startSync();
    });
    return () => sub.remove();
  }, [store, startSync]);

  // Mientras sincroniza o mueve la música, la pantalla no se apaga (apagarla manda la app a segundo plano).
  const busy = sync.running || relocation.running;
  useEffect(() => {
    if (!busy) return;
    void activateKeepAwakeAsync(KEEP_AWAKE_TAG);
    return () => void deactivateKeepAwake(KEEP_AWAKE_TAG);
  }, [busy]);

  // Al abrir la app con un servidor vinculado, se sincroniza una vez.
  const started = useRef(false);
  useEffect(() => {
    if (started.current || !store.getServer()) return;
    started.current = true;
    void startSync();
  }, [store, startSync]);

  const value = useMemo<AppValue>(
    () => ({
      ...local,
      catalog,
      pendingCount: local.pending.filter((c) => c.kind !== 'play').length,
      sendPending: flushSoon,
      downloadedIds,
      sync,
      online,
      lastCleaned,
      relocation,
      discovery: deps.discovery,
      store,
      files,
      setPlayingTrackProvider: (fn) => {
        playingTrack.current = fn;
      },
      freeBytes: () => files.freeBytes(),
      coverUri: (coverId) => {
        if (!coverId) return null;
        const path = coverPath(files, coverId);
        return files.exists(path) ? path : null;
      },
      remoteCover: (coverId) => {
        const server = local.server;
        if (!coverId || !server || online !== true) return null;
        return {
          uri: `${server.url}/api/covers/${encodeURIComponent(coverId)}`,
          headers: { Authorization: `Bearer ${server.token}` },
        };
      },
      remoteTrack: (trackId) => {
        const server = local.server;
        if (!server || online !== true) return null;
        return {
          uri: `${server.url}/api/tracks/${encodeURIComponent(trackId)}/file`,
          headers: { Authorization: `Bearer ${server.token}` },
        };
      },
      async pair(server) {
        await stopAndWait();
        if (store.getSetting(PENDING_SERVER) !== server.serverId) store.clearPending();
        store.setSetting(PENDING_SERVER, server.serverId);
        store.setServer(server);
        reload();
        void startSync();
      },
      async relink(address) {
        const server = store.getServer();
        if (!server) return { kind: 'unreachable' };
        const check = await checkServerAt(address, server, appFetch);
        if (check.kind !== 'ok') return check;
        await stopAndWait();
        store.updateServerUrl(check.url);
        reload();
        void startSync();
        return check;
      },
      async unpair() {
        await stopAndWait();
        store.clearServer();
        setOnline(null);
        setSync({ running: false, report: null, error: null });
        reload();
      },
      setCleanup(settings) {
        store.setCleanupSettings(settings);
        reload();
      },
      remark(entries) {
        for (const e of entries) {
          store.setSelected({ kind: e.kind, id: e.id }, true);
          store.forgetCleanup(e.kind, e.id);
        }
        reload();
      },
      toggle(sel) {
        const on = !local.selection.some((s) => s.kind === sel.kind && s.id === sel.id);
        store.setSelected(sel, on);
        reload();
      },
      startSync,
      stopSync,
      async deleteAllDownloads() {
        await stopAndWait();
        store.replaceSelection([]);
        for (const d of store.getDownloads()) {
          files.remove(d.path);
          store.removeDownload(d.trackId);
        }
        reload();
      },
      async pickMusicFolder() {
        const uri = await pickFolder();
        if (!uri) return false;
        store.setSetting(MUSIC_FOLDER, uri);
        reload();
        return true;
      },
      storeInternally() {
        store.setSetting(MUSIC_FOLDER, null);
        reload();
      },
      setFavorite: (trackId, on) => edit({ kind: 'favorite', trackId, on, at: Date.now() }),
      createPlaylist(name, trackIds = []) {
        const id = newPlaylistId();
        // Marcada para bajar: así sus canciones quedan aunque se desmarque el álbum de donde salieron.
        store.setSelected({ kind: 'playlist', id }, true);
        edit({ kind: 'createPlaylist', id, name: name.trim(), trackIds });
        return id;
      },
      renamePlaylist: (id, name) => edit({ kind: 'renamePlaylist', id, name: name.trim() }),
      deletePlaylist(id) {
        store.setSelected({ kind: 'playlist', id }, false);
        edit({ kind: 'deletePlaylist', id });
      },
      addToPlaylist: (id, trackIds) => {
        // Agregarle canciones a una lista marcada cuenta como usarla: la limpieza vuelve a esperar el plazo.
        if (local.selection.some((s) => s.kind === 'playlist' && s.id === id)) {
          store.setSelected({ kind: 'playlist', id }, true);
        }
        edit({ kind: 'addTracks', id, trackIds });
      },
      removeFromPlaylist: (id, trackId) => edit({ kind: 'removeTrack', id, trackId }),
      outsideTarget: () => local.downloads.filter((d) => !files.isInTarget(d.path)).length,
      async relocate() {
        if (relocating.current) return;
        relocating.current = true;
        try {
          await stopAndWait();
          setRelocation({ running: true, done: 0, total: 0, report: null });
          let lastEmit = 0;
          const report = await relocateDownloads({
            store,
            files,
            catalog: store.getCatalog()?.catalog ?? null,
            protectedTrackIds: new Set([playingTrack.current()].filter((id): id is string => id !== null)),
            onProgress: (done, total) => {
              const now = Date.now();
              if (done < total && now - lastEmit < PROGRESS_THROTTLE_MS) return;
              lastEmit = now;
              setRelocation({ running: true, done, total, report: null });
            },
          });
          setRelocation({ running: false, done: 0, total: 0, report });
        } finally {
          relocating.current = false;
          reload();
        }
      },
    }),
    [
      local,
      catalog,
      edit,
      flushSoon,
      downloadedIds,
      sync,
      online,
      lastCleaned,
      relocation,
      deps.discovery,
      files,
      store,
      reload,
      startSync,
      stopSync,
      stopAndWait,
    ],
  );

  return (
    <AppContext.Provider value={value}>
      <ProgressContext.Provider value={progress}>{children}</ProgressContext.Provider>
    </AppContext.Provider>
  );
}
