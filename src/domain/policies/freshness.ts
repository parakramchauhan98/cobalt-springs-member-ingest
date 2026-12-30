/**
 * Can the published list be trusted as current? (K1, K11)
 *
 * Lists are rebuilt overnight. If the latest run failed, or no run has
 * finished for longer than a day and a margin, the last good list is still
 * served, but marked stale so nobody mistakes it for today's. A list can also be
 * built today from an old export, so the snapshot's own age is checked too.
 */

export type StaleReason = 'last_run_failed' | 'too_old' | 'old_snapshot';

export function staleReason(list: {
  publishedAt: Date;
  latestFinishedStatus: string;
  now: Date;
  staleAfterHours: number;
  snapshotDate: string;
  staleSnapshotDays: number;
}): StaleReason | null {
  if (list.latestFinishedStatus === 'failed') return 'last_run_failed';
  const hoursSince = (date: Date) => (list.now.getTime() - date.getTime()) / 3_600_000;
  if (hoursSince(list.publishedAt) > list.staleAfterHours) return 'too_old';
  const snapshotDays = hoursSince(new Date(list.snapshotDate)) / 24;
  return snapshotDays > list.staleSnapshotDays ? 'old_snapshot' : null;
}
