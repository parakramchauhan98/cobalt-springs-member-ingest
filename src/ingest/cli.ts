import { createDb } from '../db/client.ts';
import { loadConfig } from '../platform/config.ts';
import { createLogger } from '../platform/logger.ts';
import { BUNDLED_EXPORT, readExport } from './files.ts';
import { runIngest } from './run.ts';

// Usage: npm run ingest -- [folder] [source]
const [dir = BUNDLED_EXPORT, source = 'orchard'] = process.argv.slice(2);
const config = loadConfig();
const db = createDb(config.DATABASE_URL);
try {
  const logger = createLogger(config.LOG_LEVEL);
  const result = await runIngest({ db, logger }, config.TENANT_ID, await readExport(source, dir));
  if (result.status === 'failed') process.exitCode = 1;
} finally {
  await db.close();
}
