import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { App } from '../src/App.tsx';
import { FakeEventSource, callsTo, fakeServer, makeCatalog, renderWithProviders } from './utils.tsx';

const FS: Record<string, unknown> = {
  'C:\\Users\\yo\\Music': {
    path: 'C:\\Users\\yo\\Music',
    parent: 'C:\\Users\\yo',
    folders: [{ name: 'Discos', path: 'C:\\Users\\yo\\Music\\Discos' }],
  },
  'D:\\': { path: 'D:\\', parent: null, folders: [{ name: 'Rock', path: 'D:\\Rock' }] },
  'D:\\Rock': { path: 'D:\\Rock', parent: 'D:\\', folders: [] },
};

function setup(overrides: Record<string, (body: unknown) => unknown> = {}) {
  const server = fakeServer({
    'GET /api/catalog': () => makeCatalog(),
    'GET /api/admin/roots': () => [
      { id: 1, path: 'D:\\Música', status: 'online' },
      { id: 2, path: 'E:\\Más', status: 'offline' },
    ],
    'GET /api/admin/issues': () => [
      { path: 'D:\\Música\\roto.mp3', error: 'No se detectó audio', detectedAt: 0 },
    ],
    'POST /api/admin/roots': (body) => ({ id: 3, path: (body as { path: string }).path, status: 'online' }),
    'DELETE /api/admin/roots/1': () => undefined,
    'POST /api/admin/scan': () => new Response(JSON.stringify({ started: true }), { status: 202 }),
    'GET /api/admin/fs/places': () => [
      { name: 'Música', path: 'C:\\Users\\yo\\Music' },
      { name: 'D:', path: 'D:\\' },
    ],
    'GET /api/admin/fs': (_body, url) => FS[url.searchParams.get('path') ?? ''],
    ...overrides,
  });
  renderWithProviders(<App />, { route: '/ajustes' });
  return server;
}

