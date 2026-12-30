import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import type { Db } from '../src/db/client.ts';
import { BUNDLED_EXPORT, readExport } from '../src/ingest/files.ts';
import { type ExportInput, runIngest } from '../src/ingest/run.ts';
import { createLogger } from '../src/platform/logger.ts';
import { createTenant, createTestDb } from './database.ts';

const db: Db = createTestDb();
const logger = createLogger('silent');
const orchard = await readExport('orchard', BUNDLED_EXPORT);
let tenantId: string;

beforeEach(async () => {
  tenantId = (await createTenant(db)).id;
});
afterAll(() => db.close());

const ingest = (input: ExportInput = orchard) => runIngest({ db, logger }, tenantId, input);
const statsOf = (result: Awaited<ReturnType<typeof ingest>>) => {
  if (result.status !== 'published') throw new Error(`ingest failed: ${result.failureCode}`);
  return result.stats;
};
const orm = db.orm.public;
const golden = () =>
  orm.GoldenMember.where({ tenantId })
    .orderBy((m) => m.goldenId.asc())
    .all();
const publishedRunId = async () =>
  (await orm.Tenant.where({ id: tenantId }).first())?.publishedRunId ?? null;
const publishedList = async () =>
  orm.CallListEntry.where({ tenantId, runId: (await publishedRunId()) ?? '' })
    .orderBy([(e) => e.careManagerKey.asc(), (e) => e.rank.asc()])
    .select('careManagerKey', 'rank', 'goldenId', 'reasons')
    .all();
const linkOf = async (mbrId: string) =>
  (await orm.MemberLink.where({ tenantId, mbrId }).first())?.goldenId;

/** Replaces the rows of a small one-page export. */
const onePage = (
  rows: unknown[],
  snapshot = '2026-12-22',
  claims: unknown[] = [],
): ExportInput => ({
  source: 'orchard',
  memberPages: [
    {
      snapshot_date: snapshot,
      page: 1,
      page_size: 25,
      total_pages: 1,
      next_page: null,
      data: rows,
    },
  ],
  claims: { data: claims },
});
const rowOf = (mbrId: string) => {
  const pages = orchard.memberPages as { data: { mbr_id: string }[] }[];
  return pages.flatMap((p) => p.data).find((r) => r.mbr_id === mbrId) as object;
};
const [firstPage] = orchard.memberPages as { data: { mbr_id: string }[] }[];
const someId = firstPage?.data[1]?.mbr_id as string;

describe('the Orchard export', () => {
  it('matches the counts found when profiling the files', async () => {
    expect(statsOf(await ingest())).toEqual({
      members: { received: 115, new: 115, replayed: 0, rejected: 0 },
      claims: { received: 8, new: 8, replayed: 0, rejected: 0, unmatched: 0 },
      people: 112,
      mergedRecords: 3,
      openReviews: 0,
      callable: 94,
      excluded: { deceased: 3, no_open_gaps: 3, opted_out: 12 },
      gapsClosedByClaims: 4,
    });
  });

  it('merges the three nickname pairs, keeping the opt-out and every gap', async () => {
    await ingest();
    const people = await golden();
    const merged = people.filter((p) => (p.provenance as { sources: string[] }).sources.length > 1);
    expect(merged.map((p) => [p.lastName, p.openGaps, p.doNotContact]).sort()).toEqual([
      ['Ibarra', ['BCS-E', 'COL-E'], false],
      ['Mayfield', ['BCS-E', 'COL-E'], true],
      ['Thibodeaux', ['BCS-E', 'COL-E'], false],
    ]);
  });
});

describe('idempotency', () => {
  it('adds nothing when the same files arrive again', async () => {
    await ingest();
    const [people, list] = [await golden(), await publishedList()];
    const stats = statsOf(await ingest());

    expect(stats.members).toEqual({ received: 115, new: 0, replayed: 115, rejected: 0 });
    expect(stats.claims).toMatchObject({ new: 0, replayed: 8 });
    expect(await golden()).toEqual(people);
    expect(await publishedList()).toEqual(list);
    expect(await orm.RawRecord.where({ tenantId }).all()).toHaveLength(123);
  });

  it('gives the same result when pages arrive shuffled and repeated', async () => {
    const first = statsOf(await ingest());
    const [people, list] = [await golden(), await publishedList()];
    const pages = orchard.memberPages;
    const second = statsOf(
      await ingest({ ...orchard, memberPages: [...pages, ...pages].reverse() }),
    );
    expect(second.members.new).toBe(0);
    expect(second.callable).toBe(first.callable);
    expect(await golden()).toEqual(people);
    expect(await publishedList()).toEqual(list);
  });

  it('runs two ingests at once one after the other', async () => {
    const results = await Promise.all([ingest(), ingest()]);
    const added = results.map((r) => statsOf(r).members.new).sort((a, b) => a - b);
    expect(added).toEqual([0, 115]);
    expect(await golden()).toHaveLength(112);
    expect(await publishedList()).toHaveLength(94);
  });
});

