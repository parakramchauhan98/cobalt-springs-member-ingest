import { expect, it } from 'vitest';
import type { GoldenPerson } from '../domain/types.ts';
import { assignGoldenIds } from './identity.ts';

const person = (...mbrIds: string[]) => ({ mbrIds }) as GoldenPerson;
const assign = (people: GoldenPerson[], existing: [string, string][]) => {
  let next = 0;
  return assignGoldenIds(people, new Map(existing), () => `new-${++next}`).map((p) => p.goldenId);
};

it('reuses known IDs and creates new ones', () => {
  expect(assign([person('A'), person('B')], [['A', 'g-a']])).toEqual(['g-a', 'new-1']);
});

it('keeps one ID when two people become one', () => {
  expect(
    assign(
      [person('A', 'B')],
      [
        ['A', 'g-a'],
        ['B', 'g-b'],
      ],
    ),
  ).toEqual(['g-a']);
});

it('never gives two people the same ID when one splits', () => {
  expect(
    assign(
      [person('A'), person('B')],
      [
        ['A', 'g-1'],
        ['B', 'g-1'],
      ],
    ),
  ).toEqual(['g-1', 'new-1']);
});
