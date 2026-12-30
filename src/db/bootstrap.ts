import { hashApiKey } from '../platform/api-key.ts';
import { loadApiKeys, loadConfig } from '../platform/config.ts';
import { createLogger } from '../platform/logger.ts';
import { runScript } from '../platform/script.ts';
import { createDb, type Db } from './client.ts';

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
  const keys = loadApiKeys();
  const logger = createLogger(config.LOG_LEVEL);
  await runScript(logger, async () => {
    const db = createDb(config.DATABASE_URL);
    try {
      await bootstrapTenant(db, {
        id: config.TENANT_ID,
        name: config.TENANT_NAME,
        readKey: keys.API_KEY_READ,
        adminKey: keys.API_KEY_ADMIN,
      });
      logger.info({ tenantId: config.TENANT_ID }, 'tenant ready');
    } finally {
      await db.close();
    }
  });
}
