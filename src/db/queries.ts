import { or } from '@prisma/orm-postgres/orm-client';
import type { Db } from './client.ts';
import { ABANDONED_AFTER_MS, type RunStats } from './ingest-store.ts';

/** Every query takes the tenant first and filters on it. */

export type Role = 'read' | 'admin';

export async function findApiKey(
  db: Db,
  keyHash: string,
): Promise<{ tenantId: string; role: Role } | null> {
  const key = await db.orm.public.ApiKey.where({ keyHash }).select('tenantId', 'role').first();
  return key && { tenantId: key.tenantId, role: key.role === 'admin' ? 'admin' : 'read' };
}

export async function getMember(db: Db, tenantId: string, goldenId: string) {
  return db.orm.public.GoldenMember.where({ tenantId, goldenId }).first();
}
export type MemberRow = NonNullable<Awaited<ReturnType<typeof getMember>>>;

export async function getMemberByVendorId(db: Db, tenantId: string, mbrId: string) {
  const link = await db.orm.public.MemberLink.where({ tenantId, mbrId }).first();
  return link && getMember(db, tenantId, link.goldenId);
}

export type SearchFilter = {
  careManagerKey?: string | undefined;
  lastNameKey?: string | undefined;
  callable?: boolean | undefined;
  after?: string | undefined;
  limit: number;
};

export async function searchMembers(db: Db, tenantId: string, filter: SearchFilter) {
  const { careManagerKey, lastNameKey, callable, after, limit } = filter;
  return db.orm.public.GoldenMember.where({ tenantId })
    .with((q) => careManagerKey !== undefined && q.where({ careManagerKey }))
    .with((q) => lastNameKey !== undefined && q.where({ lastNameKey }))
    .with((q) => callable === true && q.where((m) => m.exclusion.isNull()))
    .with((q) => callable === false && q.where((m) => m.exclusion.isNotNull()))
    .with((q) => after !== undefined && q.where((m) => m.goldenId.gt(after)))
    .orderBy((m) => m.goldenId.asc())
    .limit(limit)
    .all();
}

export async function listCareManagers(db: Db, tenantId: string) {
  const runId = await publishedRunId(db, tenantId);
  if (runId === null) return [];
  const groups = await db.orm.public.CallListEntry.where({ tenantId, runId })
    .groupBy('careManagerKey')
    .aggregate((a) => ({ callable: a.count() }));
  return groups.sort((a, b) => (a.careManagerKey < b.careManagerKey ? -1 : 1));
}

export async function getPriorityList(
  db: Db,
  tenantId: string,
  runId: string,
  careManagerKey: string,
  page: { afterRank: number; limit: number },
) {
  const rows = await db.orm.public.CallListEntry.where({ tenantId, runId, careManagerKey })
    .where((e) => e.rank.gt(page.afterRank))
    .orderBy((e) => e.rank.asc())
    .limit(page.limit + 1)
    .all();
  const entries = rows.slice(0, page.limit);
  // Paging follows the stored ranks, not the filtered items, so hiding someone
  // below can shorten a page but never end the list early.
  const nextAfterRank = rows.length > page.limit ? (entries.at(-1)?.rank ?? null) : null;
  if (entries.length === 0) return { items: [], nextAfterRank };

  // Check again at read time: an exclusion added after the list was built must
  // hide the member straight away, not tomorrow.
  const members = await db.orm.public.GoldenMember.where({ tenantId })
    .where((m) => m.goldenId.in(entries.map((e) => e.goldenId)))
    .where((m) => m.exclusion.isNull())
    .all();
  const byId = new Map(members.map((m) => [m.goldenId, m]));
  const items = entries.flatMap((entry) => {
    const member = byId.get(entry.goldenId);
    return member ? [{ rank: entry.rank, reasons: entry.reasons, member }] : [];
  });
  return { items, nextAfterRank };
}

export async function getCallableMembers(db: Db, tenantId: string, careManagerKey: string) {
  return db.orm.public.GoldenMember.where({ tenantId, careManagerKey })
    .where((m) => m.exclusion.isNull())
    .all();
}

export type RunSummary = {
  id: string;
  source: string;
  status: string;
  snapshotDate: string | null;
  startedAt: Date;
  finishedAt: Date | null;
  failureCode: string | null;
  stats: Partial<RunStats>;
};

export async function publishedRunId(db: Db, tenantId: string): Promise<string | null> {
  const tenant = await db.orm.public.Tenant.where({ id: tenantId })
    .select('publishedRunId')
    .first();
  return tenant?.publishedRunId ?? null;
}

export async function getPublishedRun(db: Db, tenantId: string): Promise<RunSummary | null> {
  const id = await publishedRunId(db, tenantId);
  if (id === null) return null;
  return toSummary(await db.orm.public.IngestRun.where({ tenantId, id }).first());
}

export async function getRecentRuns(db: Db, tenantId: string, limit: number) {
  const runs = await db.orm.public.IngestRun.where({ tenantId })
    .orderBy((r) => r.startedAt.desc())
    .limit(limit)
    .all();
  return runs.flatMap((run) => toSummary(run) ?? []);
}

/** A run that never finished counts as failed once it is too old to be still going. */
export async function getLatestFinishedStatus(db: Db, tenantId: string): Promise<string | null> {
  const cutoff = new Date(Date.now() - ABANDONED_AFTER_MS);
  const run = await db.orm.public.IngestRun.where({ tenantId })
    .where((r) => or(r.status.neq('running'), r.startedAt.lt(cutoff)))
    .orderBy((r) => r.startedAt.desc())
    .select('status')
    .first();
  if (!run) return null;
  return run.status === 'published' ? 'published' : 'failed';
}

/** Totals and reasons only. Rejected payloads stay in the database. */
export async function getRejects(db: Db, tenantId: string, limit: number) {
  const [{ total }, recent] = await Promise.all([
    db.orm.public.Reject.where({ tenantId }).aggregate((a) => ({ total: a.count() })),
    db.orm.public.Reject.where({ tenantId })
      .orderBy((r) => r.id.desc())
      .limit(limit)
      .select('kind', 'source', 'locator', 'reason', 'createdAt')
      .all(),
  ]);
  return { total, recent };
}

export async function getMergeReviews(db: Db, tenantId: string, limit: number) {
  return db.orm.public.MergeReview.where({ tenantId })
    .orderBy([(r) => r.mbrIdA.asc(), (r) => r.mbrIdB.asc()])
    .select('mbrIdA', 'mbrIdB', 'reason')
    .limit(limit)
    .all();
}

function toSummary(
  run: (Omit<RunSummary, 'stats'> & { stats: unknown }) | null,
): RunSummary | null {
  if (!run) return null;
  const { id, source, status, snapshotDate, startedAt, finishedAt, failureCode, stats } = run;
  return {
    id,
    source,
    status,
    snapshotDate,
    startedAt,
    finishedAt,
    failureCode,
    stats: (stats ?? {}) as Partial<RunStats>,
  };
}
