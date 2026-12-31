import { z } from 'zod';

const LOCAL_HOSTS = ['localhost', '127.0.0.1', '[::1]'];

/** Patient data must not cross a network unencrypted, or to an unverified server. */
function isSafeDatabaseUrl(value: string): boolean {
  const url = URL.canParse(value) ? new URL(value) : null;
  if (!url || !/^postgres(ql)?:$/.test(url.protocol)) return false;
  if (LOCAL_HOSTS.includes(url.hostname)) return true;
  return url.searchParams.getAll('sslmode').join() === 'verify-full';
}

const EnvSchema = z.object({
  DATABASE_URL: z.string().refine(isSafeDatabaseUrl, {
    params: { hint: 'must be a postgres:// URL with sslmode=verify-full' },
  }),
  PORT: z.coerce.number().int().positive().default(3000),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'silent']).default('info'),
  TENANT_ID: z
    .string()
    .regex(/^[a-z0-9-]+$/)
    .default('cobalt-springs'),
  TENANT_NAME: z.string().min(1).default('Cobalt Springs Accountable Care Network'),
  STALE_AFTER_HOURS: z.coerce.number().positive().default(26),
  STALE_SNAPSHOT_DAYS: z.coerce.number().positive().default(14),
  DEADLINE_WEIGHTING: z.enum(['on', 'off']).default('on'),
  MEASURE_YEAR_END: z.iso.date().optional(),
});

export type Config = z.infer<typeof EnvSchema>;

/** Fails at startup with the variable names that are wrong, never their values. */
export function parseEnv<T>(schema: z.ZodType<T>, env: NodeJS.ProcessEnv): T {
  // A variable set to an empty string counts as missing.
  const present = Object.fromEntries(Object.entries(env).filter(([, value]) => value !== ''));
  const result = schema.safeParse(present);
  if (result.success) return result.data;
  const names = result.error.issues.map((i) => {
    const hint = i.code === 'custom' ? i.params?.hint : i.code;
    return `${i.path.join('.')} (${hint})`;
  });
  throw new Error(`Invalid environment: ${[...new Set(names)].join(', ')}`);
}

export const loadConfig = (env: NodeJS.ProcessEnv = process.env): Config =>
  parseEnv(EnvSchema, env);

const apiKey = z.string().refine((k) => /^[0-9a-f]{64}$/.test(k), {
  params: { hint: 'must come from: openssl rand -hex 32' },
});
const KeysSchema = z
  .object({ API_KEY_READ: apiKey, API_KEY_ADMIN: apiKey })
  .refine((k) => k.API_KEY_READ !== k.API_KEY_ADMIN, {
    path: ['API_KEY_ADMIN'],
    params: { hint: 'must differ from API_KEY_READ' },
  });

export const loadApiKeys = (env: NodeJS.ProcessEnv = process.env) => parseEnv(KeysSchema, env);

/** `npm run config:check` stops a release before a wrong variable can half-apply it. */
if (import.meta.main) {
  try {
    loadConfig();
    loadApiKeys();
  } catch (error) {
    process.stderr.write(`${(error as Error).message}\n`);
    process.exitCode = 1;
  }
}
