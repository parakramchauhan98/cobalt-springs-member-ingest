import { phoneKey, slug } from './normalise.ts';
import { exclusionFor } from './policies/contact.ts';
import { applyClaims } from './policies/gaps.ts';
import { clusterRecords, everMatched, type ReviewPair } from './policies/matching.ts';
import { byPriority, priorityReasons } from './policies/priority.ts';
import { latestVersions, type Survivor, survive } from './policies/survivorship.ts';
import type { Claim, Flag, GoldenPerson, MemberRecord } from './types.ts';

const BCS_E_MAX_AGE = 74;
export const UNASSIGNED = 'unassigned';

export type GoldenResult = {
  people: GoldenPerson[];
  reviews: ReviewPair[];
  unmatchedClaims: number;
};

/** A row that was refused, for a member we could still identify. */
export type RefusedUpdate = { mbrId: string; observedOn: string };

/** Applies the policies in order. The same input in any order gives the same output. */
export function buildGoldenRecords(
  versions: readonly MemberRecord[],
  claims: readonly Claim[],
  refused: readonly RefusedUpdate[] = [],
): GoldenResult {
  const records = latestVersions(versions);
  const latestSnapshot =
    records
      .map((r) => r.observedOn)
      .sort()
      .at(-1) ?? '';
  const { people: clusters, reviews, tooManyMatches } = clusterRecords(records);
  const survivors = clusters.map(survive);

  const personOf = new Map(survivors.flatMap((s, i) => s.mbrIds.map((id) => [id, i] as const)));
  const inReview = new Set(reviews.map((r) => `${r.mbrIdA}|${r.mbrIdB}`));
  for (const pair of everMatched(versions)) {
    const separated = personOf.get(pair.mbrIdA) !== personOf.get(pair.mbrIdB);
    if (separated && !inReview.has(`${pair.mbrIdA}|${pair.mbrIdB}`)) reviews.push(pair);
  }
  const awaitingValidUpdate = refusedSinceLastValid(records, refused);
  const claimsByPerson = Map.groupBy(claims, (c) => personOf.get(c.mbrId));
  const phoneUse = Map.groupBy(survivors, (s) => phoneKey(s.phone));
  const duplicatesOf = possibleDuplicates(reviews, personOf);

  const people = survivors.map((survivor, index): GoldenPerson => {
    const { gapsAsOf, fieldFrom, ...person } = survivor;
    const gaps = applyClaims(person.openGaps, gapsAsOf, claimsByPerson.get(index) ?? []);
    const duplicates = [...(duplicatesOf.get(index) ?? [])].map((i) => survivors[i] as Survivor);

    const flags: Flag[] = [...person.flags];
    const key = phoneKey(person.phone);
    if (key !== null && (phoneUse.get(key)?.length ?? 0) > 1) flags.push('shared_phone');
    if (person.lastContactOutcome === 'wrong_number') flags.push('verify_phone');
    if (person.careManager === null) flags.push('no_care_manager');
    if (duplicates.length > 0) flags.push('possible_duplicate');
    const updateRefused = person.mbrIds.some((id) => awaitingValidUpdate.has(id));
    if (updateRefused) flags.push('rejected_update');
    const unmatchable = person.mbrIds.some((id) => tooManyMatches.has(id));
    if (unmatchable) flags.push('too_many_matches');
    if (gapsAsOf < latestSnapshot) flags.push('not_in_latest_export');
    if (gaps.needsReview) flags.push('claim_needs_review');
    if (gaps.open.includes('BCS-E')) {
      // Eligibility runs to the end of the measure year, so use the snapshot's year.
      const age = Number(gapsAsOf.slice(0, 4)) - person.birthYear;
      if (age > BCS_E_MAX_AGE) flags.push('bcs_e_over_age');
      if (person.sex === 'M') flags.push('bcs_e_sex_mismatch');
    }

    return {
      ...person,
      openGaps: gaps.open,
      flags: flags.sort(),
      exclusion: exclusionFor({
        ...person,
        openGaps: gaps.open,
        statusUncertain:
          updateRefused ||
          unmatchable ||
          duplicates.some((d) => d.doNotContact || d.deceasedDate !== null),
      }),
      provenance: {
        sources: person.mbrIds,
        newestObservedOn: gapsAsOf,
        fieldFrom,
        gapsClosedByClaim: gaps.closed,
      },
    };
  });

  return {
    people: people.sort((a, b) => ((a.mbrIds[0] ?? '') < (b.mbrIds[0] ?? '') ? -1 : 1)),
    reviews: reviews.sort((a, b) => (a.mbrIdA + a.mbrIdB < b.mbrIdA + b.mbrIdB ? -1 : 1)),
    unmatchedClaims: claimsByPerson.get(undefined)?.length ?? 0,
  };
}

export type RankedPerson<T> = {
  person: T;
  careManagerKey: string;
  rank: number;
  reasons: string[];
};

/** One ranked list per care manager, holding only people who may be called. */
export function buildCallLists<T extends GoldenPerson>(people: readonly T[]): RankedPerson<T>[] {
  const callable = people.filter((p) => p.exclusion === null);
  const byManager = Map.groupBy(callable, (p) => careManagerKey(p.careManager));
  return [...byManager].flatMap(([key, members]) =>
    members.sort(byPriority).map((person, i) => ({
      person,
      careManagerKey: key,
      rank: i + 1,
      reasons: priorityReasons(person),
    })),
  );
}

export function careManagerKey(name: string | null): string {
  return (name && slug(name)) || UNASSIGNED;
}

/**
 * A refused row may have said that the member opted out or died, so they are
 * held until a valid row from a later export arrives.
 */
function refusedSinceLastValid(
  records: readonly MemberRecord[],
  refused: readonly RefusedUpdate[],
): Set<string> {
  const lastValid = new Map(records.map((r) => [r.mbrId, r.observedOn]));
  return new Set(
    refused.filter((r) => r.observedOn >= (lastValid.get(r.mbrId) ?? '')).map((r) => r.mbrId),
  );
}

function possibleDuplicates(
  reviews: readonly ReviewPair[],
  personOf: ReadonlyMap<string, number>,
): Map<number, Set<number>> {
  const result = new Map<number, Set<number>>();
  const link = (from: number | undefined, to: number | undefined) => {
    if (from === undefined || to === undefined) return;
    result.set(from, (result.get(from) ?? new Set()).add(to));
  };
  for (const { mbrIdA, mbrIdB } of reviews) {
    link(personOf.get(mbrIdA), personOf.get(mbrIdB));
    link(personOf.get(mbrIdB), personOf.get(mbrIdA));
  }
  return result;
}
