import Fastify, { type FastifyBaseLogger, type FastifyInstance, LogController } from 'fastify';
import type { Logger } from 'pino';
import type { Db } from '../db/client.ts';
import type { Config } from '../platform/config.ts';
import { registerErrorHandling } from './errors.ts';
import { healthRoutes } from './routes/health.ts';

export type ServerDeps = { db: Db; config: Config; logger: Logger };

const BODY_LIMIT_BYTES = 10 * 1024 * 1024;

export function buildServer({ db, logger }: ServerDeps): FastifyInstance {
  const app = Fastify({
    loggerInstance: logger as FastifyBaseLogger,
    bodyLimit: BODY_LIMIT_BYTES,
    // Fastify logs raw URLs by default, and a caller may put an identifier in one.
    logController: new LogController({ disableRequestLogging: true }),
  });

  app.addHook('onResponse', async (request, reply) => {
    request.log.info(
      {
        method: request.method,
        route: request.routeOptions.url ?? 'unmatched',
        status: reply.statusCode,
        durationMs: Math.round(reply.elapsedTime),
      },
      'request',
    );
  });

  registerErrorHandling(app);
  healthRoutes(app, db);
  return app;
}
