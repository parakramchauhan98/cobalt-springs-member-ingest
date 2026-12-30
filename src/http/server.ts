import Fastify, { type FastifyBaseLogger, type FastifyInstance, LogController } from 'fastify';
import type { Logger } from 'pino';
import type { Db } from '../db/client.ts';
import type { Config } from '../platform/config.ts';
import { authenticate } from './auth.ts';
import { registerErrorHandling } from './errors.ts';
import { adminPageRoute, adminRoutes } from './routes/admin.ts';
import { careManagerRoutes } from './routes/care-managers.ts';
import { healthRoutes } from './routes/health.ts';
import { memberRoutes } from './routes/members.ts';

export type ServerDeps = { db: Db; config: Pick<Config, 'STALE_AFTER_HOURS'>; logger: Logger };

const BODY_LIMIT_BYTES = 10 * 1024 * 1024;

export function buildServer({ db, config, logger }: ServerDeps): FastifyInstance {
  const app = Fastify({
    loggerInstance: logger as FastifyBaseLogger,
    bodyLimit: BODY_LIMIT_BYTES,
    // Fastify logs raw URLs by default, and a caller may put an identifier in one.
    logController: new LogController({ disableRequestLogging: true }),
  });
  app.decorateRequest('caller', null);

  app.addHook('onRequest', async (_request, reply) => {
    // Responses hold patient data, so nothing between us and the caller may keep them.
    reply.headers({ 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
  });
  // One line per request, with who asked and which route, but never the raw URL.
  app.addHook('onResponse', async (request, reply) => {
    request.log.info(
      {
        method: request.method,
        route: request.routeOptions.url ?? 'unmatched',
        status: reply.statusCode,
        durationMs: Math.round(reply.elapsedTime),
        tenantId: request.caller?.tenantId,
        role: request.caller?.role,
      },
      'request',
    );
  });

  registerErrorHandling(app);
  healthRoutes(app, db);

  app.register(
    async (api) => {
      api.addHook('onRequest', authenticate(db, 'bearer'));
      memberRoutes(api, db);
      careManagerRoutes(api, db, config.STALE_AFTER_HOURS);
    },
    { prefix: '/v1' },
  );
  app.register(
    async (admin) => {
      admin.addHook('onRequest', authenticate(db, 'bearer', 'admin'));
      adminRoutes(admin, db, logger);
    },
    { prefix: '/v1' },
  );
  app.register(async (page) => {
    page.addHook('onRequest', authenticate(db, 'basic', 'admin'));
    adminPageRoute(page, db);
  });
  return app;
}
