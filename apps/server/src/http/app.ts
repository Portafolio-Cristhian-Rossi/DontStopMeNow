import type { DatabaseSync } from 'node:sqlite';
import Fastify, { type FastifyInstance } from 'fastify';
import type { Config } from '../config.ts';
import { downloadRoutes, type Downloads } from '../downloads/routes.ts';
import type { EventBus } from '../events.ts';
import type { Pairing } from '../pairing/pairing.ts';
import type { Scanner } from '../scan/scanner.ts';
import { updateRoutes } from '../update/routes.ts';
import type { Updater } from '../update/updater.ts';
import { adminRoutes } from './adminRoutes.ts';
import { authHook } from './auth.ts';
import { deviceRoutes } from './deviceRoutes.ts';
import { errorHandler } from './errors.ts';
import { registerStatic } from './static.ts';

export interface AppDeps {
  db: DatabaseSync;
  bus: EventBus;
  scanner: Scanner;
  pairing: Pairing;
  config: Config;
  serverId: string;
  serverName: string;
  lanUrls: () => string[];
  onRootsChanged?: () => void;
  /** Descargas desde YouTube; opcional para que los tests que no las usan no tengan que armarlas. */
  downloads?: Downloads;
  /** Actualización del programa desde las Releases de GitHub; opcional por lo mismo. */
  update?: Updater;
}

export function buildApp(
  deps: AppDeps,
  opts: { logger?: boolean | { level: string; file?: string } } = {},
): FastifyInstance {
  const app = Fastify({
    logger: opts.logger ?? false,
    trustProxy: false,
    // Las conexiones SSE no quedan nunca ociosas; sin esto app.close() esperaría para siempre.
    forceCloseConnections: true,
  });
  app.setErrorHandler(errorHandler);
  app.addHook('onRequest', authHook(deps.pairing));
  deviceRoutes(app, deps);
  adminRoutes(app, deps);
  if (deps.downloads) downloadRoutes(app, deps, deps.downloads);
  if (deps.update) updateRoutes(app, deps.update);
  registerStatic(app, deps.config.webDir);
  return app;
}
