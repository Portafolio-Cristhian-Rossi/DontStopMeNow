import { spawn } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { isSea } from 'node:sea';
import { pathToFileURL } from 'node:url';
import { Bonjour } from 'bonjour-service';
import { loadConfig } from './config.ts';
import { openDatabase } from './db/database.ts';
import { ensureServerId } from './db/meta.ts';
import { createDownloadQueue } from './downloads/queue.ts';
import { createYtDlpSettings, findOnPath } from './downloads/settings.ts';
import { createYtDlp, jsRuntimeFor } from './downloads/ytdlp.ts';
import { EventBus } from './events.ts';
import { buildApp } from './http/app.ts';
import { listRoots } from './library/roots.ts';
import { announceService } from './net/discovery.ts';
import { getLanUrls, startupMessage } from './net/lanUrls.ts';
import { createPairing } from './pairing/pairing.ts';
import {
  BUNDLED,
  browserCommand,
  exitWithError,
  isRunningServer,
  startupErrorMessage,
  VERSION,
  wantsBrowser,
} from './runtime.ts';
import { createScanner } from './scan/scanner.ts';
import { createWatcher } from './scan/watcher.ts';
import { DEFAULT_API } from './update/github.ts';
import { createUpdater, extractZipWindows } from './update/updater.ts';

export interface RunningServer {
  port: number;
  dataDir: string;
  /** Cierra todo lo abierto (base, vigilancia de carpetas, servidor). */
  close(): Promise<void>;
}

/** Arranque normal: el ejecutable de consola, Docker y el desarrollo. */
export async function main(): Promise<void> {
  await startServer();
}

/**
 * Arranca el servidor. Con `desktopApp` corre dentro de la app de escritorio (Electron): no abre el navegador,
 * anota los problemas en registro.log y, si no puede arrancar, lanza el error para que la app lo muestre.
 */
