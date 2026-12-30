import { z } from 'zod';
import { hashApiKey } from '../platform/api-key.ts';
import { loadConfig, parseEnv } from '../platform/config.ts';
import { createLogger } from '../platform/logger.ts';
import { createDb, type Db } from './client.ts';

const KeysSchema = z
  .object({ API_KEY_READ: z.string().min(32), API_KEY_ADMIN: z.string().min(32) })
  .refine((k) => k.API_KEY_READ !== k.API_KEY_ADMIN, { path: ['API_KEY_ADMIN'] });

export type TenantSetup = { id: string; name: string; readKey: string; adminKey: string };

/** Creates the tenant if needed and makes the given keys its only valid ones. */
export async function bootstrapTenant(db: Db, tenant: TenantSetup): Promise<void> {
  await db.transaction(async (tx) => {
    const { id, name } = tenant;
    await tx.orm.public.Tenant.createAndCount([{ id, name }], { onConflict: 'skip' });
    await tx.orm.public.ApiKey.where({ tenantId: id }).deleteAndCount();
    await tx.orm.public.ApiKey.createAndCount([
      { tenantId: id, keyHash: hashApiKey(tenant.readKey), role: 'read' },
      { tenantId: id, keyHash: hashApiKey(tenant.adminKey), role: 'admin' },
    ]);
  });
}

if (import.meta.main) {
  const config = loadConfig();
  const keys = parseEnv(KeysSchema, process.env);
  const db = createDb(config.DATABASE_URL);
  try {
    await bootstrapTenant(db, {
      id: config.TENANT_ID,
      name: config.TENANT_NAME,
      readKey: keys.API_KEY_READ,
      adminKey: keys.API_KEY_ADMIN,
    });
    createLogger(config.LOG_LEVEL).info({ tenantId: config.TENANT_ID }, 'tenant ready');
  } finally {
    await db.close();
  }
}
