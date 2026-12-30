import type { FastifyInstance } from 'fastify';
import type { Logger } from 'pino';
import { z } from 'zod';
import type { Db } from '../../db/client.ts';
import { getMergeReviews, getPublishedRun, getRecentRuns, getRejects } from '../../db/queries.ts';
import { BUNDLED_EXPORT, readExport } from '../../ingest/files.ts';
import { runIngest } from '../../ingest/run.ts';
import { renderAdminPage } from '../admin-page.ts';
import { callerOf } from '../auth.ts';
import { parseInput } from '../errors.ts';
import { presentRun } from '../present.ts';

const Upload = z.strictObject({
  source: z
    .string()
    .regex(/^[a-z0-9-]{1,40}$/)
    .default('orchard'),
  memberPages: z.array(z.unknown()).min(1).max(1000),
  claims: z.unknown().optional(),
});

async function loadStatus(db: Db, tenantId: string) {
  const [published, runs, rejects] = await Promise.all([
    getPublishedRun(db, tenantId),
    getRecentRuns(db, tenantId, 10),
    getRejects(db, tenantId, 20),
  ]);
  return {
    published: published && presentRun(published),
    lastRun: runs[0] ? presentRun(runs[0]) : null,
    recentRuns: runs.map(presentRun),
    rejects,
  };
}
export type AdminStatus = Awaited<ReturnType<typeof loadStatus>>;

export function adminRoutes(app: FastifyInstance, db: Db, logger: Logger): void {
  app.get('/admin/status', async (request) => loadStatus(db, callerOf(request).tenantId));

  app.get('/admin/merge-reviews', async (request) => ({
    items: await getMergeReviews(db, callerOf(request).tenantId, 100),
  }));

  // With no body, loads the bundled Orchard export. Safe to repeat.
  app.post('/admin/ingest-runs', async (request, reply) => {
    const { tenantId } = callerOf(request);
    const input = request.body
      ? parseInput(Upload, request.body)
      : await readExport('orchard', BUNDLED_EXPORT);
    const result = await runIngest({ db, logger }, tenantId, input);
    if (result.status === 'published') return reply.status(201).send(result);
    return reply.status(result.failureCode === 'internal_error' ? 500 : 422).send(result);
  });
}

export function adminPageRoute(app: FastifyInstance, db: Db): void {
  app.get('/admin', async (request, reply) => {
    const status = await loadStatus(db, callerOf(request).tenantId);
    return reply
      .type('text/html; charset=utf-8')
      .header('content-security-policy', "default-src 'none'; style-src 'unsafe-inline'")
      .send(renderAdminPage(status));
  });
}
