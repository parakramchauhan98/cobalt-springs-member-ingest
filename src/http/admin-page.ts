import type { AdminStatus } from './routes/admin.ts';

/** A read-only page of counts and reasons. It never shows member details. */
export function renderAdminPage({ published, lastRun, recentRuns, rejects }: AdminStatus): string {
  const stats = published?.stats;
  const excluded = Object.entries(stats?.excluded ?? {});
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Member ingest status</title>
<style>
  body { font: 15px/1.5 system-ui, sans-serif; max-width: 60rem; margin: 2rem auto; padding: 0 1rem; color: #1c2127; }
  h1 { font-size: 1.4rem; } h2 { font-size: 1.05rem; margin-top: 2rem; }
  .scroll { overflow-x: auto; }
  table { border-collapse: collapse; width: 100%; }
  th, td { text-align: left; padding: .4rem .75rem .4rem 0; border-bottom: 1px solid #d9dee3; white-space: nowrap; }
  th { font-weight: 600; } .failed { color: #a4262c; font-weight: 600; }
</style>
</head>
<body>
<h1>Member ingest status</h1>
<p>Last run: ${lastRun ? `${status(lastRun.status)} at ${time(lastRun.startedAt)}${lastRun.failureCode ? ` (${escapeHtml(lastRun.failureCode)})` : ''}` : 'none yet'}</p>
<p>Call lists being served: ${published ? `snapshot ${escapeHtml(published.snapshotDate ?? '')}, published ${time(published.finishedAt)}` : 'none yet'}</p>

<h2>Published results</h2>
${table(
  ['Measure', 'Count'],
  [
    ['People', count(stats?.people)],
    ['Duplicate records merged', count(stats?.mergedRecords)],
    ['Callable', count(stats?.callable)],
    ...excluded.map(([reason, n]) => [`Excluded: ${reason.replaceAll('_', ' ')}`, count(n)]),
    ['Gaps closed by claims', count(stats?.gapsClosedByClaims)],
    ['Possible duplicates to review', count(stats?.openReviews)],
  ],
)}

<h2>Recent runs</h2>
${table(
  [
    'Started',
    'Source',
    'Status',
    'Snapshot',
    'Members new / replayed / rejected',
    'Claims new / replayed / rejected',
  ],
  recentRuns.map((run) => [
    time(run.startedAt),
    escapeHtml(run.source),
    status(run.status) + (run.failureCode ? ` ${escapeHtml(run.failureCode)}` : ''),
    escapeHtml(run.snapshotDate ?? '-'),
    rowCounts(run.stats.members),
    rowCounts(run.stats.claims),
  ]),
)}

<h2>Rejected records (${count(rejects.total)})</h2>
${table(
  ['First seen', 'Kind', 'Where', 'Reason'],
  rejects.recent.map((r) => [
    time(r.createdAt),
    escapeHtml(r.kind),
    escapeHtml(r.locator),
    escapeHtml(r.reason),
  ]),
)}
</body>
</html>`;
}

/** Cells must already be escaped. */
function table(head: string[], rows: string[][]): string {
  if (rows.length === 0) return '<p>None.</p>';
  const cells = (tag: string, values: string[]) =>
    `<tr>${values.map((v) => `<${tag}>${v}</${tag}>`).join('')}</tr>`;
  return `<div class="scroll"><table><thead>${cells('th', head)}</thead><tbody>${rows.map((r) => cells('td', r)).join('')}</tbody></table></div>`;
}

function rowCounts(c: { new: number; replayed: number; rejected: number } | undefined): string {
  return c ? `${count(c.new)} / ${count(c.replayed)} / ${count(c.rejected)}` : '-';
}

const count = (n: number | undefined) => (n === undefined ? '-' : n.toLocaleString('en-US'));
const time = (date: Date | null) =>
  date ? `${date.toISOString().slice(0, 16).replace('T', ' ')} UTC` : '-';
const status = (value: string) =>
  `<span class="${value === 'failed' ? 'failed' : ''}">${escapeHtml(value)}</span>`;

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}
