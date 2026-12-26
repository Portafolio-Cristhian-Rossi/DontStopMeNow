/** Lógica de la app de escritorio que no depende de Electron (así se prueba con vitest). */

/** Con este argumento arranca al iniciar Windows: solo el ícono junto al reloj, sin abrir la ventana. */
export const HIDDEN_ARG = '--oculto';

export function launchedHidden(argv: readonly string[]): boolean {
  return argv.includes(HIDDEN_ARG);
}

export function appUrl(port: number): string {
  return `http://localhost:${port}/`;
}

/** La web del propio programa se abre en la ventana; cualquier otro enlace, en el navegador. */
export function isAppUrl(url: string, port: number): boolean {
  try {
    const u = new URL(url);
    return u.protocol === 'http:' && u.hostname === 'localhost' && u.port === String(port);
  } catch {
    return false;
  }
}

export interface Bounds {
  x?: number;
  y?: number;
  width: number;
  height: number;
}

export interface Area {
  x: number;
  y: number;
  width: number;
  height: number;
}

const DEFAULT_SIZE = { width: 1280, height: 820 };

const isNum = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);

/**
 * Dónde abrir la ventana: donde quedó la última vez si su centro sigue dentro de alguna pantalla (si no, por
 * ejemplo porque se desconectó un monitor, Windows la centra).
 */
export function fitBounds(saved: Bounds | undefined, areas: readonly Area[]): Bounds {
  if (!saved || !isNum(saved.width) || !isNum(saved.height) || saved.width < 200 || saved.height < 200) {
    return { ...DEFAULT_SIZE };
  }
  const size = { width: saved.width, height: saved.height };
  if (!isNum(saved.x) || !isNum(saved.y)) return size;
  const cx = saved.x + saved.width / 2;
  const cy = saved.y + saved.height / 2;
  const visible = areas.some((a) => cx >= a.x && cx < a.x + a.width && cy >= a.y && cy < a.y + a.height);
  return visible ? { x: saved.x, y: saved.y, ...size } : size;
}

export interface WindowState {
  bounds?: Bounds;
  maximized: boolean;
  /** Ya se avisó que cerrar la ventana no apaga el programa. */
  closedOnce: boolean;
}

export function readWindowState(text: string): WindowState {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    raw = null;
  }
  const o = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const b = o.bounds as Record<string, unknown> | undefined;
  const bounds =
    b && typeof b === 'object' && isNum(b.width) && isNum(b.height)
      ? {
          ...(isNum(b.x) && isNum(b.y) ? { x: b.x, y: b.y } : {}),
          width: b.width,
          height: b.height,
        }
      : undefined;
  return {
    ...(bounds ? { bounds } : {}),
    maximized: o.maximized === true,
    closedOnce: o.closedOnce === true,
  };
}

/** Primera línea de un error: lo que se anota en registro.log. */
export function shortError(err: unknown): string {
  const text = err instanceof Error ? err.message : String(err);
  return text.split('\n')[0]!.trim();
}

/** Afuera solo se abren páginas web: nada de file://, ms-msdt:, search-ms: ni otros que ejecutan programas. */
export function isSafeExternal(url: string): boolean {
  try {
    const { protocol } = new URL(url);
    return protocol === 'https:' || protocol === 'http:';
  } catch {
    return false;
  }
}

/** Espera la promesa hasta `ms`; nunca falla (se usa para cerrar: lo que no cierra a tiempo, se abandona). */
export function withTimeout(p: Promise<unknown>, ms: number): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, ms);
    p.catch(() => {}).finally(() => {
      clearTimeout(timer);
      resolve();
    });
  });
}
