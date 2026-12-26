import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, readdir, rename, rm } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import type { UpdatePhase, UpdateStatus } from '@dsmn/shared';
import {
  CHECKSUMS_ASSET,
  RELEASES_URL,
  UpdateError,
  compareVersions,
  downloadFile,
  fetchLatestRelease,
  fetchText,
  parseChecksums,
  type Release,
} from './github.ts';

/** Carpeta de trabajo dentro de la del programa: así los rename no cruzan de disco. */
export const WORK_DIR = '_actualizacion';
/** Nombre del ejecutable dentro del .zip publicado (scripts/package.mjs). */
const EXE_IN_ZIP = 'DontStopMeNow.exe';
const CHECK_EVERY_MS = 6 * 60 * 60 * 1000;
const FIRST_CHECK_MS = 10_000;
const CLEANUP_ATTEMPTS = 10;

export interface UpdaterDeps {
  current: string;
  /** Solo el ejecutable de Windows se reemplaza solo. */
  supported: boolean;
  /** Dentro de la app de escritorio: la actualiza ella misma, acá solo se informa. */
  desktopApp?: boolean;
  /** Carpeta del ejecutable en uso. */
  installDir: string;
  /** Nombre del ejecutable en uso (por si alguien lo renombró). */
  exeName: string;
  /** El .zip de la Release que corresponde a esta compu, por ejemplo DontStopMeNow-windows-x64.zip. */
  assetName: string;
  api: string;
  userAgent: string;
  fetchFn?: typeof fetch;
  extract: (zip: string, dest: string) => Promise<void>;
  /** Cierra el servidor y abre el ejecutable nuevo. */
  restart: () => Promise<void>;
  now?: () => number;
  log?: (err: unknown, msg: string) => void;
  /** Pausa entre intentos de cleanup(); los tests la acortan. */
  cleanupRetryMs?: number;
}

export interface Updater {
  status(): UpdateStatus;
  /** Consulta GitHub; los errores quedan en status().error. */
  check(): Promise<UpdateStatus>;
  /** Empieza a bajar e instalar `version` en segundo plano; falla enseguida si no se puede. */
  apply(version: string): void;
  /** Consulta al rato de arrancar y cada 6 horas. Devuelve cómo frenarlo. */
  startPeriodicCheck(): () => void;
  /** Borra lo que dejó la actualización anterior (los .old y la carpeta de trabajo). */
  cleanup(): Promise<void>;
}

/** Error que la ruta traduce a 409: pedido válido que no se puede hacer ahora. */
export class UpdateConflict extends Error {}

