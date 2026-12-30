import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Db } from '../src/db/client.ts';
import { buildServer } from '../src/http/server.ts';
import { createLogger } from '../src/platform/logger.ts';
import { createTenant, createTestDb } from './database.ts';

/**
 * Ways an opted-out or deceased member could reach a call list, or one bad
 * value could stop everyone else's update. All were found in security review.
 */

const OPTED_OUT = { phone: true, sms: true, do_not_contact: true };
const logLines: string[] = [];
const logger = createLogger('info', { write: (line) => void logLines.push(line) });
const db: Db = createTestDb();
let app: FastifyInstance;
let tenant: Awaited<ReturnType<typeof createTenant>>;

beforeAll(() => {
  app = buildServer({
    db,
    config: { STALE_AFTER_HOURS: 26, STALE_SNAPSHOT_DAYS: 14 },
    logger,
  });
});
beforeEach(async () => {
  tenant = await createTenant(db);
});
afterAll(async () => {
  await app.close();
  await db.close();
});

const row = (overrides: object = {}) => ({
  mbr_id: 'A1',
  first_name: 'Dana',
  last_name: 'Example',
  sex: 'F',
  birth_year: 1960,
  preferred_language: 'en',
  phone: '(555) 555-0101',
  care_manager: 'Lee A.',
  risk_tier: 2,
  open_gaps: ['COL-E'],
  last_contact_at: null,
  last_contact_outcome: null,
  contact_prefs: { phone: true, sms: true, do_not_contact: false },
  deceased_date: null,
  ...overrides,
});
const load = (rows: unknown[], snapshot: string, extra: object = {}) =>
  app.inject({
    method: 'POST',
    url: '/v1/admin/ingest-runs',
    headers: { authorization: `Bearer ${tenant.adminKey}` },
    payload: {
      memberPages: [
        { snapshot_date: snapshot, page: 1, page_size: 1000, total_pages: 1, data: rows },
      ],
      ...extra,
    },
  });
const lookup = async (mbrId: string) =>
  (
    await app.inject({
      method: 'POST',
      url: '/v1/members/lookup',
      headers: { authorization: `Bearer ${tenant.readKey}` },
      payload: { mbrId },
    })
  ).json();
const listed = async () =>
  (
    await app.inject({
      url: '/v1/care-managers/lee-a/priority-list?limit=100',
      headers: { authorization: `Bearer ${tenant.readKey}` },
    })
  )
    .json()
    .items.map((i: { goldenId: string }) => i.goldenId);

describe('a rejected row that may carry an opt-out or a death', () => {
  it.each([
    ['opt-out beside an unknown measure', { contact_prefs: OPTED_OUT, open_gaps: ['CBP'] }],
    ['a date of death in another format', { deceased_date: '12/23/2026' }],
  ])('holds the member: %s', async (_name, change) => {
    await load([row()], '2026-12-22');
    expect(await listed()).toHaveLength(1);
    // Beside a valid row: an export with no valid rows is refused as a whole.
    const other = row({ mbr_id: 'B1', last_name: 'Other', open_gaps: [] });
    await load([row(change), other], '2026-12-23');
    expect(await listed()).toEqual([]);
    expect(await lookup('A1')).toMatchObject({
      contact: { excludedBecause: 'awaiting_review' },
      flags: expect.arrayContaining(['rejected_update']),
    });
    // The hold outlives later runs, and ends when a newer valid row arrives.
    await load([row({ mbr_id: 'B1', last_name: 'Other' })], '2026-12-24');
    expect(await listed()).toHaveLength(1);
    await load([row()], '2026-12-25');
    expect(await listed()).toHaveLength(2);
  });
});

it('refuses an export dated in the future, which would outrank every later opt-out', async () => {
  const response = await load([row()], '2062-12-22');
  expect(response.statusCode).toBe(422);
  expect(response.json().failureCode).toBe('future_snapshot');
});

it('holds a member who separates from an opted-out record, on this run and later ones', async () => {
  const [a, b] = [row({ mbr_id: 'D1', contact_prefs: OPTED_OUT }), row({ mbr_id: 'D2' })];
  await load([a, b], '2026-12-22');
  expect(await listed()).toEqual([]);
  const moved = { ...b, phone: '(555) 555-0199' };
  for (const day of ['2026-12-23', '2026-12-24']) {
    await load([a, moved], day);
    expect(await listed()).toEqual([]);
    expect((await lookup('D2')).contact.excludedBecause).toBe('awaiting_review');
  }
});

