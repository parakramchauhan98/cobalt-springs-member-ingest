import { expect, it } from 'vitest';
import { staleReason } from './freshness.ts';

const publishedAt = new Date('2026-12-28T05:00:00Z');
const at = (now: string, latestFinishedStatus = 'published', snapshotDate = '2026-12-22') =>
  staleReason({
    publishedAt,
    latestFinishedStatus,
    now: new Date(now),
    staleAfterHours: 26,
    snapshotDate,
    staleSnapshotDays: 14,
  });

it('is fresh until the next night has had time to finish', () => {
  expect(at('2026-12-29T07:00:00Z')).toBeNull();
  expect(at('2026-12-29T07:00:01Z')).toBe('too_old');
});

it('is stale as soon as a later run fails', () => {
  expect(at('2026-12-28T06:00:00Z', 'failed')).toBe('last_run_failed');
});

it('is stale when a new run used an old export', () => {
  expect(at('2026-12-28T06:00:00Z', 'published', '2026-10-01')).toBe('old_snapshot');
});
