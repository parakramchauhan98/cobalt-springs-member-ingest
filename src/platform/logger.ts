import { type Logger, pino } from 'pino';

/**
 * Database and validation errors can quote the values that caused them, so only
 * the error's type and code are logged, never its message or stack.
 */
export function describeError(error: unknown): { type: string; code?: string } {
  if (!(error instanceof Error)) return { type: typeof error };
  const { code, sqlState } = error as { code?: unknown; sqlState?: unknown };
  const id = [code, sqlState].filter((v) => typeof v === 'string').join('/');
  return id ? { type: error.name, code: id } : { type: error.name };
}

export function createLogger(level: string, destination?: { write(line: string): void }): Logger {
  const options = {
    level,
    base: { service: 'member-ingest' },
    timestamp: pino.stdTimeFunctions.isoTime,
    serializers: { err: describeError, error: describeError },
  };
  return destination ? pino(options, destination) : pino(options);
}
