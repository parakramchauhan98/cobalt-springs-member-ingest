import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Db } from '../src/db/client.ts';
import { buildServer } from '../src/http/server.ts';
import { BUNDLED_EXPORT, readExport } from '../src/ingest/files.ts';
import { runIngest } from '../src/ingest/run.ts';
import { createLogger } from '../src/platform/logger.ts';
import { createTenant, createTestDb, TEST_CONFIG } from './database.ts';

type Tenant = Awaited<ReturnType<typeof createTenant>>;
const logLines: string[] = [];
const logger = createLogger('debug', { write: (line) => void logLines.push(line) });
const db: Db = createTestDb();
const orchard = await readExport('orchard', BUNDLED_EXPORT);
const rows = (orchard.memberPages as { data: Record<string, unknown>[] }[]).flatMap((p) => p.data);
const LOLA = rows.find((r) => r.first_name === 'Lola') as Record<string, string>;

let app: FastifyInstance;
let tenant: Tenant;
let other: Tenant;

beforeAll(async () => {
  app = buildServer({ db, config: TEST_CONFIG, logger });
  [tenant, other] = [await createTenant(db), await createTenant(db)];
  await runIngest({ db, logger }, tenant.id, orchard);
});
afterAll(async () => {
  await app.close();
  await db.close();
});

const as = (key: string) => ({ authorization: `Bearer ${key}` });
const get = (url: string, key = tenant.readKey) =>
  app.inject({ method: 'GET', url, headers: as(key) });
const post = (url: string, payload?: object, key = tenant.readKey) =>
  app.inject({ method: 'POST', url, headers: as(key), ...(payload && { payload }) });
const listUrl = (name: string, query = '') =>
  `/v1/care-managers/${encodeURIComponent(name)}/priority-list${query}`;

describe('authentication', () => {
  it.each([
    ['GET', '/v1/members'],
    ['GET', '/v1/care-managers'],
    ['GET', '/v1/admin/status'],
    ['POST', '/v1/admin/ingest-runs'],
    ['GET', '/admin'],
    ['GET', '/metrics'],
  ] as const)('refuses %s %s without a key or with a wrong one', async (method, url) => {
    expect((await app.inject({ method, url })).statusCode).toBe(401);
    expect((await app.inject({ method, url, headers: as('wrong') })).statusCode).toBe(401);
  });

  it.each([
    ['GET', '/v1/admin/status'],
    ['GET', '/v1/admin/merge-reviews'],
    ['POST', '/v1/admin/ingest-runs'],
  ] as const)('refuses %s %s with a read key', async (method, url) => {
    const response = await app.inject({ method, url, headers: as(tenant.readKey) });
    expect(response.statusCode).toBe(403);
  });
});

describe('member lookup', () => {
  it('finds one person by either vendor ID and by golden ID', async () => {
    const dolores = rows.find(
      (r) => r.last_name === LOLA.last_name && r.phone === LOLA.phone && r !== LOLA,
    ) as Record<string, string>;
    const first = await post('/v1/members/lookup', { mbrId: LOLA.mbr_id });
    const second = await post('/v1/members/lookup', { mbrId: dolores.mbr_id });
    expect(first.json().provenance.vendorIds).toEqual([LOLA.mbr_id, dolores.mbr_id].sort());
    expect(second.json()).toEqual(first.json());
    expect((await get(`/v1/members/${first.json().goldenId}`)).json()).toEqual(first.json());
    expect(first.json().contact).toMatchObject({ callable: false, excludedBecause: 'opted_out' });
  });

  it('answers 404 for an unknown ID and 400 for a vendor ID in the URL', async () => {
    expect((await post('/v1/members/lookup', { mbrId: 'nope' })).statusCode).toBe(404);
    expect((await get('/v1/members/6f9619ff-8b86-4011-b42d-00c04fc964ff')).statusCode).toBe(404);
    const vendorId = await get(`/v1/members/${LOLA.mbr_id}`);
    expect(vendorId.statusCode).toBe(400);
    expect(vendorId.body).not.toContain(LOLA.mbr_id);
  });
});