describe('changes over time', () => {
  it('ignores an older snapshot that arrives late', async () => {
    await ingest(onePage([{ ...rowOf(someId), risk_tier: 4 }], '2026-12-22'));
    await ingest(onePage([{ ...rowOf(someId), risk_tier: 1 }], '2026-12-15'));
    expect(await golden()).toMatchObject([{ riskTier: 4 }]);
  });

  it('keeps the golden ID when the member changes', async () => {
    await ingest(onePage([rowOf(someId)], '2026-12-22'));
    const before = await linkOf(someId);
    await ingest(onePage([{ ...rowOf(someId), last_name: 'Changed' }], '2026-12-23'));
    expect(await linkOf(someId)).toBe(before);
    expect(await golden()).toMatchObject([{ goldenId: before, lastName: 'Changed' }]);
  });

  it('takes a member off the list when a later export reports a death or opt-out', async () => {
    const row = rowOf(someId) as { contact_prefs: object };
    await ingest(onePage([row]));
    expect(await publishedList()).toHaveLength(1);
    const optedOut = { ...row, contact_prefs: { ...row.contact_prefs, do_not_contact: true } };
    await ingest(onePage([optedOut], '2026-12-23'));
    expect(await publishedList()).toHaveLength(0);
  });
});

describe('bad data', () => {
  it('rejects a bad row once, however often it arrives, and loads the rest', async () => {
    const input = onePage([rowOf(someId), { ...rowOf(someId), mbr_id: 'BAD', birth_year: 'x' }]);
    expect(statsOf(await ingest(input)).members).toMatchObject({ new: 1, rejected: 1 });
    await ingest(input);
    expect(await orm.Reject.where({ tenantId }).all()).toMatchObject([
      { reason: 'birth_year: invalid_type', locator: 'members page 1 row 2' },
    ]);
  });

  it('refuses an incomplete export and keeps the last good list', async () => {
    await ingest();
    const [runId, list] = [await publishedRunId(), await publishedList()];
    const result = await ingest({ ...orchard, memberPages: orchard.memberPages.slice(0, 4) });

    expect(result).toMatchObject({ status: 'failed', failureCode: 'missing_pages' });
    expect(await publishedRunId()).toBe(runId);
    expect(await publishedList()).toEqual(list);
    expect(await orm.IngestRun.where({ tenantId, status: 'failed' }).all()).toMatchObject([
      { failureCode: 'missing_pages' },
    ]);
  });

  it('counts claims for people it does not know', async () => {
    const claims = [
      {
        mbr_id: 'SYN-M-000000',
        code: 'COL-E',
        service_date: '2026-12-24',
        received_date: '2026-12-25',
      },
    ];
    expect(statsOf(await ingest(onePage([rowOf(someId)], '2026-12-22', claims))).claims).toEqual({
      received: 1,
      new: 1,
      replayed: 0,
      rejected: 0,
      unmatched: 1,
    });
  });
});

it('keeps tenants apart, even with identical files', async () => {
  await ingest();
  const other = await createTenant(db);
  expect(await orm.GoldenMember.where({ tenantId: other.id }).all()).toHaveLength(0);
  const result = await runIngest({ db, logger }, other.id, orchard);
  expect(statsOf(result).members.new).toBe(115);
  const ids = new Set((await golden()).map((m) => m.goldenId));
  const otherIds = await orm.GoldenMember.where({ tenantId: other.id }).select('goldenId').all();
  expect(otherIds.some((m) => ids.has(m.goldenId))).toBe(false);
});

it('keeps only the most recent call lists', async () => {
  for (let i = 0; i < 9; i++) await ingest(onePage([rowOf(someId)]));
  const entries = await orm.CallListEntry.where({ tenantId }).all();
  expect(new Set(entries.map((e) => e.runId)).size).toBe(7);
  expect(await publishedList()).toHaveLength(1);
});