export function createUpdater(deps: UpdaterDeps): Updater {
  const now = deps.now ?? Date.now;
  const log = deps.log ?? (() => {});
  let release: Release | null = null;
  let checkedAt: number | null = null;
  let phase: UpdatePhase = 'idle';
  let progress: number | null = null;
  let error: string | null = null;

  const available = () => release !== null && compareVersions(release.version, deps.current) > 0;

  function status(): UpdateStatus {
    return {
      supported: deps.supported,
      desktopApp: deps.desktopApp ?? false,
      current: deps.current,
      latest: release
        ? {
            version: release.version,
            notes: release.notes,
            url: release.url,
            publishedAt: release.publishedAt,
          }
        : null,
      available: available(),
      checkedAt,
      phase,
      progress,
      error,
      releasesUrl: RELEASES_URL,
    };
  }

  async function check(): Promise<UpdateStatus> {
    if (phase !== 'idle') return status();
    phase = 'checking';
    try {
      release = await fetchLatestRelease({ api: deps.api, userAgent: deps.userAgent, fetchFn: deps.fetchFn });
      checkedAt = now();
      error = null;
    } catch (err) {
      error = err instanceof UpdateError ? err.message : 'No se pudo buscar actualizaciones';
      if (!(err instanceof UpdateError)) log(err, 'Falló la búsqueda de actualizaciones');
    } finally {
      phase = 'idle';
    }
    return status();
  }

  async function install(target: Release): Promise<void> {
    const zipAsset = target.assets.find((a) => a.name === deps.assetName);
    const sumsAsset = target.assets.find((a) => a.name === CHECKSUMS_ASSET);
    if (!zipAsset) throw new UpdateError(`La versión ${target.version} no trae ${deps.assetName}`);
    if (!sumsAsset) {
      throw new UpdateError(
        `La versión ${target.version} no trae ${CHECKSUMS_ASSET}: bajala a mano desde GitHub`,
      );
    }

    const work = path.join(deps.installDir, WORK_DIR);
    await rm(work, { recursive: true, force: true });
    try {
      await mkdir(work, { recursive: true });
    } catch {
      throw new UpdateError(
        `No hay permiso para escribir en ${deps.installDir}: bajá la versión nueva a mano desde GitHub`,
      );
    }

    const sums = parseChecksums(await fetchText(sumsAsset.url, deps.userAgent, deps.fetchFn));
    const expected = sums.get(deps.assetName);
    if (!expected) throw new UpdateError(`${CHECKSUMS_ASSET} no tiene la suma de ${deps.assetName}`);

    const zip = path.join(work, deps.assetName);
    const actual = await downloadFile({
      url: zipAsset.url,
      dest: zip,
      userAgent: deps.userAgent,
      fetchFn: deps.fetchFn,
      onProgress: (p) => (progress = p),
    });
    if (actual !== expected) {
      throw new UpdateError('Lo bajado no coincide con la suma publicada: no se instaló nada');
    }

    phase = 'installing';
    progress = null;
    const extracted = path.join(work, 'extraido');
    await mkdir(extracted, { recursive: true });
    try {
      await deps.extract(zip, extracted);
    } catch (err) {
      log(err, 'No se pudo descomprimir la actualización');
      throw new UpdateError('No se pudo descomprimir la actualización');
    }
    await replaceFiles(findNewDir(extracted, deps.assetName), deps.installDir, deps.exeName);
  }

  function apply(version: string): void {
    if (!deps.supported) throw new UpdateConflict('Solo el programa de Windows se actualiza solo');
    if (phase !== 'idle') throw new UpdateConflict('Ya se está buscando o instalando una actualización');
    const target = release;
    if (!target || !available() || target.version !== version) {
      throw new UpdateConflict(
        'Esa versión ya no es la que hay para instalar: buscá actualizaciones de nuevo',
      );
    }
    phase = 'downloading';
    progress = null;
    error = null;
    void (async () => {
      try {
        await install(target);
      } catch (err) {
        error = err instanceof UpdateError ? err.message : 'No se pudo instalar la actualización';
        if (!(err instanceof UpdateError)) log(err, 'Falló la actualización');
        phase = 'idle';
        progress = null;
        await rm(path.join(deps.installDir, WORK_DIR), { recursive: true, force: true }).catch(() => {});
        return;
      }
      phase = 'restarting';
      try {
        await deps.restart();
      } catch (err) {
        log(err, 'No se pudo reiniciar después de actualizar');
        error = 'La versión nueva quedó instalada, pero no se pudo reiniciar: cerrá y abrí el programa';
        phase = 'idle';
      }
    })();
  }

  function startPeriodicCheck(): () => void {
    const run = () => void check();
    const first = setTimeout(run, FIRST_CHECK_MS);
    const every = setInterval(run, CHECK_EVERY_MS);
    first.unref();
    every.unref();
    return () => {
      clearTimeout(first);
      clearInterval(every);
    };
  }

  async function cleanup(): Promise<void> {
    // Recién reiniciado, el proceso viejo puede tardar un momento en soltar su ejecutable.
    for (let attempt = 0; attempt < CLEANUP_ATTEMPTS; attempt++) {
      if (await removeLeftovers(deps.installDir)) return;
      await new Promise((r) => setTimeout(r, deps.cleanupRetryMs ?? 1000));
    }
  }

  return { status, check, apply, startPeriodicCheck, cleanup };
}