describe('search', () => {
  it('filters by care manager, by key or by name, and pages without gaps', async () => {
    const seen: string[] = [];
    let cursor: string | null = null;
    do {
      const next: string = cursor ? `&cursor=${cursor}` : '';
      const page = (await get(`/v1/members?careManager=engstrom-k&limit=5${next}`)).json();
      for (const m of page.items) expect(m.careManager).toBe('Engström K.');
      seen.push(...page.items.map((m: { goldenId: string }) => m.goldenId));
      cursor = page.nextCursor;
    } while (cursor);
    const byName = await get(
      `/v1/members?careManager=${encodeURIComponent('Engström K.')}&limit=100`,
    );
    expect(seen).toEqual(byName.json().items.map((m: { goldenId: string }) => m.goldenId));
    expect(new Set(seen).size).toBe(seen.length);
    expect(seen.length).toBeGreaterThan(5);
  });

  it('searches by last name in the body only', async () => {
    const response = await post('/v1/members/search', { lastName: 'mayfield' });
    expect(response.json().items.length).toBeGreaterThan(1);
    expect(
      response.json().items.every((m: { lastName: string }) => m.lastName === 'Mayfield'),
    ).toBe(true);
    expect((await get('/v1/members?lastName=mayfield')).statusCode).toBe(400);
  });

  it('separates callable members from excluded ones', async () => {
    const total = async (callable: boolean) => {
      let [count, cursor] = [0, undefined as string | undefined];
      do {
        const page = (await post('/v1/members/search', { callable, limit: 100, cursor })).json();
        count += page.items.length;
        cursor = page.nextCursor ?? undefined;
      } while (cursor);
      return count;
    };
    expect([await total(true), await total(false)]).toEqual([94, 18]);
  });
});

describe('priority list', () => {
  it('lists every callable member once, in rank order, across all care managers', async () => {
    const managers = (await get('/v1/care-managers')).json().items;
    const seen = new Set<string>();
    for (const { careManagerKey, callable } of managers) {
      const { items } = (await get(listUrl(careManagerKey, '?limit=100'))).json();
      expect(items.map((i: { rank: number }) => i.rank)).toEqual(
        Array.from({ length: callable }, (_, i) => i + 1),
      );
      const tiers = items.map((i: { riskTier: number }) => i.riskTier);
      expect(tiers).toEqual([...tiers].sort((a, b) => b - a));
      for (const item of items) seen.add(item.goldenId);
    }
    expect(seen.size).toBe(94);
  });

  it('pages by rank and says when the list was published', async () => {
    const first = (await get(listUrl('chandra-p', '?limit=5'))).json();
    expect(first).toMatchObject({
      nextAfterRank: 5,
      list: { snapshotDate: '2026-12-22', stale: false, staleReason: null },
    });
    const second = (await get(listUrl('chandra-p', '?limit=5&afterRank=5'))).json();
    expect(second.items[0].rank).toBe(6);
  });

  it('returns an empty list for an unknown care manager', async () => {
    const response = await get(listUrl('nobody'));
    expect(response.statusCode).toBe(200);
    expect(response.json().items).toEqual([]);
  });

  it('says there is no list yet, instead of an empty one, before the first ingest', async () => {
    expect((await get(listUrl('chandra-p'), other.readKey)).statusCode).toBe(503);
  });

  it('hides a member who is excluded after the list was built, and still pages on', async () => {
    const mine = await createTenant(db);
    await runIngest({ db, logger }, mine.id, orchard);
    const before = (await get(listUrl('chandra-p', '?limit=3'), mine.readKey)).json();
    const [first] = before.items;
    await db.orm.public.GoldenMember.where({
      tenantId: mine.id,
      goldenId: first.goldenId,
    }).updateAndCount({
      doNotContact: true,
      exclusion: 'opted_out',
    });
    const after = (await get(listUrl('chandra-p', '?limit=3'), mine.readKey)).json();
    expect(after.items.map((i: { rank: number }) => i.rank)).toEqual([2, 3]);
    expect(after.nextAfterRank).toBe(3);
  });

  it('keeps serving the last good list, marked stale, after a failed run', async () => {
    const mine = await createTenant(db);
    await runIngest({ db, logger }, mine.id, orchard);
    const before = (await get(listUrl('ito-m'), mine.readKey)).json();
    const failed = await post(
      '/v1/admin/ingest-runs',
      { memberPages: orchard.memberPages.slice(1) },
      mine.adminKey,
    );
    expect(failed.statusCode).toBe(422);
    expect(failed.json()).toMatchObject({ status: 'failed', failureCode: 'missing_pages' });
    const after = (await get(listUrl('ito-m'), mine.readKey)).json();
    expect(after.items).toEqual(before.items);
    expect(after.list).toMatchObject({ stale: true, staleReason: 'last_run_failed' });
  });
});

