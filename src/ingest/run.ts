import { randomUUID } from 'node:crypto';
import type { Logger } from 'pino';
import type { Db, Tx } from '../db/client.ts';
import {
  closeAbandonedRuns,
  failRun,
  loadGoldenIds,
  loadRawRows,
  loadRefusedUpdates,
  lockTenant,
  publishRun,
  type RunStats,
  replaceGoldenRecords,
  saveRawRows,
  saveRejects,
  startRun,
} from '../db/ingest-store.ts';
import { buildCallLists, buildGoldenRecords } from '../domain/golden.ts';
import { assignGoldenIds } from './identity.ts';
import {
  checkClaims,
  checkPages,
  checkRejects,
  ExportError,
  parseClaim,
  parseMember,
  type RejectedRow,
  type Row,
  type ValidRow,
} from './parse.ts';

export type ExportInput = { source: string; memberPages: readonly unknown[]; claims?: unknown };
/** With `read`, loading the files happens inside the run, so a failure there is recorded. */
export type ExportSource = ExportInput | { source: string; read: () => Promise<ExportInput> };
export type IngestDeps = { db: Db; logger: Logger; now?: () => Date };
export type IngestResult =
  | { status: 'published'; runId: string; snapshotDate: string; stats: RunStats }
  | { status: 'failed'; runId: string; failureCode: string };

/**
 * Loads one export and publishes the new call lists, all in one transaction.
 * If anything fails, readers keep the previous result and the run records why.
 */
export async function runIngest(
  { db, logger, now = () => new Date() }: IngestDeps,
  tenantId: string,
  from: ExportSource,
): Promise<IngestResult> {
  const runId = randomUUID();
  const log = logger.child({ runId, tenantId, source: from.source });
  await startRun(db, { id: runId, tenantId, source: from.source, startedAt: now() });
  log.info('ingest started');

  try {
    const input = 'read' in from ? await from.read() : from;
    const result = await db.transaction((tx) =>
      ingestInTransaction(tx, tenantId, runId, input, now),
    );
    log.info({ snapshotDate: result.snapshotDate, ...result.stats }, 'ingest published');
    return result;
  } catch (error) {
    const failureCode = error instanceof ExportError ? error.code : 'internal_error';
    log.error({ err: error, failureCode }, 'ingest failed');
    // If the database is what failed, this fails too. The run is then closed as
    // abandoned later, and the list turns stale in the meantime.
    await failRun(db, tenantId, runId, failureCode, now()).catch((err: unknown) =>
      log.error({ err }, 'could not record the failure'),
    );
    return { status: 'failed', runId, failureCode };
  }
}

async function ingestInTransaction(
  tx: Tx,
  tenantId: string,
  runId: string,
  input: ExportInput,
  now: () => Date,
): Promise<Extract<IngestResult, { status: 'published' }>> {
  const pages = checkPages(input.memberPages, now());
  const snapshotDate = pages[0]?.snapshot_date as string;
  const memberRows = split(
    pages.flatMap((page) =>
      page.data.map((row, i) =>
        parseMember(row, snapshotDate, `members page ${page.page} row ${i + 1}`),
      ),
    ),
  );
  const claimRows = split(
    (input.claims === undefined ? [] : checkClaims(input.claims)).map((row, i) =>
      parseClaim(row, `claims row ${i + 1}`),
    ),
  );

  checkRejects(memberRows.valid.length + memberRows.rejected.length, memberRows.rejected.length);

  await lockTenant(tx, tenantId);
  await closeAbandonedRuns(tx, tenantId, now());
  const scope = { source: input.source, runId, snapshotDate };
  const newMembers = await saveRawRows(
    tx,
    tenantId,
    { ...scope, kind: 'member' },
    memberRows.valid,
  );
  const newClaims = await saveRawRows(tx, tenantId, { ...scope, kind: 'claim' }, claimRows.valid);
  await saveRejects(tx, tenantId, scope, [...memberRows.rejected, ...claimRows.rejected]);

  // Rebuild from everything ever received, so neither replays nor late files can
  // skew the result, and a rule change applies to old data too.
  const versions = split(
    (await loadRawRows(tx, tenantId, 'member')).map((r) =>
      parseMember(r.payload, r.observedOn, ''),
    ),
  ).valid.map((r) => r.value);
  const claims = split(
    (await loadRawRows(tx, tenantId, 'claim')).map((r) => parseClaim(r.payload, '')),
  ).valid.map((r) => r.value);

  const golden = buildGoldenRecords(versions, claims, await loadRefusedUpdates(tx, tenantId));
  const people = assignGoldenIds(golden.people, await loadGoldenIds(tx, tenantId), randomUUID);
  const lists = buildCallLists(people);
  await replaceGoldenRecords(tx, tenantId, people, golden.reviews);

  const stats: RunStats = {
    members: counts(memberRows, newMembers),
    claims: { ...counts(claimRows, newClaims), unmatched: golden.unmatchedClaims },
    people: people.length,
    mergedRecords: people.reduce((sum, p) => sum + p.mbrIds.length - 1, 0),
    openReviews: golden.reviews.length,
    callable: lists.length,
    excluded: countBy(people.flatMap((p) => p.exclusion ?? [])),
    gapsClosedByClaims: people.reduce((sum, p) => sum + p.provenance.gapsClosedByClaim.length, 0),
  };
  // A late file can be older than data already held, so report the newest date used.
  const newest =
    versions
      .map((v) => v.observedOn)
      .sort()
      .at(-1) ?? snapshotDate;
  const run = { id: runId, snapshotDate: newest, finishedAt: now(), stats };
  await publishRun(tx, tenantId, run, lists);
  return { status: 'published', runId, snapshotDate: newest, stats };
}

type Rows<T> = { valid: ValidRow<T>[]; rejected: RejectedRow[] };

function split<T>(rows: Row<T>[]): Rows<T> {
  return {
    valid: rows.filter((r): r is ValidRow<T> => r.ok),
    rejected: rows.filter((r): r is RejectedRow => !r.ok),
  };
}

function counts(rows: Rows<unknown>, added: number) {
  return {
    received: rows.valid.length + rows.rejected.length,
    new: added,
    replayed: rows.valid.length - added,
    rejected: rows.rejected.length,
  };
}

function countBy(values: string[]): Record<string, number> {
  const result: Record<string, number> = {};
  for (const value of values.sort()) result[value] = (result[value] ?? 0) + 1;
  return result;
}
