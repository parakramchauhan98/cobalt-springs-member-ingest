import type { FastifyInstance } from 'fastify';
import type { Db } from '../../db/client.ts';
import { isDatabaseReady } from '../../db/health.ts';
import { HOME_PAGE, STATIC_PAGE_POLICY } from '../home-page.ts';

/** Everything that works without a key. None of it holds tenant data. */
export function publicRoutes(app: FastifyInstance, db: Db): void {
  app.get('/', async (_request, reply) =>
    reply
      .type('text/html; charset=utf-8')
      .header('content-security-policy', STATIC_PAGE_POLICY)
      .send(HOME_PAGE),
  );

  // Liveness only says the process answers. If it needed the database, an
  // outage there would make the host restart healthy containers.
  app.get('/healthz', async () => ({ status: 'ok' }));

  app.get('/readyz', async (request, reply) => {
    const ready = await isDatabaseReady(db, (err) => request.log.warn({ err }, 'not ready'));
    return reply.status(ready ? 200 : 503).send({ status: ready ? 'ready' : 'not_ready' });
  });
}
