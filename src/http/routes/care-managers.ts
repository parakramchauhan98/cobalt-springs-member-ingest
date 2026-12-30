import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { Db } from '../../db/client.ts';
import {
  getLatestFinishedStatus,
  getPriorityList,
  getPublishedRun,
  listCareManagers,
} from '../../db/queries.ts';
import { slug } from '../../domain/normalise.ts';
import { staleReason } from '../../domain/policies/freshness.ts';
import { callerOf } from '../auth.ts';
import { HttpError, parseInput } from '../errors.ts';
import { presentCall } from '../present.ts';

const Params = z.strictObject({ careManager: z.string().trim().min(1).max(100) });
const Paging = z.strictObject({
  limit: z.coerce.number().int().min(1).max(100).default(20),
  afterRank: z.coerce.number().int().min(0).max(2_147_483_647).default(0),
});

export function careManagerRoutes(app: FastifyInstance, db: Db, staleAfterHours: number): void {
  app.get('/care-managers', async (request) => ({
    items: await listCareManagers(db, callerOf(request).tenantId),
  }));

  // Accepts the key ("engstrom-k") or the name ("Engström K.").
  app.get('/care-managers/:careManager/priority-list', async (request) => {
    const { tenantId } = callerOf(request);
    const careManagerKey = slug(parseInput(Params, request.params).careManager);
    const { limit, afterRank } = parseInput(Paging, request.query);

    const run = await getPublishedRun(db, tenantId);
    // An empty list would read as "nobody to call", so say that there is none yet.
    if (!run?.finishedAt) {
      throw new HttpError(503, 'list_not_ready', 'No call list has been published yet.');
    }
    const { items, nextAfterRank } = await getPriorityList(db, tenantId, run.id, careManagerKey, {
      afterRank,
      limit,
    });
    const stale = staleReason({
      publishedAt: run.finishedAt,
      latestFinishedStatus: (await getLatestFinishedStatus(db, tenantId)) ?? 'published',
      now: new Date(),
      staleAfterHours,
    });
    return {
      careManager: careManagerKey,
      list: {
        runId: run.id,
        snapshotDate: run.snapshotDate,
        publishedAt: run.finishedAt,
        stale: stale !== null,
        staleReason: stale,
      },
      items: items.map(presentCall),
      nextAfterRank,
    };
  });
}
