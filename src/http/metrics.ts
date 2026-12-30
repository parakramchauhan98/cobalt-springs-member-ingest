import type { RunSummary } from '../db/queries.ts';

type Series = { count: number; seconds: number };

/** Request counts for this process, in Prometheus text format. Labels hold no identifiers. */
export class RequestMetrics {
  readonly #series = new Map<string, Series>();

  observe(method: string, route: string, status: number, milliseconds: number): void {
    const key = labels({ method, route, status: String(status) });
    const series = this.#series.get(key) ?? { count: 0, seconds: 0 };
    series.count += 1;
    series.seconds += milliseconds / 1000;
    this.#series.set(key, series);
  }

  render(): string[] {
    const entries = [...this.#series];
    return [
      '# TYPE http_requests_total counter',
      ...entries.map(([key, s]) => `http_requests_total${key} ${s.count}`),
      '# TYPE http_request_duration_seconds summary',
      ...entries.flatMap(([key, s]) => [
        `http_request_duration_seconds_sum${key} ${s.seconds.toFixed(6)}`,
        `http_request_duration_seconds_count${key} ${s.count}`,
      ]),
    ];
  }
}

/** What to alert on: a failed last run, an old list, or a sudden change in callable members. */
export function renderIngestMetrics(
  published: RunSummary | null,
  latestStatus: string | null,
  rejects: number,
): string[] {
  const gauge = (name: string, value: number | undefined) =>
    value === undefined ? [] : [`# TYPE ${name} gauge`, `${name} ${value}`];
  return [
    ...gauge(
      'ingest_last_run_success',
      latestStatus === null ? undefined : +(latestStatus === 'published'),
    ),
    ...gauge(
      'ingest_published_timestamp_seconds',
      published?.finishedAt ? published.finishedAt.getTime() / 1000 : undefined,
    ),
    ...gauge('ingest_people', published?.stats.people),
    ...gauge('ingest_callable', published?.stats.callable),
    ...gauge('ingest_open_reviews', published?.stats.openReviews),
    ...gauge('ingest_rejected_records', rejects),
  ];
}

function labels(values: Record<string, string>): string {
  const escaped = (v: string) => v.replaceAll('\\', '\\\\').replaceAll('"', '\\"');
  return `{${Object.entries(values)
    .map(([k, v]) => `${k}="${escaped(v)}"`)
    .join(',')}}`;
}
