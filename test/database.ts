import { randomBytes, randomUUID } from 'node:crypto';
import { bootstrapTenant } from '../src/db/bootstrap.ts';
import { createDb, type Db } from '../src/db/client.ts';

export const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL ?? 'postgresql://cobalt:cobalt@localhost:5432/cobalt_test';

export const createTestDb = (): Db => createDb(TEST_DATABASE_URL);

/** Every test gets its own tenant, so tests can share one database safely. */
export async function createTenant(db: Db) {
  const tenant = {
    id: `test-${randomUUID()}`,
    name: 'Test tenant',
    readKey: randomBytes(32).toString('hex'),
    adminKey: randomBytes(32).toString('hex'),
  };
  await bootstrapTenant(db, tenant);
  return tenant;
}

export const TEST_CONFIG = {
  STALE_AFTER_HOURS: 26,
  STALE_SNAPSHOT_DAYS: 14,
  DEADLINE_WEIGHTING: 'on',
  MEASURE_YEAR_END: undefined,
} as const;
