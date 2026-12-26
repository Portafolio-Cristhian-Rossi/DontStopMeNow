import type { UpdateStatus } from '@dsmn/shared';
import { describe, expect, it, vi } from 'vitest';
import { UpdateConflict, type Updater } from '../../src/update/updater.ts';
import { REMOTE, makeApp } from '../helpers/app.ts';

const STATUS: UpdateStatus = {
  supported: true,
  desktopApp: false,
  current: '0.1.0',
  latest: { version: '0.2.0', notes: '', url: 'https://gh.test/r', publishedAt: '' },
  available: true,
  checkedAt: 1,
  phase: 'idle',
  progress: null,
  error: null,
  releasesUrl: 'https://gh.test/releases',
};

function fakeUpdater(apply: (v: string) => void = () => {}): Updater {
  return {
    status: () => STATUS,
    check: vi.fn(async () => STATUS),
    apply: vi.fn(apply),
    startPeriodicCheck: () => () => {},
    cleanup: async () => {},
  };
}

async function setup(updater: Updater) {
  return (await makeApp({ update: updater })).app;
}

describe('rutas de actualización', () => {
  it('estado, búsqueda e instalación desde la compu', async () => {
    const updater = fakeUpdater();
    const app = await setup(updater);
    expect((await app.inject({ method: 'GET', url: '/api/admin/update' })).json()).toEqual(STATUS);
    expect((await app.inject({ method: 'POST', url: '/api/admin/update/check' })).statusCode).toBe(200);
    expect(updater.check).toHaveBeenCalledOnce();
    const res = await app.inject({
      method: 'POST',
      url: '/api/admin/update/apply',
      payload: { version: '0.2.0' },
    });
    expect(res.statusCode).toBe(202);
    expect(updater.apply).toHaveBeenCalledWith('0.2.0');
  });

  it('instalar pide la versión en JSON: un formulario de texto no alcanza', async () => {
    const updater = fakeUpdater();
    const app = await setup(updater);
    const res = await app.inject({
      method: 'POST',
      url: '/api/admin/update/apply',
      headers: { 'content-type': 'text/plain' },
      payload: '0.2.0',
    });
    expect(res.statusCode).toBe(400);
    expect(updater.apply).not.toHaveBeenCalled();
  });

  it('lo que no se puede hacer ahora es un 409', async () => {
    const app = await setup(
      fakeUpdater(() => {
        throw new UpdateConflict('Ya se está buscando o instalando una actualización');
      }),
    );
    const res = await app.inject({
      method: 'POST',
      url: '/api/admin/update/apply',
      payload: { version: '0.2.0' },
    });
    expect(res.statusCode).toBe(409);
    expect(res.json().error.message).toBe('Ya se está buscando o instalando una actualización');
  });

  it('desde la red no se puede', async () => {
    const app = await setup(fakeUpdater());
    const res = await app.inject({ method: 'GET', url: '/api/admin/update', remoteAddress: REMOTE });
    expect(res.statusCode).toBe(403);
  });
});
