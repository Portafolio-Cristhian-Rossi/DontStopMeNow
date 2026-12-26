import type { UpdateStatus } from '@dsmn/shared';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { App } from '../src/App.tsx';
import { callsTo, fakeServer, makeCatalog, renderWithProviders } from './utils.tsx';

const UP_TO_DATE: UpdateStatus = {
  supported: true,
  desktopApp: false,
  current: '0.1.0',
  latest: { version: '0.1.0', notes: '', url: 'https://gh.test/r/v0.1.0', publishedAt: '' },
  available: false,
  checkedAt: 1,
  phase: 'idle',
  progress: null,
  error: null,
  releasesUrl: 'https://gh.test/releases',
};

const NEW_VERSION: UpdateStatus = {
  ...UP_TO_DATE,
  latest: { version: '0.2.0', notes: '- Arreglos', url: 'https://gh.test/r/v0.2.0', publishedAt: '' },
  available: true,
};

function setup(status: UpdateStatus, overrides: Record<string, (body: unknown) => unknown> = {}) {
  const server = fakeServer({
    'GET /api/catalog': () => makeCatalog(),
    'GET /api/admin/roots': () => [],
    'GET /api/admin/issues': () => [],
    'GET /api/admin/update': () => status,
    ...overrides,
  });
  renderWithProviders(<App />, { route: '/ajustes' });
  return server;
}

describe('actualización del programa', () => {
  it('al día: muestra la versión y busca de nuevo al tocar el botón', async () => {
    const server = setup(UP_TO_DATE, { 'POST /api/admin/update/check': () => NEW_VERSION });
    expect(await screen.findByText(/DontStopMeNow 0\.1\.0 · Estás en la última versión/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Buscar actualizaciones' }));
    expect(callsTo(server, 'POST', '/api/admin/update/check')).toHaveLength(1);
    expect(await screen.findByRole('button', { name: 'Actualizar ahora' })).toBeInTheDocument();
  });

  it('con versión nueva: aviso en la barra lateral e instalación de esa versión', async () => {
    const downloading: UpdateStatus = { ...NEW_VERSION, phase: 'downloading', progress: 0.5 };
    const server = setup(NEW_VERSION, {
      'POST /api/admin/update/apply': () => new Response(JSON.stringify(downloading), { status: 202 }),
    });
    expect(await screen.findByRole('link', { name: 'Versión 0.2.0 disponible' })).toBeInTheDocument();
    await userEvent.click(await screen.findByRole('button', { name: 'Actualizar ahora' }));
    expect(callsTo(server, 'POST', '/api/admin/update/apply')[0]?.body).toEqual({ version: '0.2.0' });
    expect(await screen.findByText('Bajando la versión 0.2.0… 50%')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Actualizar ahora' })).toBeDisabled();
  });

  it('en la app de escritorio explica que se actualiza sola (y no la manda a GitHub)', async () => {
    setup({ ...UP_TO_DATE, supported: false, desktopApp: true });
    expect(
      await screen.findByText(/La app se actualiza sola: baja las versiones nuevas y las instala al salir/),
    ).toBeInTheDocument();
    expect(
      screen.queryByText(/La actualización automática es del programa de Windows/),
    ).not.toBeInTheDocument();
  });

  it('muestra el motivo si no se puede instalar', async () => {
    setup(NEW_VERSION, {
      'POST /api/admin/update/apply': () =>
        new Response(
          JSON.stringify({
            error: { code: 'conflict', message: 'Ya se está buscando o instalando una actualización' },
          }),
          { status: 409 },
        ),
    });
    await userEvent.click(await screen.findByRole('button', { name: 'Actualizar ahora' }));
    expect(await screen.findByText('Ya se está buscando o instalando una actualización')).toBeInTheDocument();
  });

  it('fuera del programa de Windows no ofrece actualizar', async () => {
    setup({ ...NEW_VERSION, supported: false });
    expect(
      await screen.findByText(/La actualización automática es del programa de Windows/),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Actualizar ahora' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /disponible/ })).not.toBeInTheDocument();
  });
});
