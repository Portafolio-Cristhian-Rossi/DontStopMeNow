import { artistImageKey, type Album, type Catalog } from '@dsmn/shared';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../src/App.tsx';
import { shrinkImage } from '../src/components/shrinkImage.ts';
import { callsTo, fakeServer, makeCatalog, makeTrack, renderWithProviders } from './utils.tsx';

// jsdom no dibuja en un canvas: el achicado se prueba aparte, acá se reemplaza.
vi.mock('../src/components/shrinkImage.ts', () => ({
  shrinkImage: vi.fn(async () => new Blob(['achicada'], { type: 'image/jpeg' })),
}));

const album = (id: string, artist: string, trackIds: string[], coverId: string | null): Album => ({
  id,
  title: `Álbum ${id}`,
  artist,
  year: null,
  coverId,
  trackIds,
});

function sample(artistImages?: Record<string, string>): Catalog {
  return makeCatalog({
    tracks: [
      makeTrack('persiana', { artist: 'Soda Stereo', albumId: 'signos' }),
      makeTrack('musica', { artist: 'Soda Stereo', albumId: 'cancion' }),
      makeTrack('sola', { artist: 'Fulana', albumId: 'fulana' }),
    ],
    albums: [
      album('signos', 'Soda Stereo', ['persiana'], 'cov-signos'),
      album('cancion', 'Soda Stereo', ['musica'], 'cov-cancion'),
      album('fulana', 'Fulana', ['sola'], null),
    ],
    ...(artistImages ? { artistImages } : {}),
  });
}

const NO_EDITS = { version: 1, edits: [], credits: [], versions: [], aliases: [] };
const ROUTE = '/biblioteca/artistas/Soda%20Stereo';
const IMAGE_PATH = '/api/admin/artist-images/Soda%20Stereo';

beforeEach(() => {
  vi.mocked(shrinkImage).mockClear();
  URL.createObjectURL = vi.fn(() => 'blob:vista-previa');
  URL.revokeObjectURL = vi.fn();
});

