import { couldBeSameFirstName } from '../nicknames.ts';
import { nameKey, phoneKey } from '../normalise.ts';
import type { MemberRecord } from '../types.ts';

/**
 * Are these records the same person? (K3, K4, B4)
 *
 * Candidates share last name, birth year and phone. That alone is not enough:
 * twins or spouses can share all three, and a wrong merge is the costliest
 * mistake (K2). So first names must agree or be known nicknames, and recorded
 * sex must not conflict. Anything else stays separate and goes to review.
 */

export type Identity = Pick<
  MemberRecord,
  'mbrId' | 'firstName' | 'lastName' | 'birthYear' | 'phone' | 'sex'
>;
export type ReviewReason =
  'first_name_differs' | 'sex_differs' | 'ambiguous_nickname' | 'previously_matched';
export type ReviewPair = { mbrIdA: string; mbrIdB: string; reason: ReviewReason };
export type Clusters<T> = {
  people: T[][];
  reviews: ReviewPair[];
  /** IDs in a group too large to be real people. Nothing about them can be trusted. */
  tooManyMatches: Set<string>;
};

/** More records than this with one name, birth year and phone is bad data, not a family. */
const MAX_GROUP = 20;

/** Null means there is too little to match on, so the record is never merged automatically. */
export function matchKey(record: Identity): string | null {
  const lastName = nameKey(record.lastName);
  const phone = phoneKey(record.phone);
  if (!lastName || !phone) return null;
  return `${lastName}|${record.birthYear}|${phone}`;
}

export function conflictBetween(a: Identity, b: Identity): ReviewReason | null {
  if (a.sex && b.sex && a.sex !== b.sex) return 'sex_differs';
  return couldBeSameFirstName(a.firstName, b.firstName) ? null : 'first_name_differs';
}

export function clusterRecords<T extends Identity>(records: readonly T[]): Clusters<T> {
  const result: Clusters<T> = { people: [], reviews: [], tooManyMatches: new Set() };

  // Sorting first makes the result independent of arrival order.
  const groups = Map.groupBy([...records].sort(byMbrId), matchKey);
  for (const [key, group] of groups) {
    if (key === null || group.length > MAX_GROUP) {
      for (const record of group) {
        result.people.push([record]);
        if (key !== null) result.tooManyMatches.add(record.mbrId);
      }
      continue;
    }
    const people = compatibleComponents(group).flatMap((component) => {
      // "Pat" fits both Patricia and Patrick. If a chain links people who do not
      // fit each other, there is no safe way to choose, so merge none of them.
      const allAgree = pairs(component).every(([a, b]) => conflictBetween(a, b) === null);
      return allAgree ? [component] : component.map((record) => [record]);
    });
    result.people.push(...people);

    const personOf = new Map(people.flatMap((p, i) => p.map((r) => [r.mbrId, i] as const)));
    for (const [a, b] of pairs(group)) {
      if (personOf.get(a.mbrId) === personOf.get(b.mbrId)) continue;
      const reason = conflictBetween(a, b) ?? 'ambiguous_nickname';
      result.reviews.push({ mbrIdA: a.mbrId, mbrIdB: b.mbrId, reason });
    }
  }
  return result;
}

/**
 * IDs that matched at any time, even if a later change of phone or name means
 * they no longer do. One may carry an opt-out that belongs to the other. This
 * is worked out from history each time, so it cannot depend on arrival order.
 */
export function everMatched(versions: readonly Identity[]): ReviewPair[] {
  const found = new Map<string, ReviewPair>();
  for (const [key, group] of Map.groupBy(versions, matchKey)) {
    if (key === null || group.length < 2) continue;
    const distinct = new Map(group.map((r) => [`${r.mbrId}|${r.firstName}|${r.sex}`, r]));
    if (distinct.size > MAX_GROUP) continue;
    for (const [a, b] of pairs([...distinct.values()].sort(byMbrId))) {
      if (a.mbrId === b.mbrId || conflictBetween(a, b) !== null) continue;
      const pair = { mbrIdA: a.mbrId, mbrIdB: b.mbrId, reason: 'previously_matched' as const };
      found.set(`${a.mbrId}|${b.mbrId}`, pair);
    }
  }
  return [...found.values()];
}

function compatibleComponents<T extends Identity>(group: T[]): T[][] {
  let components: T[][] = [];
  for (const record of group) {
    const isLinked = (c: T[]) => c.some((r) => conflictBetween(r, record) === null);
    const linked = components.filter(isLinked);
    const merged = [...linked.flat(), record].sort(byMbrId);
    components = [...components.filter((c) => !linked.includes(c)), merged];
  }
  return components;
}

function pairs<T>(items: readonly T[]): [T, T][] {
  return items.flatMap((a, i) => items.slice(i + 1).map((b): [T, T] => [a, b]));
}

function byMbrId(a: Identity, b: Identity): number {
  return a.mbrId < b.mbrId ? -1 : a.mbrId > b.mbrId ? 1 : 0;
}
