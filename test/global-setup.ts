import { execFileSync } from 'node:child_process';
import { TEST_DATABASE_URL } from './database.ts';

/** Applies the real migrations, so the tests also prove that they work. */
export default function setup(): void {
  execFileSync(
    'npx',
    ['prisma', 'db', 'migrate', '--yes', '--no-interactive', '--no-advance-ref'],
    {
      env: { ...process.env, DATABASE_URL: TEST_DATABASE_URL, PRISMA_DISABLE_TELEMETRY: '1' },
      stdio: ['ignore', 'ignore', 'inherit'],
    },
  );
}
