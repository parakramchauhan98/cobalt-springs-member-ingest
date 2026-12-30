import { createDb } from '../db/client.ts';
import { loadConfig } from '../platform/config.ts';
import { createLogger } from '../platform/logger.ts';
import { runScript } from '../platform/script.ts';
import { BUNDLED_EXPORT, exportIn } from './files.ts';
import { runIngest } from './run.ts';

// Usage: npm run ingest -- [folder]
const [dir = BUNDLED_EXPORT] = process.argv.slice(2);
const config = loadConfig();
const logger = createLogger(config.LOG_LEVEL);
await runScript(logger, async () => {
  const db = createDb(config.DATABASE_URL);
  try {
    const result = await runIngest({ db, logger }, config.TENANT_ID, exportIn(dir));
    if (result.status === 'failed') process.exitCode = 1;
  } finally {
    await db.close();
  }
});
