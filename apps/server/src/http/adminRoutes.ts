import {
  AddRootRequestSchema,
  CreatePlaylistRequestSchema,
  EditTracksRequestSchema,
  LibraryEditsFileSchema,
  PlayRequestSchema,
  SetAliasRequestSchema,
  SetArtistImageRequestSchema,
  type LibraryEditsFile,
  QrPayloadSchema,
  UpdatePlaylistRequestSchema,
  type PairingCodeResponse,
  type QrPayload,
  type ScanIssue,
} from '@dsmn/shared';
import type { FastifyInstance } from 'fastify';
import { getRevision } from '../db/meta.ts';
import type { BusEvents } from '../events.ts';
import {
  ARTIST_IMAGE_MAX_BYTES,
  clearArtistImage,
  importArtistImage,
  setArtistImage,
} from '../library/artistImages.ts';
import { editTracks, exportEdits, importEdits, removeAlias, setAlias } from '../library/edits.ts';
import { setFavorite } from '../library/favorites.ts';
import { recordPlay } from '../library/plays.ts';
import { createPlaylist, deletePlaylist, updatePlaylist } from '../library/playlists.ts';
import { addRoot, browse, listFolders, listPlaces, listRoots, removeRoot } from '../library/roots.ts';
import type { AppDeps } from './app.ts';
import { HttpError, intParam, parseBody } from './errors.ts';

const admin = { config: { access: 'admin' as const } };
const PING_MS = 25_000;

type IdParams = { Params: { id: string } };

