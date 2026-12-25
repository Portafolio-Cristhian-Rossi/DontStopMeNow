import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { App } from '../src/App.tsx';
import { callsTo, fakeServer, makeCatalog, renderWithProviders } from './utils.tsx';

function setup() {
  return fakeServer({ 'GET /api/catalog': () => makeCatalog(), 'PATCH /api/admin/tracks': () => undefined });
}

describe('editar datos', () => {
  it('con varias canciones el título no se edita y solo se manda lo que se cambió', async () => {
    const server = setup();
    renderWithProviders(<App />, { route: '/biblioteca/canciones' });
    await userEvent.click(await screen.findByRole('checkbox', { name: 'Seleccionar uno' }));
    await userEvent.click(screen.getByRole('checkbox', { name: 'Seleccionar dos' }));
    await userEvent.click(screen.getByRole('button', { name: /Editar datos…/ }));
    const dialog = screen.getByRole('dialog', { name: 'Editar 2 canciones' });
    expect(within(dialog).getByLabelText('Título')).toBeDisabled();
    await userEvent.type(within(dialog).getByLabelText('Álbum'), 'Clásicos');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Guardar' }));
    expect(callsTo(server, 'PATCH', '/api/admin/tracks')[0]!.body).toEqual({
      trackIds: ['t1', 't2'],
      album: 'Clásicos',
    });
  });

  it('con varias canciones, artista, marcas y créditos se suman a lo de cada una', async () => {
    const server = setup();
    renderWithProviders(<App />, { route: '/biblioteca/canciones' });
    await userEvent.click(await screen.findByRole('checkbox', { name: 'Seleccionar uno' }));
    await userEvent.click(screen.getByRole('checkbox', { name: 'Seleccionar dos' }));
    await userEvent.click(screen.getByRole('button', { name: /Editar datos…/ }));
    const dialog = screen.getByRole('dialog', { name: 'Editar 2 canciones' });
    expect(within(dialog).getByText(/se suman a los que ya tiene cada una/)).toBeInTheDocument();
    await userEvent.type(within(dialog).getByLabelText('Artista principal'), 'Fulana, Mengano');
    await userEvent.click(within(dialog).getByRole('checkbox', { name: 'En vivo' }));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Agregar crédito' }));
    await userEvent.type(within(dialog).getByLabelText('Nombre del crédito 1'), 'Charly');
    await userEvent.selectOptions(within(dialog).getByLabelText('Rol del crédito 1'), 'featured');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Guardar' }));
    expect(callsTo(server, 'PATCH', '/api/admin/tracks')[0]!.body).toEqual({
      trackIds: ['t1', 't2'],
      mainArtists: ['Fulana', 'Mengano'],
      addVersionTags: ['live'],
      addCredits: [{ name: 'Charly', role: 'featured' }],
    });
  });

  it('desde el menú de una canción: título, marcas y créditos', async () => {
    const server = setup();
    renderWithProviders(<App />, { route: '/biblioteca/canciones' });
    await userEvent.click(await screen.findByRole('button', { name: 'Más opciones para uno' }));
    await userEvent.click(screen.getByRole('menuitem', { name: 'Editar datos…' }));
    const dialog = screen.getByRole('dialog', { name: 'Editar 1 canción' });
    const title = within(dialog).getByLabelText('Título');
    expect(title).toHaveValue('uno');
    await userEvent.clear(title);
    await userEvent.type(title, 'Uno (cover)');
    await userEvent.click(within(dialog).getByRole('checkbox', { name: 'Cover' }));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Agregar crédito' }));
    await userEvent.type(within(dialog).getByLabelText('Nombre del crédito 1'), 'Soda Stereo');
    await userEvent.selectOptions(within(dialog).getByLabelText('Rol del crédito 1'), 'original');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Guardar' }));
    expect(callsTo(server, 'PATCH', '/api/admin/tracks')[0]!.body).toEqual({
      trackIds: ['t1'],
      title: 'Uno (cover)',
      versionTags: ['cover'],
      credits: [
        { name: 'Artista', role: 'main' },
        { name: 'Soda Stereo', role: 'original' },
      ],
    });
  });
});
