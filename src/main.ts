import { createDb } from './db/client.ts';
import { buildServer } from './http/server.ts';
import { loadConfig } from './platform/config.ts';
import { createLogger } from './platform/logger.ts';

const config = loadConfig();
const logger = createLogger(config.LOG_LEVEL);
const db = createDb(config.DATABASE_URL);
const app = buildServer({ db, config, logger });

// Node would print the error's message, which can hold patient data.
for (const event of ['uncaughtException', 'unhandledRejection'] as const) {
  process.on(event, (error) => {
    logger.fatal({ err: error }, event);
    process.exit(1);
  });
}

async function shutdown(signal: string): Promise<void> {
  logger.info({ signal }, 'shutting down');
  await app.close();
  await db.close();
  process.exit(0);
}
for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.once(signal, () => void shutdown(signal));
}

await app.listen({ host: '0.0.0.0', port: config.PORT });
logger.info({ port: config.PORT }, 'listening');