it('marks the list stale when a run stopped without finishing, and clears it later', async () => {
  const mine = await createTenant(db);
  await runIngest({ db, logger }, mine.id, orchard);
  const isStale = async () => (await get(listUrl('ito-m'), mine.readKey)).json().list.stale;
  const crashed = (minutesAgo: number) =>
    db.orm.public.IngestRun.create({
      id: randomUUID(),
      tenantId: mine.id,
      source: 'orchard',
      status: 'running',
      startedAt: new Date(Date.now() - minutesAgo * 60_000),
      stats: {},
    });
  await crashed(-1);
  expect(await isStale()).toBe(false);
  await db.orm.public.IngestRun.where({ tenantId: mine.id, status: 'published' }).updateAndCount({
    startedAt: new Date(Date.now() - 5 * 3_600_000),
  });
  await crashed(90);
  expect(await isStale()).toBe(true);
  await runIngest({ db, logger }, mine.id, orchard);
  expect(await isStale()).toBe(false);
  const abandoned = db.orm.public.IngestRun.where({ tenantId: mine.id, failureCode: 'abandoned' });
  expect(await abandoned.all()).toHaveLength(1);
});

it('accepts a full population at the vendor’s page size', async () => {
  const mine = await createTenant(db);
  const memberPages = Array.from({ length: 1040 }, (_, i) => ({
    snapshot_date: '2026-12-22',
    page: i + 1,
    page_size: 1,
    total_pages: 1040,
    data: [{ ...rows[0], mbr_id: `F-${i}`, last_name: `Family ${i}`, note: 'x'.repeat(11_000) }],
  }));
  const response = await post('/v1/admin/ingest-runs', { memberPages }, mine.adminKey);
  expect(response.statusCode).toBe(201);
  const tooBig = await post('/v1/members/search', { lastName: 'x'.repeat(200_000) });
  expect(tooBig.statusCode).toBe(413);
}, 20_000);

describe('tenant isolation', () => {
  it('never shows one tenant another tenant’s members', async () => {
    const { goldenId } = (await post('/v1/members/lookup', { mbrId: LOLA.mbr_id })).json();
    expect((await get(`/v1/members/${goldenId}`, other.readKey)).statusCode).toBe(404);
    const lookup = await post('/v1/members/lookup', { mbrId: LOLA.mbr_id }, other.readKey);
    expect(lookup.statusCode).toBe(404);
    expect((await get('/v1/members', other.readKey)).json().items).toEqual([]);
    expect((await get('/v1/care-managers', other.readKey)).json().items).toEqual([]);
    const status = (await get('/v1/admin/status', other.adminKey)).json();
    expect(status).toMatchObject({ published: null, lastRun: null, rejects: { total: 0 } });
  });

  it('does not let a request choose its tenant', async () => {
    const attempt = { lastName: 'mayfield', tenantId: tenant.id };
    expect((await post('/v1/members/search', attempt, other.readKey)).statusCode).toBe(400);
  });
});

