import { artistImageKey } from '@dsmn/shared';
import { describe, expect, it } from 'vitest';
import { saveCover } from '../../src/scan/covers.ts';
import { REMOTE, makeApp } from '../helpers/app.ts';

/** Un PNG mínimo (la firma alcanza para reconocerlo). */
const PNG = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.alloc(64, 7),
]);
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(64, 3)]);

async function setup() {
  const made = await makeApp();
  const coverId = saveCover(made.deps.db, made.deps.config.coversDir, { mime: 'image/jpeg', data: JPEG });
  const catalog = async () => (await made.app.inject({ url: '/api/catalog' })).json();
  return { ...made, coverId, catalog };
}

const path = (name: string) => `/api/admin/artist-images/${encodeURIComponent(name)}`;

describe('imagen de artista', () => {
  it('elegir una portada de la biblioteca la guarda y el catálogo la manda (cambia la revisión)', async () => {
    const { app, coverId, catalog } = await setup();
    const before = await app.inject({ url: '/api/catalog' });
    const r = await app.inject({ method: 'PUT', url: path('Soda Stereo'), payload: { coverId } });
    expect(r.statusCode).toBe(204);
    expect((await catalog()).artistImages).toEqual({ [artistImageKey('Soda Stereo')]: coverId });
    const after = await app.inject({ url: '/api/catalog' });
    expect(after.headers.etag).not.toBe(before.headers.etag);
  });

  it('una portada que no existe → 404', async () => {
    const { app, catalog } = await setup();
    const r = await app.inject({ method: 'PUT', url: path('Soda Stereo'), payload: { coverId: 'nope' } });
    expect(r.statusCode).toBe(404);
    expect((await catalog()).artistImages).toBeUndefined();
  });

  it('importar una imagen la guarda como portada, se puede pedir y queda como imagen del artista', async () => {
    const { app, catalog } = await setup();
    const r = await app.inject({
      method: 'POST',
      url: path('Charly García / Spinetta'),
      headers: { 'content-type': 'image/png' },
      payload: PNG,
    });
    expect(r.statusCode).toBe(200);
    const { coverId } = r.json() as { coverId: string };
    expect((await catalog()).artistImages).toEqual({ [artistImageKey('Charly García / Spinetta')]: coverId });
    const img = await app.inject({ url: `/api/covers/${coverId}` });
    expect(img.headers['content-type']).toBe('image/png');
    expect(img.rawPayload.equals(PNG)).toBe(true);
  });

  it('rechaza lo que no es una imagen aunque diga serlo, y lo que pesa demasiado', async () => {
    const { app } = await setup();
    const fake = await app.inject({
      method: 'POST',
      url: path('X'),
      headers: { 'content-type': 'image/png' },
      payload: Buffer.from('<html>hola</html>'),
    });
    expect(fake.statusCode).toBe(400);
    const huge = await app.inject({
      method: 'POST',
      url: path('X'),
      headers: { 'content-type': 'image/jpeg' },
      payload: Buffer.concat([JPEG, Buffer.alloc(3 * 1024 * 1024)]),
    });
    expect(huge.statusCode).toBe(413);
    const gif = await app.inject({
      method: 'POST',
      url: path('X'),
      headers: { 'content-type': 'image/gif' },
      payload: Buffer.from('GIF89a'),
    });
    expect(gif.statusCode).toBe(415);
  });

  it('volver a la automática borra la elegida', async () => {
    const { app, coverId, catalog } = await setup();
    await app.inject({ method: 'PUT', url: path('Soda Stereo'), payload: { coverId } });
    const r = await app.inject({ method: 'DELETE', url: path('soda stereo') });
    expect(r.statusCode).toBe(204);
    expect((await catalog()).artistImages).toBeUndefined();
  });

  it('desde la red no se puede cambiar', async () => {
    const { app, coverId } = await setup();
    const r = await app.inject({
      method: 'PUT',
      url: path('Soda Stereo'),
      payload: { coverId },
      remoteAddress: REMOTE,
    });
    expect(r.statusCode).toBe(403);
  });
});
