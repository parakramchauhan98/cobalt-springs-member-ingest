import type { Db } from '../db/client.ts';
import { getLatestFinishedStatus, getPublishedRun } from '../db/queries.ts';
import { staleReason } from '../domain/policies/freshness.ts';
import { HttpError } from './errors.ts';

export type StaleLimits = { STALE_AFTER_HOURS: number; STALE_SNAPSHOT_DAYS: number };

/** The run whose results are being served, and whether they can be trusted as current. */
export async function loadPublishedList(db: Db, tenantId: string, limits: StaleLimits) {
  const run = await getPublishedRun(db, tenantId);
  // An empty list would read as "nobody to call", so say that there is none yet.
  if (!run?.finishedAt || !run.snapshotDate) {
    throw new HttpError(503, 'list_not_ready', 'No call list has been published yet.');
  }
  const stale = staleReason({
    publishedAt: run.finishedAt,
    latestFinishedStatus: (await getLatestFinishedStatus(db, tenantId)) ?? 'published',
    now: new Date(),
    staleAfterHours: limits.STALE_AFTER_HOURS,
    snapshotDate: run.snapshotDate,
    staleSnapshotDays: limits.STALE_SNAPSHOT_DAYS,
  });
  return {
    runId: run.id,
    snapshotDate: run.snapshotDate,
    publishedAt: run.finishedAt,
    stale: stale !== null,
    staleReason: stale,
  };
}
