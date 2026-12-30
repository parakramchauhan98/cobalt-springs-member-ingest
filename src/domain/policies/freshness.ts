/**
 * Can the published list be trusted as current? (K1, K11)
 *
 * Lists are rebuilt overnight. If the latest run failed, or no run has
 * finished for longer than a day and a margin, the last good list is still
 * served, but marked stale so nobody mistakes it for today's.
 */

export type StaleReason = 'last_run_failed' | 'too_old';

export function staleReason(list: {
  publishedAt: Date;
  latestFinishedStatus: string;
  now: Date;
  staleAfterHours: number;
}): StaleReason | null {
  if (list.latestFinishedStatus === 'failed') return 'last_run_failed';
  const ageHours = (list.now.getTime() - list.publishedAt.getTime()) / 3_600_000;
  return ageHours > list.staleAfterHours ? 'too_old' : null;
}
