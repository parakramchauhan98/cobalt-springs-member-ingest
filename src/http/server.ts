import Fastify, {
  type FastifyBaseLogger,
  type FastifyInstance,
  type FastifyReply,
  LogController,
} from 'fastify';
import type { Logger } from 'pino';
import type { Db } from '../db/client.ts';
import { authenticate } from './auth.ts';
import { registerErrorHandling } from './errors.ts';
import { RequestMetrics } from './metrics.ts';
import { adminPageRoute, adminRoutes, metricsRoute } from './routes/admin.ts';
import { careManagerRoutes } from './routes/care-managers.ts';
import { healthRoutes } from './routes/health.ts';
import { memberRoutes } from './routes/members.ts';
import { type TodayConfig, todayRoutes } from './routes/today.ts';

export type ServerDeps = { db: Db; config: TodayConfig; logger: Logger };

/** For ordinary requests. Uploads set their own limit. */
const BODY_LIMIT_BYTES = 64 * 1024;

/** Responses hold patient data, so nothing between us and the caller may keep them. */
const PRIVATE_HEADERS = {
  'cache-control': 'no-store',
  'strict-transport-security': 'max-age=31536000',
  'x-content-type-options': 'nosniff',
};

const UNREADABLE = {
  error: { code: 'invalid_request', message: 'The request could not be read.' },
};

export function buildServer({ db, config, logger }: ServerDeps): FastifyInstance {
  const app = Fastify({
    loggerInstance: logger as FastifyBaseLogger,
    bodyLimit: BODY_LIMIT_BYTES,
    // Fastify logs raw URLs by default, and a caller may put an identifier in one.
    logController: new LogController({ disableRequestLogging: true }),
    // Malformed URLs fail before any hook runs, and the default reply quotes them.
    frameworkErrors: (_error, _request, reply: FastifyReply) => {
      reply.status(400).headers(PRIVATE_HEADERS).send(UNREADABLE);
    },
  });
  app.decorateRequest('caller', null);
  const metrics = new RequestMetrics();

  app.addHook('onRequest', async (_request, reply) => {
    reply.headers(PRIVATE_HEADERS);
  });
  // One line per request, with who asked and which route, but never the raw URL.
  app.addHook('onResponse', async (request, reply) => {
    const route = request.routeOptions.url ?? 'unmatched';
    metrics.observe(request.method, route, reply.statusCode, reply.elapsedTime);
    request.log.info(
      {
        method: request.method,
        route,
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
      careManagerRoutes(api, db, config);
      todayRoutes(api, db, config);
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
  app.register(async (scrape) => {
    scrape.addHook('onRequest', authenticate(db, 'bearer', 'admin'));
    metricsRoute(scrape, db, metrics);
  });
  app.register(async (page) => {
    page.addHook('onRequest', authenticate(db, 'basic', 'admin'));
    adminPageRoute(page, db);
  });
  return app;
}
