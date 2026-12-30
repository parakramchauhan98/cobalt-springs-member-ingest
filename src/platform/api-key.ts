import { createHash } from 'node:crypto';

/** Keys are long and random, so a plain SHA-256 is enough. Passwords would need more. */
export function hashApiKey(key: string): string {
  return createHash('sha256').update(key).digest('hex');
}