/** El .zip trae una carpeta DontStopMeNow-windows-x64/ con el ejecutable y la web; se acepta también sin carpeta. */
export function findNewDir(extracted: string, assetName: string): string {
  const candidates = [path.join(extracted, assetName.replace(/\.zip$/i, '')), extracted];
  const dir = candidates.find(
    (d) => existsSync(path.join(d, EXE_IN_ZIP)) && existsSync(path.join(d, 'web', 'index.html')),
  );
  if (!dir) throw new UpdateError('La actualización bajada no tiene el ejecutable o la web');
  return dir;
}

/**
 * Pone los archivos nuevos en lugar de los viejos. Windows no deja borrar un ejecutable en uso pero sí
 * renombrarlo: cada archivo viejo pasa a `<nombre>.old` y se borra en el próximo arranque. Si algo falla
 * a mitad de camino, se deshace lo hecho y queda la versión anterior.
 */
export async function replaceFiles(newDir: string, installDir: string, exeName: string): Promise<void> {
  const done: { to: string; backup: string | null; moved: boolean }[] = [];
  try {
    for (const name of await readdir(newDir)) {
      const from = path.join(newDir, name);
      const to = path.join(installDir, name === EXE_IN_ZIP ? exeName : name);
      const step = { to, backup: null as string | null, moved: false };
      if (existsSync(to)) {
        step.backup = `${to}.old`;
        await rm(step.backup, { recursive: true, force: true });
        await rename(to, step.backup);
      }
      done.push(step);
      await rename(from, to);
      step.moved = true;
    }
  } catch (err) {
    for (const step of done.reverse()) {
      try {
        if (step.moved) await rm(step.to, { recursive: true, force: true });
        if (step.backup) await rename(step.backup, step.to);
      } catch {
        // Se sigue con el resto: lo que no se pueda volver atrás queda como .old al lado.
      }
    }
    const detail = (err as NodeJS.ErrnoException).code === 'EBUSY' ? ' (hay un archivo en uso)' : '';
    throw new UpdateError(`No se pudieron reemplazar los archivos del programa${detail}`);
  }
}

/**
 * Borra la carpeta de trabajo y cada `<nombre>.old` que tenga al lado su `<nombre>` (los que dejó replaceFiles).
 * Devuelve false si algo no se pudo borrar (por ejemplo, el ejecutable viejo que todavía se está cerrando).
 */
export async function removeLeftovers(installDir: string): Promise<boolean> {
  const targets = [WORK_DIR];
  const names = new Set(await readdir(installDir).catch(() => [] as string[]));
  for (const name of names) {
    if (name.endsWith('.old') && names.has(name.slice(0, -4))) targets.push(name);
  }
  let ok = true;
  for (const name of targets) {
    try {
      await rm(path.join(installDir, name), { recursive: true, force: true });
    } catch {
      ok = false;
    }
  }
  return ok;
}

const run = promisify(execFile);

/**
 * Descomprime con el tar de Windows (viene desde Windows 10 1803). Se usa la ruta completa porque el tar de
 * Git, si está primero en el PATH, no entiende .zip. Si no está, PowerShell.
 */
export async function extractZipWindows(zip: string, dest: string): Promise<void> {
  const system = process.env.SystemRoot ?? 'C:\\Windows';
  const tar = path.join(system, 'System32', 'tar.exe');
  if (existsSync(tar)) {
    await run(tar, ['-xf', zip, '-C', dest], { windowsHide: true });
    return;
  }
  const quote = (s: string) => `'${s.replace(/'/g, "''")}'`;
  await run(
    'powershell.exe',
    [
      '-NoProfile',
      '-NonInteractive',
      '-Command',
      `Expand-Archive -LiteralPath ${quote(zip)} -DestinationPath ${quote(dest)} -Force`,
    ],
    { windowsHide: true },
  );
}
