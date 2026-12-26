import { describe, expect, it, vi } from 'vitest';
import {
  appUrl,
  fitBounds,
  isAppUrl,
  launchedHidden,
  readWindowState,
  shortError,
  isSafeExternal,
  withTimeout,
} from '../src/core.ts';

describe('launchedHidden', () => {
  it('al iniciar con Windows arranca sin ventana, solo junto al reloj', () => {
    expect(launchedHidden(['DontStopMeNow.exe', '--oculto'])).toBe(true);
    expect(launchedHidden(['DontStopMeNow.exe'])).toBe(false);
  });
});

describe('isAppUrl', () => {
  it('solo la web del propio programa se abre en la ventana; lo demás, en el navegador', () => {
    expect(appUrl(4747)).toBe('http://localhost:4747/');
    expect(isAppUrl('http://localhost:4747/ajustes', 4747)).toBe(true);
    expect(isAppUrl('http://localhost:4747', 4747)).toBe(true);
    expect(isAppUrl('https://github.com/Portafolio-Cristhian-Rossi/DontStopMeNow/releases', 4747)).toBe(
      false,
    );
    expect(isAppUrl('http://localhost:4748/', 4747)).toBe(false);
    expect(isAppUrl('http://localhost.evil.com:4747/', 4747)).toBe(false);
    expect(isAppUrl('no es una url', 4747)).toBe(false);
  });
});

describe('fitBounds', () => {
  const screen = [{ x: 0, y: 0, width: 1920, height: 1040 }];

  it('vuelve donde estaba si sigue entrando en alguna pantalla', () => {
    expect(fitBounds({ x: 100, y: 50, width: 1200, height: 800 }, screen)).toEqual({
      x: 100,
      y: 50,
      width: 1200,
      height: 800,
    });
  });

  it('si quedó en una pantalla que ya no está, se centra donde Windows quiera', () => {
    expect(fitBounds({ x: 2500, y: 100, width: 1200, height: 800 }, screen)).toEqual({
      width: 1200,
      height: 800,
    });
  });

  it('sin nada guardado o con datos raros, el tamaño de siempre', () => {
    expect(fitBounds(undefined, screen)).toEqual({ width: 1280, height: 820 });
    expect(fitBounds({ x: 0, y: 0, width: -5, height: Number.NaN }, screen)).toEqual({
      width: 1280,
      height: 820,
    });
  });
});

describe('readWindowState', () => {
  it('acepta lo guardado y descarta lo que no entiende', () => {
    expect(
      readWindowState('{"bounds":{"x":1,"y":2,"width":900,"height":700},"maximized":true,"closedOnce":true}'),
    ).toEqual({
      bounds: { x: 1, y: 2, width: 900, height: 700 },
      maximized: true,
      closedOnce: true,
    });
    expect(readWindowState('basura')).toEqual({ maximized: false, closedOnce: false });
    expect(readWindowState('{"bounds":"x","maximized":"sí"}')).toEqual({
      maximized: false,
      closedOnce: false,
    });
  });
});

describe('shortError', () => {
  it('una sola línea en registro.log (los errores de actualización traen encabezados HTTP enteros)', () => {
    expect(
      shortError(
        new Error('Cannot find latest.yml in the latest release artifacts\n"method: GET"\nHeaders: {'),
      ),
    ).toBe('Cannot find latest.yml in the latest release artifacts');
    expect(shortError('algo')).toBe('algo');
  });
});

describe('isSafeExternal', () => {
  it('solo abre páginas web afuera; nada de archivos ni protocolos que ejecuten cosas', () => {
    expect(isSafeExternal('https://github.com/x')).toBe(true);
    expect(isSafeExternal('http://ejemplo.com')).toBe(true);
    expect(isSafeExternal('file://\\\\host\\share\\x.exe')).toBe(false);
    expect(isSafeExternal('ms-msdt:/id PCWDiagnostic')).toBe(false);
    expect(isSafeExternal('search-ms:query=x')).toBe(false);
    expect(isSafeExternal('javascript:alert(1)')).toBe(false);
    expect(isSafeExternal('no es url')).toBe(false);
  });
});

describe('withTimeout', () => {
  it('"Salir" no se queda colgado si el servidor no termina de cerrar', async () => {
    vi.useFakeTimers();
    try {
      let late = false;
      const p = withTimeout(new Promise<void>(() => {}), 5000).then(() => (late = true));
      await vi.advanceTimersByTimeAsync(4999);
      expect(late).toBe(false);
      await vi.advanceTimersByTimeAsync(1);
      await p;
      expect(late).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it('si termina antes, no espera ni falla aunque el cierre falle', async () => {
    await expect(withTimeout(Promise.resolve(), 5000)).resolves.toBeUndefined();
    await expect(withTimeout(Promise.reject(new Error('x')), 5000)).resolves.toBeUndefined();
  });
});
