// App de escritorio de Windows: corre el servidor de música adentro y muestra la web en su propia ventana.
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { app, BrowserWindow, dialog, Menu, screen, shell, Tray } from 'electron';
import { autoUpdater } from 'electron-updater';
import { startServer, type RunningServer } from '../../server/src/main.ts';
import {
  appUrl,
  fitBounds,
  HIDDEN_ARG,
  isAppUrl,
  launchedHidden,
  isSafeExternal,
  readWindowState,
  shortError,
  withTimeout,
  type WindowState,
} from './core.ts';

const APP_ID = 'com.dontstopmenow.app';
const UPDATE_EVERY_MS = 6 * 60 * 60 * 1000;
/** Lo que se espera a que el servidor cierre prolijo antes de salir igual. */
const CLOSE_WAIT_MS = 5000;

// Lo de Electron (caché, ventana) en una subcarpeta de la carpeta de datos del servidor (%APPDATA%\DontStopMeNow,
// o DSMN_DATA_DIR para probar), así no se mezcla con la biblioteca, las listas y los celulares vinculados.
app.setPath(
  'userData',
  path.join(process.env.DSMN_DATA_DIR || path.join(app.getPath('appData'), 'DontStopMeNow'), 'app'),
);
app.setAppUserModelId(APP_ID);

let server: RunningServer | null = null;
let win: BrowserWindow | null = null;
let tray: Tray | null = null;
let updateReady: string | null = null;
let closed = false;

const resources = app.isPackaged ? process.resourcesPath : path.join(__dirname, '..');
const iconPath = path.join(resources, app.isPackaged ? 'icon.ico' : 'build/icon.ico');
const stateFile = () => path.join(app.getPath('userData'), 'ventana.json');

function log(msg: string, err?: unknown): void {
  if (!server) return;
  const detail = err instanceof Error ? (err.stack ?? err.message) : err ? String(err) : '';
  try {
    appendFileSync(
      path.join(server.dataDir, 'registro.log'),
      `${new Date().toISOString()} [app] ${msg} ${detail}\n`,
    );
  } catch {
    // Sin dónde anotar, no hay más que hacer.
  }
}

function loadState(): WindowState {
  try {
    return readWindowState(readFileSync(stateFile(), 'utf8'));
  } catch {
    return { maximized: false, closedOnce: false };
  }
}

function saveState(patch: Partial<WindowState>): void {
  try {
    mkdirSync(app.getPath('userData'), { recursive: true });
    writeFileSync(stateFile(), JSON.stringify({ ...loadState(), ...patch }));
  } catch (err) {
    log('No se pudo guardar la posición de la ventana', err);
  }
}

function showWindow(): void {
  if (!server) return;
  if (win) {
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
    return;
  }
  const port = server.port;
  const state = loadState();
  const bounds = fitBounds(
    state.bounds,
    screen.getAllDisplays().map((d) => d.workArea),
  );
  const w = new BrowserWindow({
    ...bounds,
    minWidth: 820,
    minHeight: 560,
    title: 'DontStopMeNow',
    icon: iconPath,
    backgroundColor: '#0e0f11',
    autoHideMenuBar: true,
    show: false,
    webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false },
  });
  win = w;
  w.removeMenu();
  if (state.maximized) w.maximize();
  w.once('ready-to-show', () => w.show());
  // Los enlaces de afuera (GitHub, la página de una versión) van al navegador, no a esta ventana.
  w.webContents.setWindowOpenHandler(({ url }) => {
    if (!isAppUrl(url, port)) openOutside(url);
    return { action: 'deny' };
  });
  w.webContents.on('will-navigate', (event, url) => {
    if (isAppUrl(url, port)) return;
    event.preventDefault();
    openOutside(url);
  });
  w.on('close', () => {
    saveState({ bounds: w.getNormalBounds(), maximized: w.isMaximized() });
  });
  // Cerrar la ventana corta la música pero no el programa: el celular puede seguir sincronizando.
  w.on('closed', () => {
    win = null;
    if (closed || !tray) return;
    if (!loadState().closedOnce) {
      tray.displayBalloon({
        iconType: 'info',
        title: 'DontStopMeNow sigue andando',
        content:
          'El celular puede seguir sincronizando. Para abrirlo, tocá este ícono; para cerrarlo del todo, Salir.',
      });
      saveState({ closedOnce: true });
    }
  });
  w.loadURL(appUrl(port)).catch((err: unknown) => log('No se pudo cargar la ventana:', shortError(err)));
}