describe('ajustes', () => {
  it('muestra las carpetas con su estado', async () => {
    setup();
    expect(await screen.findByText('D:\\Música')).toBeInTheDocument();
    expect(screen.getByText('Conectada')).toBeInTheDocument();
    expect(screen.getByText('Desconectada')).toBeInTheDocument();
  });

  it('agrega una carpeta limpiando comillas y espacios', async () => {
    const server = setup();
    const input = await screen.findByRole('textbox', { name: 'Ruta de la carpeta' });
    await userEvent.type(input, '  "D:\\Música\\Rock"  ');
    await userEvent.click(screen.getByRole('button', { name: 'Agregar carpeta' }));
    expect(callsTo(server, 'POST', '/api/admin/roots')[0]?.body).toEqual({ path: 'D:\\Música\\Rock' });
    await waitFor(() => expect(input).toHaveValue(''));
  });

  it('muestra el error del servidor', async () => {
    setup({
      'POST /api/admin/roots': () =>
        new Response(
          JSON.stringify({
            error: { code: 'conflict', message: 'Se superpone con la carpeta ya agregada D:\\Música' },
          }),
          { status: 409 },
        ),
    });
    await userEvent.type(
      await screen.findByRole('textbox', { name: 'Ruta de la carpeta' }),
      'D:\\Música\\Rock',
    );
    await userEvent.click(screen.getByRole('button', { name: 'Agregar carpeta' }));
    expect(await screen.findByText('Se superpone con la carpeta ya agregada D:\\Música')).toBeInTheDocument();
  });

  it('examinar: navega desde los accesos rápidos y agrega la carpeta elegida', async () => {
    const server = setup();
    await userEvent.click(await screen.findByRole('button', { name: 'Examinar…' }));
    const dialog = await screen.findByRole('dialog', { name: 'Elegí la carpeta de música' });
    expect(await within(dialog).findByText('C:\\Users\\yo\\Music')).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: 'D:' }));
    await userEvent.click(await within(dialog).findByRole('button', { name: '📁 Rock' }));
    expect(await within(dialog).findByText('Sin subcarpetas')).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Usar esta carpeta' }));
    expect(callsTo(server, 'POST', '/api/admin/roots')[0]?.body).toEqual({ path: 'D:\\Rock' });
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('examinar: el error al agregar se muestra en el diálogo', async () => {
    setup({
      'POST /api/admin/roots': () =>
        new Response(
          JSON.stringify({ error: { code: 'conflict', message: 'Se superpone con D:\\Música' } }),
          { status: 409 },
        ),
    });
    await userEvent.click(await screen.findByRole('button', { name: 'Examinar…' }));
    const dialog = await screen.findByRole('dialog');
    await within(dialog).findByText('📁 Discos');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Usar esta carpeta' }));
    expect(await within(dialog).findByText('Se superpone con D:\\Música')).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancelar' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('quita una carpeta tras confirmar', async () => {
    const server = setup();
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
    await screen.findByText('D:\\Música');
    await userEvent.click(screen.getAllByRole('button', { name: 'Quitar' })[0]!);
    expect(confirm.mock.calls[0]?.[0]).toContain('D:\\Música');
    expect(callsTo(server, 'DELETE', '/api/admin/roots/1')).toHaveLength(1);
  });

  it('no quita si no se confirma', async () => {
    const server = setup();
    vi.spyOn(window, 'confirm').mockReturnValue(false);
    await screen.findByText('D:\\Música');
    await userEvent.click(screen.getAllByRole('button', { name: 'Quitar' })[0]!);
    expect(callsTo(server, 'DELETE', '/api/admin/roots/1')).toHaveLength(0);
  });

  it('reescanear llama a la API y muestra el progreso', async () => {
    const server = setup();
    await userEvent.click(await screen.findByRole('button', { name: 'Reescanear todo' }));
    expect(callsTo(server, 'POST', '/api/admin/scan')).toHaveLength(1);
    act(() => FakeEventSource.last.emit('scan', { running: true, processed: 5, total: 20 }));
    expect(screen.getAllByText('Escaneando… 5/20').length).toBeGreaterThan(0);
  });

  it('lista los archivos con problemas', async () => {
    setup();
    expect(await screen.findByText('D:\\Música\\roto.mp3')).toBeInTheDocument();
    expect(screen.getByText('No se detectó audio')).toBeInTheDocument();
  });
  describe('arreglos de la biblioteca', () => {
    const FILE = {
      version: 1,
      edits: [],
      credits: [],
      versions: [],
      aliases: [{ alias: '7clouds Rock', artist: 'Soda Stereo' }],
    };

    it('exportar descarga el respaldo', async () => {
      const createObjectURL = vi.fn(() => 'blob:respaldo');
      vi.stubGlobal('URL', Object.assign(URL, { createObjectURL, revokeObjectURL: vi.fn() }));
      const server = setup({ 'GET /api/admin/library-edits': () => FILE });
      await userEvent.click(await screen.findByRole('button', { name: 'Exportar arreglos' }));
      await waitFor(() => expect(createObjectURL).toHaveBeenCalledTimes(1));
      expect(callsTo(server, 'GET', '/api/admin/library-edits')).toHaveLength(1);
    });

    it('importar manda el archivo y rechaza uno que no es un respaldo', async () => {
      const server = setup({ 'POST /api/admin/library-edits': () => undefined });
      const input = await screen.findByLabelText('Importar arreglos');
      await userEvent.upload(
        input,
        new File([JSON.stringify(FILE)], 'arreglos.json', { type: 'application/json' }),
      );
      await waitFor(() => expect(callsTo(server, 'POST', '/api/admin/library-edits')).toHaveLength(1));
      expect(callsTo(server, 'POST', '/api/admin/library-edits')[0]!.body).toEqual(FILE);

      await userEvent.upload(input, new File(['{"hola": 1}'], 'otro.json', { type: 'application/json' }));
      expect(await screen.findByText('Ese archivo no es un respaldo de arreglos')).toBeInTheDocument();
      expect(callsTo(server, 'POST', '/api/admin/library-edits')).toHaveLength(1);
    });
  });
});
