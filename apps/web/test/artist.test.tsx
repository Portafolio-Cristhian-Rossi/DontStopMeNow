import type { Album, Catalog, Credit, Track } from '@dsmn/shared';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { App } from '../src/App.tsx';
import { callsTo, fakeServer, location, makeCatalog, makeTrack, renderWithProviders } from './utils.tsx';

const c = (name: string, role: Credit['role']): Credit => ({ name, role });
const album = (id: string, artist: string, trackIds: string[]): Album => ({
  id,
  title: `Álbum ${id}`,
  artist,
  year: null,
  coverId: null,
  trackIds,
});

/** Soda Stereo con dos propias, un remix de DJ Kolo y un cover de Fulana. */
function sample(): Catalog {
  const tracks: Track[] = [
    makeTrack('persiana', { title: 'Persiana Americana', artist: 'Soda Stereo', albumId: 'signos' }),
    makeTrack('ligera', { title: 'De música ligera', artist: 'Soda Stereo', albumId: 'signos' }),
    makeTrack('remix', {
      title: 'Persiana Americana (DJ Kolo Remix)',
      artist: 'Soda Stereo',
      albumId: 'remixes',
      credits: [c('Soda Stereo', 'main'), c('DJ Kolo', 'remixer')],
      versionTags: ['remix'],
    }),
    makeTrack('cover', {
      title: 'De música ligera (cover)',
      artist: 'Fulana',
      albumId: 'fulana',
      credits: [c('Fulana', 'main'), c('Soda Stereo', 'original')],
      versionTags: ['cover'],
    }),
  ];
  return makeCatalog({
    tracks,
    albums: [
      album('signos', 'Soda Stereo', ['persiana', 'ligera']),
      album('remixes', 'Soda Stereo', ['remix']),
      album('fulana', 'Fulana', ['cover']),
    ],
  });
}

const NO_EDITS = { version: 1, edits: [], credits: [], versions: [], aliases: [] };

describe('página de artista', () => {
  it('muestra sus canciones, remixes y las versiones de otros, sin secciones vacías', async () => {
    fakeServer({ 'GET /api/catalog': sample, 'GET /api/admin/library-edits': () => NO_EDITS });
    renderWithProviders(<App />, { route: '/biblioteca/artistas/Soda%20Stereo' });
    expect(await screen.findByRole('heading', { level: 1, name: 'Soda Stereo' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Canciones' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Remixes' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Versiones de otros' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Covers' })).not.toBeInTheDocument();
    const versions = screen.getByRole('region', { name: 'Versiones de otros' });
    expect(within(versions).getByText('De música ligera (cover)')).toBeInTheDocument();
    expect(within(versions).getByText('cover de Soda Stereo')).toBeInTheDocument();
  });

  it('"Unir con…" une el artista con otro', async () => {
    const server = fakeServer({
      'GET /api/catalog': sample,
      'GET /api/admin/library-edits': () => NO_EDITS,
      'PUT /api/admin/artists/aliases': () => undefined,
    });
    renderWithProviders(<App />, { route: '/biblioteca/artistas/Soda%20Stereo' });
    await userEvent.click(await screen.findByRole('button', { name: 'Unir con…' }));
    const dialog = screen.getByRole('dialog');
    await userEvent.selectOptions(within(dialog).getByLabelText('Artista'), 'Fulana');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Unir' }));
    expect(callsTo(server, 'PUT', '/api/admin/artists/aliases')[0]!.body).toEqual({
      alias: 'Soda Stereo',
      artist: 'Fulana',
    });
    await waitFor(() => expect(location()).toBe('/biblioteca/artistas/Fulana'));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('un artista unido muestra "Incluye" y se puede separar', async () => {
    const server = fakeServer({
      'GET /api/catalog': sample,
      'GET /api/admin/library-edits': () => ({
        ...NO_EDITS,
        aliases: [{ alias: '7clouds Rock', artist: 'Soda Stereo' }],
      }),
      'DELETE /api/admin/artists/aliases/7clouds%20Rock': () => undefined,
    });
    renderWithProviders(<App />, { route: '/biblioteca/artistas/Soda%20Stereo' });
    expect(await screen.findByText(/Incluye: 7clouds Rock/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Separar 7clouds Rock' }));
    expect(callsTo(server, 'DELETE', '/api/admin/artists/aliases/7clouds%20Rock')).toHaveLength(1);
  });

  it('artista inexistente', async () => {
    fakeServer({ 'GET /api/catalog': sample, 'GET /api/admin/library-edits': () => NO_EDITS });
    renderWithProviders(<App />, { route: '/biblioteca/artistas/Nadie' });
    expect(await screen.findByText('Artista no encontrado')).toBeInTheDocument();
  });
});
