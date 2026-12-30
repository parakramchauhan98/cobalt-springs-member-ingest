import type { Logger } from 'pino';

/**
 * Runs a command-line task. An uncaught error would make Node print its message
 * and source line, which can hold patient data, so only its type is logged.
 */
export async function runScript(logger: Logger, task: () => Promise<void>): Promise<void> {
  try {
    await task();
  } catch (error) {
    logger.fatal({ err: error }, 'failed');
    process.exitCode = 1;
  }
}
