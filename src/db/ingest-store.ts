import { not } from '@prisma/orm-postgres/orm-client';
import type { RankedPerson, RefusedUpdate } from '../domain/golden.ts';
import { careManagerKey } from '../domain/golden.ts';
import { nameKey } from '../domain/normalise.ts';
import type { ReviewPair } from '../domain/policies/matching.ts';
import type { IdentifiedPerson } from '../ingest/identity.ts';
import type { RejectedRow, ValidRow } from '../ingest/parse.ts';
import type { Db, Tx } from './client.ts';

/** Postgres allows 65,535 parameters per statement, so large inserts are split. */
const BATCH = 1000;
const LISTS_KEPT = 7;

export type RunStats = {
  members: RowCounts;
  claims: RowCounts & { unmatched: number };
  people: number;
  mergedRecords: number;
  openReviews: number;
  callable: number;
  excluded: Record<string, number>;
  gapsClosedByClaims: number;
};
export type RowCounts = { received: number; new: number; replayed: number; rejected: number };

export async function startRun(
  db: Db,
  run: { id: string; tenantId: string; source: string; startedAt: Date },
): Promise<void> {
  await db.orm.public.IngestRun.create({ ...run, status: 'running', stats: {} });
}

export async function failRun(
  db: Db,
  tenantId: string,
  runId: string,
  failureCode: string,
  finishedAt: Date,
): Promise<void> {
  await db.orm.public.IngestRun.where({ tenantId, id: runId }).updateAndCount({
    status: 'failed',
    failureCode,
    finishedAt,
  });
}

/** A run still going after this long has crashed. Real ones take seconds. */
export const ABANDONED_AFTER_MS = 60 * 60 * 1000;

/** Closes runs whose process died before it could record a result. */
export async function closeAbandonedRuns(tx: Tx, tenantId: string, now: Date): Promise<void> {
  await tx.orm.public.IngestRun.where({ tenantId, status: 'running' })
    .where((r) => r.startedAt.lt(new Date(now.getTime() - ABANDONED_AFTER_MS)))
    .updateAndCount({ status: 'failed', failureCode: 'abandoned', finishedAt: now });
}

/** Makes ingests for one tenant wait for each other. Held until the transaction ends. */
export async function lockTenant(tx: Tx, tenantId: string): Promise<void> {
  const tenant = await tx.orm.public.Tenant.where({ id: tenantId }).forUpdate().first();
  if (!tenant) throw new Error('Unknown tenant');
}

/** Returns how many rows were new. The unique constraint skips the rest. */
export async function saveRawRows(
  tx: Tx,
  tenantId: string,
  scope: { source: string; kind: 'member' | 'claim'; runId: string },
  rows: readonly ValidRow<unknown>[],
): Promise<number> {
  let added = 0;
  for (const batch of batches(rows)) {
    added += await tx.orm.public.RawRecord.createAndCount(
      batch.map((row) => ({
        tenantId,
        source: scope.source,
        kind: scope.kind,
        recordKey: row.recordKey,
        observedOn: row.observedOn,
        contentHash: row.hash,
        payload: row.payload as never,
        firstRunId: scope.runId,
      })),
      { onConflict: 'skip' },
    );
  }
  return added;
}

export async function saveRejects(
  tx: Tx,
  tenantId: string,
  scope: { source: string; runId: string; snapshotDate: string },
  rows: readonly RejectedRow[],
): Promise<void> {
  for (const batch of batches(rows)) {
    await tx.orm.public.Reject.createAndCount(
      batch.map((row) => ({
        tenantId,
        source: scope.source,
        kind: row.kind,
        locator: row.locator,
        reason: row.reason,
        mbrId: row.mbrId,
        observedOn: scope.snapshotDate,
        contentHash: row.hash,
        payload: row.payload as never,
        firstRunId: scope.runId,
      })),
      { onConflict: 'skip' },
    );
  }
}