export async function startServer(opts: { desktopApp?: boolean } = {}): Promise<RunningServer> {
  const desktopApp = opts.desktopApp ?? false;
  const config = loadConfig(process.env, process.platform, os.homedir());
  mkdirSync(config.coversDir, { recursive: true });

  const db = openDatabase(config.dbPath);
  const bus = new EventBus();
  const serverId = ensureServerId(db);
  const serverName = os.hostname();
  const scanner = createScanner({ db, bus, coversDir: config.coversDir });
  const watcher = createWatcher({ db, scanner });

  const jsRuntime = jsRuntimeFor({ bundled: BUNDLED, execPath: process.execPath, findOnPath });
  const ytdlpSettings = createYtDlpSettings({
    db,
    roots: () => listRoots(db),
    findOnPath: (name) => findOnPath(name),
    exists: existsSync,
    makeYtDlp: (command) => createYtDlp({ command, jsRuntime }),
  });
  const downloadQueue = createDownloadQueue({
    db,
    bus,
    scanner,
    ytdlp: () => ytdlpSettings.current(),
    ffmpeg: () => findOnPath('ffmpeg') !== null,
    tempRoot: path.join(config.dataDir, 'yt-tmp'),
    log: (err, msg) => app.log.error(err, msg),
  });

  // Solo el ejecutable de Windows se reemplaza solo; en desarrollo y en Docker se ve la versión y nada más.
  const updateSupported = BUNDLED && isSea() && process.platform === 'win32';
  const installDir = path.dirname(process.execPath);
  const exeName = path.basename(process.execPath);
  const updater = createUpdater({
    current: VERSION,
    supported: updateSupported,
    desktopApp,
    installDir,
    exeName,
    assetName: `DontStopMeNow-windows-${process.arch}.zip`,
    api: process.env.DSMN_UPDATE_API ?? DEFAULT_API,
    userAgent: `DontStopMeNow/${VERSION}`,
    extract: extractZipWindows,
    restart: async () => {
      await closeAll();
      relaunch(path.join(installDir, exeName));
      process.exit(0);
    },
    log: (err, msg) => app.log.error(err, msg),
  });

  const app = buildApp(
    {
      db,
      bus,
      scanner,
      pairing: createPairing(db),
      config,
      serverId,
      serverName,
      lanUrls: () => getLanUrls(config.port),
      onRootsChanged: () =>
        void watcher.sync().catch((err) => app.log.error(err, 'No se pudo vigilar las carpetas')),
      downloads: { settings: ytdlpSettings, queue: downloadQueue },
      update: updater,
    },
    // Empaquetado, solo se anotan problemas: el registro de cada pedido no le sirve a quien usa el programa.
    // La app de escritorio no tiene consola: van a registro.log.
    {
      logger: desktopApp
        ? { level: 'warn', file: path.join(config.dataDir, 'registro.log') }
        : BUNDLED
          ? { level: 'warn' }
          : true,
    },
  );

  try {
    await app.listen({ host: '0.0.0.0', port: config.port });
  } catch (err) {
    await watcher.close();
    db.close();
    if (desktopApp) throw new Error(startupErrorMessage(err, config.port, true), { cause: err });
    // Doble clic con el programa ya abierto: se abre la web del que ya está andando.
    if ((err as NodeJS.ErrnoException).code === 'EADDRINUSE' && (await isRunningServer(config.port))) {
      console.log(`DontStopMeNow ya está abierto en http://localhost:${config.port}`);
      openBrowser(config.port);
      process.exit(0);
    }
    return exitWithError(startupErrorMessage(err, config.port));
  }
  console.log(startupMessage(config.port, getLanUrls(config.port)));
  console.log(`Versión ${VERSION} · datos en ${config.dataDir}`);
  // Retoma las descargas que quedaron a medias; app.close() la detiene (hook onClose de las rutas de descargas).
  downloadQueue.start();

  if (!desktopApp) openBrowser(config.port);

  scanner
    .scanAll()
    .then(() => watcher.sync())
    .catch((err) => app.log.error(err, 'Falló el escaneo inicial'));

  // Sin el callback de error, una respuesta mDNS que no se puede mandar (al volver de suspender, al cambiar de WiFi)
  // lanza y tumba el programa. Si cambia la IP, se vuelve a anunciar para que el celular la encuentre.
  const mdns = announceService({
    createBonjour: () => new Bonjour({}, (err: Error) => app.log.warn(err, 'Falló una respuesta mDNS')),
    serverId,
    serverName,
    port: config.port,
    addresses: () => getLanUrls(config.port),
    // El celular igual puede vincularse con la dirección o el QR.
    onError: (err) => app.log.warn(err, 'No se pudo anunciar el servidor en la red'),
    onRepublish: (urls) => app.log.info({ urls }, 'Cambió la red: se vuelve a anunciar el servidor'),
  });

  // Ya escuchando, la versión nueva anduvo: se borra lo que dejó la anterior y se busca la próxima.
  let stopUpdateChecks = () => {};
  if (updateSupported) {
    void updater.cleanup().catch((err) => app.log.error(err, 'No se pudo limpiar la actualización anterior'));
    stopUpdateChecks = updater.startPeriodicCheck();
  }

  let stopping = false;
  /** Cierra todo lo abierto; false si ya se estaba cerrando. */
  async function closeAll(): Promise<boolean> {
    if (stopping) return false;
    stopping = true;
    stopUpdateChecks();
    await watcher.close();
    mdns.stop();
    await app.close();
    db.close();
    return true;
  }
  async function shutdown() {
    if (await closeAll()) process.exit(0);
  }
  // La app de escritorio maneja su propio cierre.
  if (!desktopApp) {
    process.on('SIGINT', shutdown);
    process.on('SIGTERM', shutdown);
  }
  return {
    port: config.port,
    dataDir: config.dataDir,
    close: async () => {
      await closeAll();
    },
  };
}

/** En el ejecutable de Windows se abre la web solo, salvo con --sin-navegador o DSMN_NO_BROWSER=1. */
function openBrowser(port: number): void {
  if (!BUNDLED || process.platform !== 'win32' || !wantsBrowser(process.argv, process.env)) return;
  const open = browserCommand(process.platform, `http://localhost:${port}`);
  if (open) spawn(open.cmd, open.args, { detached: true, stdio: 'ignore', windowsHide: true }).unref();
}

/**
 * Abre el ejecutable nuevo después de actualizar. Con `start` tiene su propia ventana, como con doble clic
 * (un proceso hijo separado de esta consola quedaría sin ventana). No abre otra vez el navegador: la pestaña
 * que ya estaba se recarga sola cuando el servidor vuelve.
 */
function relaunch(exe: string): void {
  // En un ejecutable SEA, argv[0] y argv[1] son los dos el ejecutable.
  const args = process.argv.slice(2).filter((a) => a !== '--sin-navegador');
  spawn('cmd', ['/c', 'start', '', exe, ...args, '--sin-navegador'], {
    cwd: path.dirname(exe),
    detached: true,
    stdio: 'ignore',
    windowsHide: true,
  }).unref();
}

// Con `tsx src/main.ts` arranca acá; en el build empaquetado lo arranca entry.ts.
if (!BUNDLED && process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) void main();
