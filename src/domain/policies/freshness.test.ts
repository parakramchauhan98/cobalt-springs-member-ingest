import { expect, it } from 'vitest';
import { staleReason } from './freshness.ts';

const publishedAt = new Date('2026-12-28T05:00:00Z');
const at = (now: string, latestFinishedStatus = 'published') =>
  staleReason({ publishedAt, latestFinishedStatus, now: new Date(now), staleAfterHours: 26 });

it('is fresh until the next night has had time to finish', () => {
  expect(at('2026-12-29T07:00:00Z')).toBeNull();
  expect(at('2026-12-29T07:00:01Z')).toBe('too_old');
});

it('is stale as soon as a later run fails', () => {
  expect(at('2026-12-28T06:00:00Z', 'failed')).toBe('last_run_failed');
});
