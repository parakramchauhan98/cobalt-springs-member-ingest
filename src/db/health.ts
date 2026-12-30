import type { Db } from './client.ts';

const TIMEOUT_MS = 3000;

/** Reads a real table, so a reachable database without migrations is not ready. */
export async function isDatabaseReady(db: Db, onError: (error: unknown) => void): Promise<boolean> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('readiness timeout')), TIMEOUT_MS);
  });
  try {
    await Promise.race([db.orm.public.Tenant.select('id').first(), timeout]);
    return true;
  } catch (error) {
    onError(error);
    return false;
  } finally {
    clearTimeout(timer);
  }
}
