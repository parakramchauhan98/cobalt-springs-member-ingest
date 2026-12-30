import type { GoldenPerson } from '../types.ts';

/**
 * Who is called first? (B6)
 *
 * 1. Higher risk tier. We assume 4 is the highest, as nothing in the export says.
 * 2. More open gaps, since one call can close two.
 * 3. Longest since last contact. Never contacted comes first.
 * 4. Lowest vendor ID, so equal members always sort the same way.
 */

export type Rankable = Pick<GoldenPerson, 'riskTier' | 'openGaps' | 'lastContactAt' | 'mbrIds'>;

export function byPriority(a: Rankable, b: Rankable): number {
  return (
    (b.riskTier ?? 0) - (a.riskTier ?? 0) ||
    b.openGaps.length - a.openGaps.length ||
    ascending(a.lastContactAt ?? '', b.lastContactAt ?? '') ||
    ascending(a.mbrIds[0] ?? '', b.mbrIds[0] ?? '')
  );
}

export function priorityReasons(person: Rankable): string[] {
  return [
    person.riskTier === null ? 'risk tier unknown' : `risk tier ${person.riskTier}`,
    `${person.openGaps.length} open gap${person.openGaps.length === 1 ? '' : 's'}`,
    person.lastContactAt === null
      ? 'never contacted'
      : `last contacted ${person.lastContactAt.slice(0, 10)}`,
  ];
}

function ascending(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}