/** Enlaces de afuera, al navegador; solo páginas web (nada que ejecute programas). */
function openOutside(url: string): void {
  if (!isSafeExternal(url)) return;
  shell.openExternal(url).catch((err: unknown) => log('No se pudo abrir el enlace:', shortError(err)));
}

/** Cierra el servidor prolijo (base de datos, descargas), esperando como mucho CLOSE_WAIT_MS. */
function closeServer(): Promise<void> {
  return withTimeout(server?.close() ?? Promise.resolve(), CLOSE_WAIT_MS);
}

function autostartOn(): boolean {
  return app.getLoginItemSettings({ args: [HIDDEN_ARG] }).openAtLogin;
}

function refreshTrayMenu(): void {
  if (!tray) return;
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: 'Abrir DontStopMeNow', click: showWindow },
      ...(updateReady
        ? [
            {
              label: `Reiniciar para actualizar a la ${updateReady}`,
              // Primero se cierra el servidor: el instalador cierra el programa a la fuerza al poco rato. Después
              // instala en silencio y vuelve a abrir el programa.
              click: () => {
                if (closed) return;
                closed = true;
                void closeServer().then(() => {
                  readyToQuit = true;
                  autoUpdater.quitAndInstall(true, true);
                });
              },
            },
          ]
        : []),
      {
        label: 'Iniciar con Windows',
        type: 'checkbox',
        checked: autostartOn(),
        click: (item) => {
          app.setLoginItemSettings({ openAtLogin: item.checked, args: [HIDDEN_ARG] });
          refreshTrayMenu();
        },
      },
      { type: 'separator' },
      { label: 'Salir', click: () => app.quit() },
    ]),
  );
}

function createTray(): void {
  tray = new Tray(iconPath);
  tray.setToolTip('DontStopMeNow');
  tray.on('click', showWindow);
  refreshTrayMenu();
}

function setupUpdates(): void {
  if (!app.isPackaged) return;
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.logger = null;
  autoUpdater.on('error', (err) => log('Falló la búsqueda de actualizaciones:', shortError(err)));
  autoUpdater.on('update-downloaded', (info) => {
    // electron-updater lo repite en cada búsqueda si el instalador ya estaba bajado: se avisa una vez.
    if (updateReady === info.version) return;
    updateReady = info.version;
    refreshTrayMenu();
    tray?.displayBalloon({
      iconType: 'info',
      title: `Versión ${info.version} lista`,
      content:
        'Se instala sola al salir, o ahora desde el ícono junto al reloj: "Reiniciar para actualizar".',
    });
  });
  const check = () =>
    // El error también llega a autoUpdater.on('error'), que es donde se anota.
    void autoUpdater.checkForUpdates().catch(() => {});
  setTimeout(check, 10_000);
  setInterval(check, UPDATE_EVERY_MS);
}

let readyToQuit = false;

// Un error inesperado se anota en registro.log en vez de abrir el cartel de error de Electron.
process.on('uncaughtException', (err) => log('Error inesperado:', err));
process.on('unhandledRejection', (err) => log('Error inesperado:', err));

// Una sola copia: abrir el acceso directo con el programa andando trae su ventana.
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', showWindow);
  // Sin ventanas abiertas el programa sigue junto al reloj.
  app.on('window-all-closed', () => {});
  // Antes de salir se cierra el servidor prolijo (base de datos, descargas) y después sí se sale.
  app.on('before-quit', (event) => {
    if (readyToQuit) return;
    event.preventDefault();
    if (closed) return; // ya se está cerrando
    closed = true;
    void closeServer().then(() => {
      readyToQuit = true;
      app.quit();
    });
  });

  void app.whenReady().then(async () => {
    process.env.DSMN_WEB_DIR ??= app.isPackaged
      ? path.join(process.resourcesPath, 'web')
      : path.join(__dirname, '../../web/dist');
    try {
      server = await startServer({ desktopApp: true });
    } catch (err) {
      dialog.showErrorBox('DontStopMeNow', err instanceof Error ? err.message : String(err));
      app.exit(1);
      return;
    }
    createTray();
    if (!launchedHidden(process.argv)) showWindow();
    setupUpdates();
  });
}
