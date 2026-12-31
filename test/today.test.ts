import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Db } from '../src/db/client.ts';
import { buildServer } from '../src/http/server.ts';
import { BUNDLED_EXPORT, readExport } from '../src/ingest/files.ts';
import { runIngest } from '../src/ingest/run.ts';
import { createLogger } from '../src/platform/logger.ts';
import { createTenant, createTestDb, TEST_CONFIG } from './database.ts';

type Item = {
  rank: number;
  score: number;
  goldenId: string;
  riskTier: number;
  lastContactOutcome: string | null;
  flags: string[];
  openGaps: string[];
};
const logger = createLogger('silent');
const db: Db = createTestDb();
const apps: FastifyInstance[] = [];
let tenant: Awaited<ReturnType<typeof createTenant>>;
let app: FastifyInstance;
let managers: string[];

const serve = (overrides: object = {}) => {
  const server = buildServer({ db, config: { ...TEST_CONFIG, ...overrides }, logger });
  apps.push(server);
  return server;
};
const get = async (path: string, server = app, key = tenant.readKey) => {
  const response = await server.inject({ url: path, headers: { authorization: `Bearer ${key}` } });
  return { status: response.statusCode, body: response.json() };
};
const today = async (manager: string, asOf: string, server = app) =>
  (await get(`/v1/care-managers/${manager}/today?asOf=${asOf}`, server)).body;
const usual = async (manager: string): Promise<Item[]> =>
  (await get(`/v1/care-managers/${manager}/priority-list?limit=100`)).body.items;
const idsOf = (items: Item[]) => items.map((i) => i.goldenId);

beforeAll(async () => {
  app = serve();
  tenant = await createTenant(db);
  await runIngest({ db, logger }, tenant.id, await readExport('orchard', BUNDLED_EXPORT));
  const { body } = await get('/v1/care-managers');
  managers = body.items.map((m: { careManagerKey: string }) => m.careManagerKey);
});
afterAll(async () => {
  await Promise.all(apps.map((a) => a.close()));
  await db.close();
});

describe('today’s 20', () => {
  it('holds only callable members, once each, with wrong numbers listed apart', async () => {
    for (const manager of managers) {
      const { items, verifyPhoneFirst } = await today(manager, '2026-12-28');
      expect(items.length).toBeLessThanOrEqual(20);
      expect(items.every((i: Item) => i.lastContactOutcome !== 'wrong_number')).toBe(true);
      expect(verifyPhoneFirst.every((i: Item) => i.flags.includes('verify_phone'))).toBe(true);
      // Nobody is lost and nobody excluded gets in: together they are the usual list.
      const together = idsOf([...items, ...verifyPhoneFirst]);
      expect(together.sort()).toEqual(idsOf(await usual(manager)).sort());
    }
  });

  it('weights the deadline three days out, and puts doubtful gaps last', async () => {
    const list = await today('farouk-s', '2026-12-28');
    expect(list).toMatchObject({
      asOf: '2026-12-28',
      measureYear: { year: 2026, endsOn: '2026-12-31', daysLeft: 3, closed: false },
      deadlineWeighting: { enabled: true, weight: 1.8 },
    });
    const doubtful = list.items.map((i: Item) => i.flags.includes('bcs_e_over_age'));
    expect(doubtful).toEqual([...doubtful].sort());
    expect(doubtful).toContain(true);
    expect(idsOf(list.items)).not.toEqual(idsOf((await usual('farouk-s')).slice(0, 20)));
  });

  const withoutWrongNumbers = async (manager: string) =>
    idsOf((await usual(manager)).filter((i) => !i.flags.includes('verify_phone')).slice(0, 20));

  it.each([
    ['30 days out', '2026-12-01', {}],
    ['after the year has closed', '2027-01-04', {}],
    ['with the weighting switched off', '2026-12-28', { DEADLINE_WEIGHTING: 'off' }],
    ['with a later year end', '2026-12-28', { MEASURE_YEAR_END: '2027-03-31' }],
  ])('follows the usual order %s', async (_name, asOf, config) => {
    const server = serve(config);
    // This manager has nobody reached within a week of these dates.
    const list = await today('ito-m', asOf, server);
    expect(list.deadlineWeighting.weight).toBe(0);
    expect(list.measureYear.closed).toBe(asOf.startsWith('2027'));
    expect(idsOf(list.items)).toEqual(await withoutWrongNumbers('ito-m'));
  });

  it('leaves the existing list exactly as it was', async () => {
    const before = await usual('farouk-s');
    await today('farouk-s', '2026-12-31');
    const after = await usual('farouk-s');
    expect(after).toEqual(before);
    expect(after[0]).not.toHaveProperty('score');
    const sorted = after.toSorted(
      (a, b) => b.riskTier - a.riskTier || b.openGaps.length - a.openGaps.length,
    );
    expect(idsOf(after)).toEqual(idsOf(sorted));
  });

  it('hides someone who opts out after the load, and uses today when no date is given', async () => {
    const mine = await createTenant(db);
    await runIngest({ db, logger }, mine.id, await readExport('orchard', BUNDLED_EXPORT));
    const list = async () => (await get('/v1/care-managers/ito-m/today', app, mine.readKey)).body;
    const before = await list();
    expect(before.asOf).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    const [{ goldenId }] = before.items;
    await db.orm.public.GoldenMember.where({ tenantId: mine.id, goldenId }).updateAndCount({
      exclusion: 'opted_out',
    });
    expect(idsOf((await list()).items)).not.toContain(goldenId);
  });

  it('refuses a bad date, no key, and another tenant’s data', async () => {
    const path = '/v1/care-managers/ito-m/today';
    expect((await get(`${path}?asOf=2026-02-30`)).status).toBe(400);
    expect((await app.inject(path)).statusCode).toBe(401);
    const other = await createTenant(db);
    expect((await get(path, app, other.readKey)).status).toBe(503);
  });
});
