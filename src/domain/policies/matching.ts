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
export type ReviewReason = 'first_name_differs' | 'sex_differs' | 'ambiguous_nickname';
export type ReviewPair = { mbrIdA: string; mbrIdB: string; reason: ReviewReason };
export type Clusters<T> = { people: T[][]; reviews: ReviewPair[] };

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
  const people: T[][] = [];
  const reviews: ReviewPair[] = [];
  const candidates = new Map<string, T[]>();

  // Sorting first makes the result independent of arrival order.
  for (const record of [...records].sort(byMbrId)) {
    const key = matchKey(record);
    if (key === null) people.push([record]);
    else candidates.set(key, [...(candidates.get(key) ?? []), record]);
  }

  for (const group of candidates.values()) {
    for (const component of compatibleComponents(group)) {
      // "Pat" fits both Patricia and Patrick. If a chain links people who do not
      // fit each other, there is no safe way to choose, so merge none of them.
      const allAgree = pairs(component).every(([a, b]) => conflictBetween(a, b) === null);
      if (allAgree) people.push(component);
      else people.push(...component.map((record) => [record]));
    }
    const personOf = new Map(people.flatMap((p, i) => p.map((r) => [r.mbrId, i] as const)));
    for (const [a, b] of pairs(group)) {
      if (personOf.get(a.mbrId) === personOf.get(b.mbrId)) continue;
      const reason = conflictBetween(a, b) ?? 'ambiguous_nickname';
      reviews.push({ mbrIdA: a.mbrId, mbrIdB: b.mbrId, reason });
    }
  }
  return { people, reviews };
}

function compatibleComponents<T extends Identity>(group: T[]): T[][] {
  const components: T[][] = [];
  for (const record of group) {
    const linked = components.filter((c) => c.some((r) => conflictBetween(r, record) === null));
    const merged = [...linked.flat(), record].sort(byMbrId);
    components.splice(0, components.length, ...components.filter((c) => !linked.includes(c)));
    components.push(merged);
  }
  return components;
}

function pairs<T>(items: readonly T[]): [T, T][] {
  return items.flatMap((a, i) => items.slice(i + 1).map((b): [T, T] => [a, b]));
}

function byMbrId(a: Identity, b: Identity): number {
  return a.mbrId < b.mbrId ? -1 : a.mbrId > b.mbrId ? 1 : 0;
}
