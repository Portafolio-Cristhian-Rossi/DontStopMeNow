import { ApplyUpdateRequestSchema, type UpdateStatus } from '@dsmn/shared';
import type { FastifyInstance } from 'fastify';
import { HttpError, parseBody } from '../http/errors.ts';
import { UpdateConflict, type Updater } from './updater.ts';

const admin = { config: { access: 'admin' as const } };

export function updateRoutes(app: FastifyInstance, updater: Updater): void {
  app.get('/api/admin/update', admin, async (): Promise<UpdateStatus> => updater.status());

  app.post('/api/admin/update/check', admin, async (): Promise<UpdateStatus> => updater.check());

  // Pide la versión en un cuerpo JSON: un formulario de otra página no puede mandarlo sin pasar por CORS.
  app.post('/api/admin/update/apply', admin, async (req, reply) => {
    const { version } = parseBody(ApplyUpdateRequestSchema, req.body);
    try {
      updater.apply(version);
    } catch (err) {
      if (err instanceof UpdateConflict) throw new HttpError(409, 'conflict', err.message);
      throw err;
    }
    return reply.status(202).send(updater.status());
  });
}
