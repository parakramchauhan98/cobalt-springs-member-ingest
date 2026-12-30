import type { FastifyInstance } from 'fastify';
import type { Logger } from 'pino';
import { z } from 'zod';
import type { Db } from '../../db/client.ts';
import {
  getLatestFinishedStatus,
  getMergeReviews,
  getPublishedRun,
  getRecentRuns,
  getRejects,
} from '../../db/queries.ts';
import { BUNDLED_EXPORT, exportIn } from '../../ingest/files.ts';
import { runIngest } from '../../ingest/run.ts';
import { renderAdminPage } from '../admin-page.ts';
import { callerOf } from '../auth.ts';
import { HttpError, parseInput } from '../errors.ts';
import { type RequestMetrics, renderIngestMetrics } from '../metrics.ts';
import { presentRun } from '../present.ts';

/** Fits 26,000 members at the vendor's 25 a page, with room to spare. */
const UPLOAD_LIMIT_BYTES = 25 * 1024 * 1024;

/**
 * One source for now. Vendor IDs are only unique within a source, so a second
 * one needs the source added to the record and link keys first.
 */
const Upload = z.strictObject({
  source: z.literal('orchard').default('orchard'),
  memberPages: z.array(z.unknown()).min(1).max(10_000),
  claims: z.unknown().optional(),
});
const Bundled = z.strictObject({ bundled: z.literal(true) });
const IngestRequest = z.union([Bundled, Upload]);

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
  // Stops uploads piling up in memory. The database lock still orders runs from
  // other processes, such as the nightly job.
  const running = new Set<string>();

  function load(tenantId: string, body: z.infer<typeof IngestRequest>) {
    const from = 'bundled' in body ? exportIn(BUNDLED_EXPORT) : body;
    return runIngest({ db, logger }, tenantId, from);
  }

  app.get('/admin/status', async (request) => loadStatus(db, callerOf(request).tenantId));

  app.get('/admin/merge-reviews', async (request) => ({
    items: await getMergeReviews(db, callerOf(request).tenantId, 100),
  }));

  // {"bundled": true} loads the export shipped with the service. Safe to repeat.
  app.post('/admin/ingest-runs', { bodyLimit: UPLOAD_LIMIT_BYTES }, async (request, reply) => {
    const { tenantId } = callerOf(request);
    const body = parseInput(IngestRequest, request.body);
    if (running.has(tenantId)) {
      throw new HttpError(409, 'ingest_running', 'An ingest is already running. Try again soon.');
    }
    running.add(tenantId);
    const result = await load(tenantId, body).finally(() => running.delete(tenantId));
    if (result.status === 'published') return reply.status(201).send(result);
    return reply.status(result.failureCode === 'internal_error' ? 500 : 422).send(result);
  });
}

export function metricsRoute(app: FastifyInstance, db: Db, metrics: RequestMetrics): void {
  app.get('/metrics', async (request, reply) => {
    const { tenantId } = callerOf(request);
    const [published, latest, rejects] = await Promise.all([
      getPublishedRun(db, tenantId),
      getLatestFinishedStatus(db, tenantId),
      getRejects(db, tenantId, 1),
    ]);
    const lines = [...metrics.render(), ...renderIngestMetrics(published, latest, rejects.total)];
    return reply.type('text/plain; version=0.0.4; charset=utf-8').send(`${lines.join('\n')}\n`);
  });
}

export function adminPageRoute(app: FastifyInstance, db: Db): void {
  app.get('/admin', async (request, reply) => {
    const status = await loadStatus(db, callerOf(request).tenantId);
    return reply
      .type('text/html; charset=utf-8')
      .header(
        'content-security-policy',
        "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'",
      )
      .send(renderAdminPage(status));
  });
}