describe('imagen de artista', () => {
  it('la lista de artistas muestra la portada de un álbum suyo, o las iniciales si no hay', async () => {
    fakeServer({ 'GET /api/catalog': () => sample() });
    renderWithProviders(<App />, { route: '/biblioteca/artistas' });
    const soda = (await screen.findByText('Soda Stereo')).closest('a')!;
    expect(soda.querySelector('img')).toHaveAttribute('src', '/api/covers/cov-signos');
    const fulana = screen.getByText('Fulana').closest('a')!;
    expect(fulana.querySelector('img')).toBeNull();
    expect(within(fulana).getByText('F')).toBeInTheDocument();
  });

  it('la lista usa la imagen elegida en la compu', async () => {
    fakeServer({ 'GET /api/catalog': () => sample({ [artistImageKey('Soda Stereo')]: 'cov-propia' }) });
    renderWithProviders(<App />, { route: '/biblioteca/artistas' });
    const soda = (await screen.findByText('Soda Stereo')).closest('a')!;
    expect(soda.querySelector('img')).toHaveAttribute('src', '/api/covers/cov-propia');
  });

  it('"Cambiar imagen" deja elegir otra portada de sus álbumes y la guarda', async () => {
    const server = fakeServer({
      'GET /api/catalog': () => sample(),
      'GET /api/admin/library-edits': () => NO_EDITS,
      [`PUT ${IMAGE_PATH}`]: () => undefined,
    });
    renderWithProviders(<App />, { route: ROUTE });
    await userEvent.click(await screen.findByRole('button', { name: 'Cambiar imagen' }));
    const dialog = screen.getByRole('dialog', { name: 'Imagen de Soda Stereo' });
    const choices = within(dialog).getAllByRole('radio');
    expect(choices).toHaveLength(2);
    expect(within(dialog).getByRole('radio', { name: 'Portada de Álbum signos' })).toBeChecked();
    await userEvent.click(within(dialog).getByRole('radio', { name: 'Portada de Álbum cancion' }));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Guardar' }));
    await waitFor(() =>
      expect(callsTo(server, 'PUT', IMAGE_PATH)[0]?.body).toEqual({ coverId: 'cov-cancion' }),
    );
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('importar una imagen de la compu la achica y la sube', async () => {
    const server = fakeServer({
      'GET /api/catalog': () => sample(),
      'GET /api/admin/library-edits': () => NO_EDITS,
      [`POST ${IMAGE_PATH}`]: () => ({ coverId: 'cov-nueva' }),
    });
    renderWithProviders(<App />, { route: ROUTE });
    await userEvent.click(await screen.findByRole('button', { name: 'Cambiar imagen' }));
    const dialog = screen.getByRole('dialog');
    const file = new File(['foto'], 'foto.png', { type: 'image/png' });
    await userEvent.upload(within(dialog).getByLabelText('Importar imagen…'), file);
    expect(shrinkImage).toHaveBeenCalledWith(file);
    expect(within(dialog).getByRole('radio', { name: 'Imagen importada' })).toBeChecked();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Guardar' }));
    await waitFor(() => expect(callsTo(server, 'POST', IMAGE_PATH)).toHaveLength(1));
    const call = callsTo(server, 'POST', IMAGE_PATH)[0]!;
    expect(call.headers['content-type']).toBe('image/jpeg');
    expect(await (call.body as Blob).text()).toBe('achicada');
  });

  it('avisa si el archivo no es una imagen o pesa demasiado, sin subir nada', async () => {
    const server = fakeServer({
      'GET /api/catalog': () => sample(),
      'GET /api/admin/library-edits': () => NO_EDITS,
    });
    renderWithProviders(<App />, { route: ROUTE });
    await userEvent.click(await screen.findByRole('button', { name: 'Cambiar imagen' }));
    const dialog = screen.getByRole('dialog');
    const input = within(dialog).getByLabelText('Importar imagen…');
    await userEvent.upload(input, new File(['x'], 'tema.gif', { type: 'image/gif' }), { applyAccept: false });
    expect(within(dialog).getByRole('alert')).toHaveTextContent('Elegí una imagen JPG, PNG o WebP.');
    const huge = new File(['x'], 'enorme.jpg', { type: 'image/jpeg' });
    Object.defineProperty(huge, 'size', { value: 16 * 1024 * 1024 });
    await userEvent.upload(input, huge);
    expect(within(dialog).getByRole('alert')).toHaveTextContent('La imagen pesa más de 15 MB.');
    expect(shrinkImage).not.toHaveBeenCalled();
    expect(server.calls.filter((c) => c.method !== 'GET')).toEqual([]);
  });

  it('"Volver a la automática" aparece solo si hay una elegida, y la borra', async () => {
    const server = fakeServer({
      'GET /api/catalog': () => sample({ [artistImageKey('Soda Stereo')]: 'cov-propia' }),
      'GET /api/admin/library-edits': () => NO_EDITS,
      [`DELETE ${IMAGE_PATH}`]: () => undefined,
    });
    renderWithProviders(<App />, { route: ROUTE });
    await userEvent.click(await screen.findByRole('button', { name: 'Cambiar imagen' }));
    const dialog = screen.getByRole('dialog');
    expect(
      within(dialog)
        .getAllByRole('radio')
        .some((r) => (r as HTMLInputElement).checked),
    ).toBe(false);
    await userEvent.click(within(dialog).getByRole('button', { name: 'Volver a la automática' }));
    await waitFor(() => expect(callsTo(server, 'DELETE', IMAGE_PATH)).toHaveLength(1));
  });

  it('sin una imagen elegida no ofrece volver a la automática', async () => {
    fakeServer({ 'GET /api/catalog': () => sample(), 'GET /api/admin/library-edits': () => NO_EDITS });
    renderWithProviders(<App />, { route: ROUTE });
    await userEvent.click(await screen.findByRole('button', { name: 'Cambiar imagen' }));
    expect(screen.queryByRole('button', { name: 'Volver a la automática' })).not.toBeInTheDocument();
  });
});