export async function loadRawRows(tx: Tx, tenantId: string, kind: 'member' | 'claim') {
  return tx.orm.public.RawRecord.where({ tenantId, kind }).select('payload', 'observedOn').all();
}

export async function loadRefusedUpdates(tx: Tx, tenantId: string): Promise<RefusedUpdate[]> {
  const rows = await tx.orm.public.Reject.where({ tenantId, kind: 'member' })
    .select('mbrId', 'observedOn')
    .all();
  return rows.flatMap(({ mbrId, observedOn }) =>
    mbrId && observedOn ? [{ mbrId, observedOn }] : [],
  );
}

export async function loadGoldenIds(tx: Tx, tenantId: string): Promise<Map<string, string>> {
  const links = await tx.orm.public.MemberLink.where({ tenantId })
    .select('mbrId', 'goldenId')
    .all();
  return new Map(links.map((l) => [l.mbrId, l.goldenId]));
}

/** Replaces the tenant's golden records. Readers see the old ones until commit. */
export async function replaceGoldenRecords(
  tx: Tx,
  tenantId: string,
  people: readonly IdentifiedPerson[],
  reviews: readonly ReviewPair[],
): Promise<void> {
  await tx.orm.public.MemberLink.where({ tenantId }).deleteAndCount();
  await tx.orm.public.MergeReview.where({ tenantId }).deleteAndCount();
  await tx.orm.public.GoldenMember.where({ tenantId }).deleteAndCount();

  for (const batch of batches(people)) {
    await tx.orm.public.GoldenMember.createAndCount(
      batch.map(({ mbrIds: _mbrIds, provenance, lastContactAt, ...person }) => ({
        ...person,
        tenantId,
        lastNameKey: nameKey(person.lastName),
        careManagerKey: careManagerKey(person.careManager),
        lastContactAt: lastContactAt ? new Date(lastContactAt) : null,
        provenance: provenance as never,
      })),
    );
  }
  const links = people.flatMap((p) =>
    p.mbrIds.map((mbrId) => ({ tenantId, mbrId, goldenId: p.goldenId })),
  );
  for (const batch of batches(links)) await tx.orm.public.MemberLink.createAndCount(batch);
  for (const batch of batches(reviews)) {
    await tx.orm.public.MergeReview.createAndCount(batch.map((r) => ({ ...r, tenantId })));
  }
}

/** Writes the ranked lists and switches readers to them, in the caller's transaction. */
export async function publishRun(
  tx: Tx,
  tenantId: string,
  run: { id: string; snapshotDate: string; finishedAt: Date; stats: RunStats },
  lists: readonly RankedPerson<IdentifiedPerson>[],
): Promise<void> {
  for (const batch of batches(lists)) {
    await tx.orm.public.CallListEntry.createAndCount(
      batch.map((entry) => ({
        tenantId,
        runId: run.id,
        careManagerKey: entry.careManagerKey,
        rank: entry.rank,
        goldenId: entry.person.goldenId,
        reasons: entry.reasons,
      })),
    );
  }
  await tx.orm.public.IngestRun.where({ tenantId, id: run.id }).updateAndCount({
    status: 'published',
    snapshotDate: run.snapshotDate,
    finishedAt: run.finishedAt,
    stats: run.stats as never,
  });
  await tx.orm.public.Tenant.where({ id: tenantId }).updateAndCount({ publishedRunId: run.id });

  const recent = await tx.orm.public.IngestRun.where({ tenantId, status: 'published' })
    .orderBy([(r) => r.startedAt.desc(), (r) => r.id.desc()])
    .limit(LISTS_KEPT)
    .select('id')
    .all();
  // The run being published may have started before others that already finished.
  const keep = [...new Set([run.id, ...recent.map((r) => r.id)])];
  await tx.orm.public.CallListEntry.where({ tenantId })
    .where((e) => not(e.runId.in(keep)))
    .deleteAndCount();
}

function* batches<T>(items: readonly T[]): Generator<T[]> {
  for (let i = 0; i < items.length; i += BATCH) yield items.slice(i, i + BATCH);
}