describe('admin', () => {
  it('re-ingests the bundled files without double-counting', async () => {
    const mine = await createTenant(db);
    const run = async () =>
      (await post('/v1/admin/ingest-runs', { bundled: true }, mine.adminKey)).json();
    expect((await run()).stats.members).toMatchObject({ new: 115, replayed: 0 });
    const again = await run();
    expect(again.stats).toMatchObject({ people: 112, callable: 94 });
    expect(again.stats.members).toMatchObject({ new: 0, replayed: 115 });
  });

  it('shows counts and rejects on the page, with no member details and no injected HTML', async () => {
    const mine = await createTenant(db);
    const evil = '<script>alert(1)</script>';
    await runIngest({ db, logger }, mine.id, {
      source: evil,
      memberPages: [
        {
          snapshot_date: '2026-12-22',
          page: 1,
          page_size: 25,
          total_pages: 1,
          data: [rows[0], { ...rows[1], birth_year: 'secret' }],
        },
      ],
    });
    const authorization = `Basic ${Buffer.from(`admin:${mine.adminKey}`).toString('base64')}`;
    const page = await app.inject({ method: 'GET', url: '/admin', headers: { authorization } });
    expect(page.statusCode).toBe(200);
    expect(page.body).toContain('Rejected records (1)');
    expect(page.body).toContain('birth_year: invalid_type');
    expect(page.body).not.toContain('<script>');
    for (const value of [rows[0]?.last_name, rows[0]?.mbr_id, rows[1]?.last_name, 'secret']) {
      expect(page.body).not.toContain(value);
    }
  });

  it('exposes metrics to an admin key, with no identifiers', async () => {
    await post('/v1/members/lookup', { mbrId: LOLA.mbr_id });
    expect((await get('/metrics')).statusCode).toBe(403);
    const { body } = await get('/metrics', tenant.adminKey);
    expect(body).toContain('ingest_callable 94');
    expect(body).toContain('ingest_last_run_success 1');
    expect(body).toMatch(
      /http_requests_total\{method="POST",route="\/v1\/members\/lookup",status="200"\} \d+/,
    );
    expect(body).not.toContain(LOLA.mbr_id);
  });

  it('asks a browser for the key', async () => {
    const response = await app.inject({ method: 'GET', url: '/admin' });
    expect(response.headers['www-authenticate']).toContain('Basic');
  });
});

describe('privacy', () => {
  it('keeps patient data out of the logs, whatever a caller does', async () => {
    await get(`/v1/members/${LOLA.mbr_id}`);
    await get(`/v1/members?phone=${encodeURIComponent(LOLA.phone as string)}`);
    await get(`/nowhere/${LOLA.mbr_id}`);
    await post('/v1/members/lookup', { mbrId: LOLA.mbr_id });
    await post('/v1/members/search', { lastName: LOLA.last_name });
    await app.inject({
      method: 'POST',
      url: '/v1/members/lookup',
      headers: { ...as(tenant.readKey), 'content-type': 'application/json' },
      payload: `{"mbrId": "${LOLA.mbr_id}"`,
    });

    expect(logLines.length).toBeGreaterThan(20);
    const log = logLines.join('');
    for (const row of rows) {
      expect(log).not.toContain(row.mbr_id);
      expect(log).not.toContain(row.phone);
      expect(log).not.toMatch(new RegExp(`\\b${row.last_name}\\b`, 'i'));
    }
    for (const key of [tenant.readKey, tenant.adminKey]) expect(log).not.toContain(key);
  });

  it('tells caches not to store responses', async () => {
    expect((await get('/v1/members')).headers['cache-control']).toBe('no-store');
  });
});

describe('home page', () => {
  it('opens without a key and shows no member data', async () => {
    for (const method of ['GET', 'HEAD'] as const) {
      expect((await app.inject({ method, url: '/' })).statusCode).toBe(200);
    }
    const { body } = await app.inject('/');
    for (const row of rows) {
      expect(body).not.toContain(row.mbr_id);
      expect(body).not.toContain(row.phone);
    }
  });
});

describe('health', () => {
  it('is alive without a database, but not ready', async () => {
    const { createDb } = await import('../src/db/client.ts');
    const down = createDb('postgresql://nobody:nothing@127.0.0.1:1/none');
    const isolated = buildServer({
      db: down,
      config: TEST_CONFIG,
      logger,
    });
    expect((await isolated.inject('/healthz')).statusCode).toBe(200);
    expect((await isolated.inject('/readyz')).statusCode).toBe(503);
    expect((await app.inject('/readyz')).statusCode).toBe(200);
    await down.close();
  });
});
