import type { Flag, GoldenPerson, MemberRecord } from '../types.ts';

/**
 * Which value wins when one person has several records? (K6, K7, K8, B2, B3)
 *
 * - The newest event time wins. The export has no such field, so we use the
 *   snapshot date, then the last contact time. Arrival order never matters.
 * - A missing value never replaces a known one.
 * - Safety beats recency: any opt-out, any contact restriction and any date of
 *   death survive, whichever record they came from.
 * - Every gap reported in the newest snapshot is kept, because a missed gap costs
 *   more than an extra call. On an exact tie, other fields come from the lowest
 *   vendor ID.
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

/** One person from the current record of each of their vendor IDs. */
export function survive(records: readonly MemberRecord[]): Survivor {
  const ordered = [...records].sort(newestFirst);
  const { values, fieldFrom, gapsDiffer } = resolve(ordered);
  const flags: Flag[] = [];
  if (fieldFrom.careManager) flags.push('care_manager_conflict');
  if (gapsDiffer) flags.push('gaps_conflict');
  const { mbrId: _mbrId, observedOn, ...person } = values;
  return {
    ...person,
    ...strictestContact(ordered),
    mbrIds: ordered.map((r) => r.mbrId).sort(),
    gapsAsOf: observedOn,
    flags,
    fieldFrom,
  };
}

/**
 * The current record for each vendor ID, from every version received. Contact
 * preferences come from the newest version only, so a member can opt back in by
 * saying so (B20). If versions of the same age disagree, the strictest wins.
 */
export function latestVersions(versions: readonly MemberRecord[]): MemberRecord[] {
  return [...Map.groupBy(versions, (v) => v.mbrId).values()].map((history) => {
    const ordered = history.sort((a, b) => newestFirst(a, b) || stableTie(a, b));
    const newest = ordered[0] as MemberRecord;
    const sameAge = ordered.filter((v) => sameEventTime(v, newest));
    return { ...resolve(ordered).values, ...strictestContact(sameAge) };
  });
}

/** Applies the rules at the top of this file to records sorted newest first. */
function resolve(ordered: readonly MemberRecord[]) {
  const newest = ordered[0];
  if (!newest) throw new Error('resolve() needs at least one record');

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
  // Gaps are dated by the snapshot, so a later phone call does not outrank them.
  const sameSnapshot = ordered.filter((r) => r.observedOn === newest.observedOn);

  const values: MemberRecord = {
    ...newest,
    ...(chosen as Pick<MemberRecord, (typeof NEWEST_WINS)[number]>),
    openGaps: [...new Set(sameSnapshot.flatMap((r) => r.openGaps))].sort(),
    lastContactAt: lastContact.lastContactAt,
    lastContactOutcome: lastContact.lastContactOutcome,
    // Blank in a newer record is missing data, not a correction.
    deceasedDate: ordered.find((r) => r.deceasedDate !== null)?.deceasedDate ?? null,
  };
  const gapLists = new Set(sameSnapshot.map((r) => [...r.openGaps].sort().join()));
  return { values, fieldFrom, gapsDiffer: gapLists.size > 1 };
}

function strictestContact(records: readonly MemberRecord[]) {
  return {
    doNotContact: records.some((r) => r.doNotContact),
    phonePermitted: records.every((r) => r.phonePermitted),
    smsPermitted: records.every((r) => r.smsPermitted),
  };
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
