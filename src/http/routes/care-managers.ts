import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { Db } from '../../db/client.ts';
import { getPriorityList, listCareManagers } from '../../db/queries.ts';
import { slug } from '../../domain/normalise.ts';
import { callerOf } from '../auth.ts';
import { parseInput, safeText } from '../errors.ts';
import { presentCall } from '../present.ts';
import { loadPublishedList, type StaleLimits } from '../published-list.ts';

/** Accepts the key ("engstrom-k") or the name ("Engström K."). */
export const CareManagerParams = z.strictObject({ careManager: safeText(100) });
const Paging = z.strictObject({
  limit: z.coerce.number().int().min(1).max(100).default(20),
  afterRank: z.coerce.number().int().min(0).max(2_147_483_647).default(0),
});

export function careManagerRoutes(app: FastifyInstance, db: Db, limits: StaleLimits): void {
  app.get('/care-managers', async (request) => ({
    items: await listCareManagers(db, callerOf(request).tenantId),
  }));

  app.get('/care-managers/:careManager/priority-list', async (request) => {
    const { tenantId } = callerOf(request);
    const careManager = slug(parseInput(CareManagerParams, request.params).careManager);
    const paging = parseInput(Paging, request.query);
    const list = await loadPublishedList(db, tenantId, limits);
    const { items, nextAfterRank } = await getPriorityList(
      db,
      tenantId,
      list.runId,
      careManager,
      paging,
    );
    return { careManager, list, items: items.map(presentCall), nextAfterRank };
  });
}
