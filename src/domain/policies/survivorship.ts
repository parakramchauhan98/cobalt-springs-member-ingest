import type { Flag, GoldenPerson, MemberRecord } from '../types.ts';

/**
 * Which value wins when one person has several records? (K6, K7, K8, B2, B3)
 *
 * - The newest event time wins. The export has no such field, so we use the
 *   snapshot date, then the last contact time. Arrival order never matters.
 * - A missing value never replaces a known one.
 * - Safety beats recency: any opt-out, any contact restriction and any date of
 *   death survive, whichever record they came from.
 * - On an exact tie, every open gap is kept (a missed gap costs more than an
 *   extra call) and other fields come from the lowest vendor ID.
 */

export type Survivor = Omit<GoldenPerson, 'exclusion' | 'provenance'> & {
  /** Snapshot date the open gaps were reported on. Claims are compared with it. */
  gapsAsOf: string;
  fieldFrom: Record<string, string>;
};

const NEWEST_WINS = [
  'firstName',
  'lastName',
  'sex',
  'birthYear',
  'preferredLanguage',
  'phone',
  'careManager',
  'riskTier',
] as const satisfies (keyof MemberRecord)[];

export function newestFirst(a: MemberRecord, b: MemberRecord): number {
  return (
    descending(a.observedOn, b.observedOn) ||
    descending(a.lastContactAt ?? '', b.lastContactAt ?? '') ||
    descending(b.mbrId, a.mbrId)
  );
}

export function survive(records: readonly MemberRecord[]): Survivor {
  const ordered = [...records].sort(newestFirst);
  const newest = ordered[0];
  if (!newest) throw new Error('survive() needs at least one record');
  const tied = ordered.filter((r) => sameEventTime(r, newest));

  const chosen: Partial<Record<string, unknown>> = {};
  const fieldFrom: Record<string, string> = {};
  for (const field of NEWEST_WINS) {
    const source = ordered.find((r) => r[field] !== null) ?? newest;
    chosen[field] = source[field];
    if (ordered.some((r) => r[field] !== null && r[field] !== source[field])) {
      fieldFrom[field] = source.mbrId;
    }
  }

  // The date and outcome describe one call, so take both from the latest call.
  const lastContact = ordered.reduce((latest, r) =>
    (r.lastContactAt ?? '') > (latest.lastContactAt ?? '') ? r : latest,
  );

  const flags: Flag[] = [];
  if (fieldFrom.careManager) flags.push('care_manager_conflict');
  if (new Set(tied.map((r) => [...r.openGaps].sort().join())).size > 1) flags.push('gaps_conflict');

  return {
    ...(chosen as Pick<MemberRecord, (typeof NEWEST_WINS)[number]>),
    lastContactAt: lastContact.lastContactAt,
    lastContactOutcome: lastContact.lastContactOutcome,
    mbrIds: ordered.map((r) => r.mbrId).sort(),
    openGaps: [...new Set(tied.flatMap((r) => r.openGaps))].sort(),
    gapsAsOf: newest.observedOn,
    doNotContact: ordered.some((r) => r.doNotContact),
    phonePermitted: ordered.every((r) => r.phonePermitted),
    smsPermitted: ordered.every((r) => r.smsPermitted),
    deceasedDate: ordered.find((r) => r.deceasedDate !== null)?.deceasedDate ?? null,
    flags,
    fieldFrom,
  };
}

/**
 * The newest version of each vendor record. A blank date of death in a newer
 * version is missing data, not a correction, so an earlier date is carried over.
 */
export function latestVersions(versions: readonly MemberRecord[]): MemberRecord[] {
  const byId = new Map<string, MemberRecord[]>();
  for (const version of versions) {
    byId.set(version.mbrId, [...(byId.get(version.mbrId) ?? []), version]);
  }
  return [...byId.values()].map((history) => {
    const ordered = history.sort((a, b) => newestFirst(a, b) || stableTie(a, b));
    const latest = ordered[0] as MemberRecord;
    const deceasedDate = ordered.find((v) => v.deceasedDate !== null)?.deceasedDate ?? null;
    // Two versions with the same event time contradict each other: keep the opt-out.
    const doNotContact = ordered.some((v) => sameEventTime(v, latest) && v.doNotContact);
    return { ...latest, deceasedDate, doNotContact };
  });
}

function sameEventTime(a: MemberRecord, b: MemberRecord): boolean {
  return a.observedOn === b.observedOn && a.lastContactAt === b.lastContactAt;
}

function stableTie(a: MemberRecord, b: MemberRecord): number {
  return descending(JSON.stringify(a), JSON.stringify(b));
}

function descending(a: string, b: string): number {
  return a > b ? -1 : a < b ? 1 : 0;
}