it('refuses a source it cannot tell apart from the first one', async () => {
  expect((await load([row()], '2026-12-22', { source: 'other-vendor' })).statusCode).toBe(400);
});

describe('one bad value', () => {
  it.each([
    ['a NUL character', { first_name: 'Da\u0000na' }],
    ['broken Unicode', { last_name: 'Ex\ud800ample' }],
    ['a huge birth year', { birth_year: 99_999_999_999 }],
    ['a huge risk tier', { risk_tier: 1e10 }],
    ['a huge name', { last_name: 'x'.repeat(6000) }],
    ['a NUL in an unknown field', { extra: 'a\u0000b' }],
  ])('is rejected alone and does not stop the export: %s', async (_name, change) => {
    const response = await load([row(change), row({ mbr_id: 'OK' })], '2026-12-22');
    expect(response.statusCode).toBe(201);
    expect(response.json().stats.members).toMatchObject({ new: 1, rejected: 1 });
    // The same file again adds no reject.
    await load([row(change), row({ mbr_id: 'OK' })], '2026-12-22');
    expect(await db.orm.public.Reject.where({ tenantId: tenant.id }).all()).toHaveLength(1);
  });

  it('is rejected alone when nested too deeply to walk', async () => {
    // Built as text, because JSON.stringify would overflow on it first.
    const nested = `${'['.repeat(50_000)}${']'.repeat(50_000)}`;
    const bad = JSON.stringify(row()).replace('"mbr_id"', `"extra":${nested},"mbr_id"`);
    const good = JSON.stringify(row({ mbr_id: 'OK' }));
    const response = await app.inject({
      method: 'POST',
      url: '/v1/admin/ingest-runs',
      headers: {
        authorization: `Bearer ${tenant.adminKey}`,
        'content-type': 'application/json',
      },
      payload: `{"memberPages":[{"snapshot_date":"2026-12-22","page":1,"page_size":2,"total_pages":1,"data":[${bad},${good}]}]}`,
    });
    expect(response.statusCode).toBe(201);
    expect(response.json().stats.members).toMatchObject({ new: 1, rejected: 1 });
  });

  it('in a lookup is a client error', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/v1/members/lookup',
      headers: { authorization: `Bearer ${tenant.readKey}` },
      payload: { mbrId: 'a\u0000b' },
    });
    expect(response.statusCode).toBe(400);
  });
});

it('stays quick with thousands of members and with thousands that all look alike', async () => {
  const members = Array.from({ length: 5000 }, (_, i) =>
    row({ mbr_id: `P${i}`, last_name: `Name${i}`, phone: `555${String(i).padStart(7, '0')}` }),
  );
  const lookalikes = Array.from({ length: 3000 }, (_, i) => row({ mbr_id: `L${i}` }));
  const { buildGoldenRecords } = await import('../src/domain/golden.ts');
  const { parseMember } = await import('../src/ingest/parse.ts');
  const records = [...members, ...lookalikes].flatMap((r) => {
    const parsed = parseMember(r, '2026-12-22', '');
    return parsed.ok ? [parsed.value] : [];
  });
  const started = performance.now();
  const { people } = buildGoldenRecords(records, []);
  expect(performance.now() - started).toBeLessThan(1500);
  // Nobody can be this many people at once, so the lookalikes are held for review.
  expect(people.filter((p) => p.exclusion === 'awaiting_review')).toHaveLength(3000);
}, 20_000);

describe('errors and pages', () => {
  it('never repeats a malformed URL', async () => {
    for (const url of [
      '/v1/members/SYN-M-777001%zz',
      `/v1/members/SYN-M-777001${'x'.repeat(200)}`,
    ]) {
      const response = await app.inject({ url });
      expect(response.statusCode).toBeGreaterThanOrEqual(400);
      expect(response.body).not.toContain('777001');
      expect(response.headers['cache-control']).toBe('no-store');
    }
    expect(logLines.join('')).not.toContain('777001');
  });

  it('cannot be framed', async () => {
    const authorization = `Basic ${Buffer.from(`a:${tenant.adminKey}`).toString('base64')}`;
    const page = await app.inject({ url: '/admin', headers: { authorization } });
    expect(page.headers['content-security-policy']).toContain("frame-ancestors 'none'");
    expect(page.headers['strict-transport-security']).toBeDefined();
  });

  it('loads the bundled sample only when asked by name', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/v1/admin/ingest-runs',
      headers: { authorization: `Bearer ${tenant.adminKey}` },
    });
    expect(response.statusCode).toBe(400);
  });
});