export function adminRoutes(app: FastifyInstance, deps: AppDeps): void {
  const { db, bus, scanner, pairing } = deps;

  const scanInBackground = (job: Promise<unknown>) => {
    job.catch((err) => app.log.error(err, 'Falló el escaneo'));
  };

  app.get('/api/admin/roots', admin, async () => listRoots(db));

  app.post('/api/admin/roots', admin, async (req, reply) => {
    const { path } = parseBody(AddRootRequestSchema, req.body);
    const root = addRoot(db, bus, path);
    deps.onRootsChanged?.();
    scanInBackground(scanner.scanScopes([{ rootId: root.id, relDir: '' }]));
    return reply.status(201).send(root);
  });

  app.delete<IdParams>('/api/admin/roots/:id', admin, async (req, reply) => {
    removeRoot(db, bus, intParam(req.params.id, 'id'));
    deps.onRootsChanged?.();
    return reply.status(204).send();
  });

  app.get<{ Querystring: { rootId?: string; path?: string } }>('/api/admin/browse', admin, async (req) =>
    browse(db, intParam(req.query.rootId, 'rootId'), req.query.path ?? ''),
  );

  app.get('/api/admin/fs/places', admin, async () => listPlaces());

  app.get<{ Querystring: { path?: string } }>('/api/admin/fs', admin, async (req) =>
    listFolders(req.query.path ?? ''),
  );

  app.post('/api/admin/scan', admin, async (_req, reply) => {
    scanInBackground(scanner.scanAll());
    return reply.status(202).send({ started: true });
  });

  app.get('/api/admin/issues', admin, async (): Promise<ScanIssue[]> => {
    const rows = db.prepare('SELECT path, error, detected_at FROM scan_issues ORDER BY path').all() as {
      path: string;
      error: string;
      detected_at: number;
    }[];
    return rows.map((r) => ({ path: r.path, error: r.error, detectedAt: r.detected_at }));
  });

  app.post('/api/admin/playlists', admin, async (req, reply) => {
    const body = parseBody(CreatePlaylistRequestSchema, req.body);
    return reply.status(201).send(createPlaylist(db, bus, body));
  });

  app.patch('/api/admin/tracks', admin, async (req, reply) => {
    editTracks(db, bus, parseBody(EditTracksRequestSchema, req.body));
    return reply.status(204).send();
  });

  app.put('/api/admin/artists/aliases', admin, async (req, reply) => {
    const { alias, artist } = parseBody(SetAliasRequestSchema, req.body);
    setAlias(db, bus, alias, artist);
    return reply.status(204).send();
  });

  // Imagen de un artista: elegir una portada de la biblioteca, importar una imagen o volver a la automática.
  app.addContentTypeParser(
    ['image/jpeg', 'image/png', 'image/webp'],
    { parseAs: 'buffer', bodyLimit: ARTIST_IMAGE_MAX_BYTES },
    (_req, body, done) => done(null, body),
  );
  type ArtistParams = { Params: { name: string } };
  app.put<ArtistParams>('/api/admin/artist-images/:name', admin, async (req, reply) => {
    const { coverId } = parseBody(SetArtistImageRequestSchema, req.body);
    setArtistImage(db, bus, req.params.name, coverId);
    return reply.status(204).send();
  });
  app.post<ArtistParams>(
    '/api/admin/artist-images/:name',
    { ...admin, bodyLimit: ARTIST_IMAGE_MAX_BYTES },
    async (req) => {
      if (!Buffer.isBuffer(req.body)) {
        throw new HttpError(415, 'bad_request', 'Mandá la imagen como JPG, PNG o WebP');
      }
      return { coverId: importArtistImage(db, bus, deps.config.coversDir, req.params.name, req.body) };
    },
  );
  app.delete<ArtistParams>('/api/admin/artist-images/:name', admin, async (req, reply) => {
    clearArtistImage(db, bus, req.params.name);
    return reply.status(204).send();
  });

  app.delete<{ Params: { alias: string } }>(
    '/api/admin/artists/aliases/:alias',
    admin,
    async (req, reply) => {
      removeAlias(db, bus, req.params.alias);
      return reply.status(204).send();
    },
  );

  app.get('/api/admin/library-edits', admin, async (): Promise<LibraryEditsFile> => exportEdits(db));

  app.post('/api/admin/library-edits', admin, async (req, reply) => {
    importEdits(db, bus, parseBody(LibraryEditsFileSchema, req.body));
    return reply.status(204).send();
  });

  app.post('/api/admin/plays', admin, async (req, reply) => {
    recordPlay(db, parseBody(PlayRequestSchema, req.body), 'web');
    return reply.status(204).send();
  });

  app.put<IdParams>('/api/admin/favorites/:id', admin, async (req, reply) => {
    setFavorite(db, bus, req.params.id, true);
    return reply.status(204).send();
  });

  app.delete<IdParams>('/api/admin/favorites/:id', admin, async (req, reply) => {
    setFavorite(db, bus, req.params.id, false);
    return reply.status(204).send();
  });

  app.patch<IdParams>('/api/admin/playlists/:id', admin, async (req) =>
    updatePlaylist(db, bus, req.params.id, parseBody(UpdatePlaylistRequestSchema, req.body)),
  );

  app.delete<IdParams>('/api/admin/playlists/:id', admin, async (req, reply) => {
    deletePlaylist(db, bus, req.params.id);
    return reply.status(204).send();
  });

  app.post('/api/admin/pairing-code', admin, async (): Promise<PairingCodeResponse> => {
    const urls = deps.lanUrls();
    if (urls.length === 0) throw new HttpError(409, 'conflict', 'La compu no está conectada a una red local');
    const { code, expiresAt } = pairing.createCode();
    const payload: QrPayload = QrPayloadSchema.parse({ v: 1, serverId: deps.serverId, urls, code });
    return { code, expiresAt, qrPayload: JSON.stringify(payload) };
  });

  app.get('/api/admin/devices', admin, async () => pairing.listDevices());

  app.delete<IdParams>('/api/admin/devices/:id', admin, async (req, reply) => {
    if (!pairing.revokeDevice(req.params.id))
      throw new HttpError(404, 'not_found', 'Dispositivo inexistente');
    return reply.status(204).send();
  });

  app.get('/api/admin/events', admin, (req, reply) => {
    reply.hijack();
    const res = reply.raw;
    res.writeHead(200, {
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-cache',
      connection: 'keep-alive',
    });
    const send = <K extends keyof BusEvents>(event: K, data: BusEvents[K]) =>
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    const onScan = (s: BusEvents['scan']) => send('scan', s);
    const onRevision = (r: BusEvents['revision']) => send('revision', r);
    const onDownload = (d: BusEvents['download']) => send('download', d);

    send('scan', scanner.status());
    send('revision', { revision: getRevision(db) });
    bus.on('scan', onScan);
    bus.on('revision', onRevision);
    bus.on('download', onDownload);
    const ping = setInterval(() => res.write(': ping\n\n'), PING_MS);

    req.raw.on('close', () => {
      clearInterval(ping);
      bus.off('scan', onScan);
      bus.off('revision', onRevision);
      bus.off('download', onDownload);
    });
  });
}
