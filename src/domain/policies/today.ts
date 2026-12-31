import type { Flag, GoldenPerson, Measure } from '../types.ts';
import { byPriority, priorityReasons, type Rankable } from './priority.ts';

/**
 * Who should a care manager call first today? (C1 to C7)
 *
 * Starts from the usual order in priority.ts, which this never changes. When
 * fewer than 30 days of the measure year are left, members whose gaps can still
 * be closed in time move up:
 *
 *   score = risk tier + weight x closable gaps
 *
 * The weight grows from 0 at 30 days to 2 on the last day, so at the end one
 * closable gap is worth two risk tiers. With no weight the score is just the
 * tier, which gives the usual order.
 *
 * Two groups are treated differently on any day. Members whose last call reached
 * a wrong number are listed separately, so they take no slot until someone checks
 * the number. Members reached in the last week go to the end.
 *
 * Leadership did not define "urgency". The values below are our assumption.
 */

const WINDOW_DAYS = 30;
const MAX_WEIGHT = 2;
const REACHED_RECENTLY_DAYS = 7;
const DAY_MS = 86_400_000;

/** How likely a call now is to close the gap by the deadline. */
const CLOSABLE_IN_TIME: Record<Measure, number> = {
  // Can be done with a kit at home.
  'COL-E': 1,
  // Needs an appointment for a mammogram.
  'BCS-E': 0.5,
};

export type MeasureYear = { year: number; endsOn: string; daysLeft: number; closed: boolean };

export function measureYearOn(asOf: string, endsOn: string): MeasureYear {
  const daysLeft = daysBetween(asOf, endsOn);
  return {
    year: Number(endsOn.slice(0, 4)),
    endsOn,
    daysLeft: Math.max(daysLeft, 0),
    closed: daysLeft < 0,
  };
}

/** Zero outside the window, and once the year has closed. */
export function deadlineWeight({ daysLeft, closed }: MeasureYear): number {
  if (closed || daysLeft >= WINDOW_DAYS) return 0;
  return round((MAX_WEIGHT * (WINDOW_DAYS - daysLeft)) / WINDOW_DAYS);
}

export type TodayFacts = Rankable &
  Pick<GoldenPerson, 'openGaps' | 'lastContactAt' | 'lastContactOutcome'> & { flags: Flag[] };

export type TodayEntry<T> = { person: T; rank: number; score: number; reasons: string[] };
export type TodayList<T> = { calls: TodayEntry<T>[]; verifyPhoneFirst: TodayEntry<T>[] };

export function rankToday<T extends TodayFacts>(
  people: readonly T[],
  options: { asOf: string; weight: number; limit: number },
): TodayList<T> {
  const isWrongNumber = (person: T) => person.flags.includes('verify_phone');
  return {
    calls: rank(
      people.filter((p) => !isWrongNumber(p)),
      options,
    ),
    verifyPhoneFirst: rank(people.filter(isWrongNumber), options),
  };
}

function rank<T extends TodayFacts>(
  people: readonly T[],
  { asOf, weight, limit }: { asOf: string; weight: number; limit: number },
): TodayEntry<T>[] {
  const scored = people.map((person) => {
    const closable = closableGaps(person);
    return {
      person,
      score: round((person.riskTier ?? 0) + weight * closable),
      rested: !reachedRecently(person, asOf),
      // Near the deadline, a gap that may not count waits for all those that do.
      counts: weight === 0 || closable > 0,
    };
  });
  scored.sort(
    (a, b) =>
      Number(b.rested) - Number(a.rested) ||
      Number(b.counts) - Number(a.counts) ||
      b.score - a.score ||
      byPriority(a.person, b.person),
  );
  return scored.slice(0, limit).map(({ person, score, rested, counts }, i) => ({
    person,
    rank: i + 1,
    score,
    reasons: [
      ...priorityReasons(person),
      ...(weight > 0 && counts ? ['gap can still close before the deadline'] : []),
      ...(counts ? [] : ['over the BCS-E age limit, so the gap may not count']),
      ...(rested ? [] : [`reached in the last ${REACHED_RECENTLY_DAYS} days, moved down`]),
    ],
  }));
}

/**
 * Gaps a call today could still close. The vendor gives a BCS-E gap to every
 * member over 75, men included, so we do not count those as closable.
 */
function closableGaps(person: TodayFacts): number {
  return person.openGaps
    .filter((gap) => !(gap === 'BCS-E' && person.flags.includes('bcs_e_over_age')))
    .reduce((sum, gap) => sum + CLOSABLE_IN_TIME[gap], 0);
}

/** Someone reached this week has had the conversation. Give others the slot first. */
function reachedRecently(person: TodayFacts, asOf: string): boolean {
  if (person.lastContactOutcome !== 'reached' || person.lastContactAt === null) return false;
  const days = daysBetween(person.lastContactAt.slice(0, 10), asOf);
  return days >= 0 && days <= REACHED_RECENTLY_DAYS;
}

function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(to) - Date.parse(from)) / DAY_MS);
}

/** Avoids 1.7999999999999998, which would also make equal scores differ. */
function round(value: number): number {
  return Math.round(value * 1000) / 1000;
}
