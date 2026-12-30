import { z } from 'zod';

const EnvSchema = z.object({
  DATABASE_URL: z.string().regex(/^postgres(ql)?:\/\//, 'must be a postgres:// URL'),
  PORT: z.coerce.number().int().positive().default(3000),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'silent']).default('info'),
  TENANT_ID: z
    .string()
    .regex(/^[a-z0-9-]+$/)
    .default('cobalt-springs'),
  TENANT_NAME: z.string().min(1).default('Cobalt Springs Accountable Care Network'),
  STALE_AFTER_HOURS: z.coerce.number().positive().default(26),
});

export type Config = z.infer<typeof EnvSchema>;

/** Fails at startup with the variable names that are wrong, never their values. */
export function parseEnv<T>(schema: z.ZodType<T>, env: NodeJS.ProcessEnv): T {
  // A variable set to an empty string counts as missing.
  const present = Object.fromEntries(Object.entries(env).filter(([, value]) => value !== ''));
  const result = schema.safeParse(present);
  if (result.success) return result.data;
  const names = result.error.issues.map((i) => `${i.path.join('.')} (${i.code})`);
  throw new Error(`Invalid environment: ${[...new Set(names)].join(', ')}`);
}

export const loadConfig = (env: NodeJS.ProcessEnv = process.env): Config =>
  parseEnv(EnvSchema, env);
