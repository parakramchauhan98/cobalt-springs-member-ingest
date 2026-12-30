import type { FastifyInstance } from 'fastify';
import type { Db } from '../../db/client.ts';
import { isDatabaseReady } from '../../db/health.ts';

export function healthRoutes(app: FastifyInstance, db: Db): void {
  // Liveness only says the process answers. If it needed the database, an
  // outage there would make the host restart healthy containers.
  app.get('/healthz', async () => ({ status: 'ok' }));

  app.get('/readyz', async (request, reply) => {
    const ready = await isDatabaseReady(db, (err) => request.log.warn({ err }, 'not ready'));
    return reply.status(ready ? 200 : 503).send({ status: ready ? 'ready' : 'not_ready' });
  });
}
