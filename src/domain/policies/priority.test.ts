import { describe, expect, it } from 'vitest';
import { permutations } from '../../../test/builders.ts';
import { byPriority, priorityReasons, type Rankable } from './priority.ts';

const person = (id: string, overrides: Partial<Rankable> = {}): Rankable => ({
  mbrIds: [id],
  riskTier: 2,
  openGaps: ['COL-E'],
  lastContactAt: '2026-11-01T00:00:00.000Z',
  ...overrides,
});
const order = (people: Rankable[]) => [...people].sort(byPriority).map((p) => p.mbrIds[0]);

describe('priority', () => {
  it('ranks by tier, then gaps, then time since contact, then ID', () => {
    const people = [
      person('tier-4', { riskTier: 4 }),
      person('two-gaps', { openGaps: ['BCS-E', 'COL-E'] }),
      person('never-called', { lastContactAt: null }),
      person('called-long-ago', { lastContactAt: '2026-09-01T00:00:00.000Z' }),
      person('same-a'),
      person('same-b'),
    ];
    const expected = people.map((p) => p.mbrIds[0]);
    for (const shuffled of permutations(people)) expect(order(shuffled)).toEqual(expected);
  });

  it('puts an unknown risk tier last', () => {
    expect(order([person('unknown', { riskTier: null }), person('low', { riskTier: 1 })])).toEqual([
      'low',
      'unknown',
    ]);
  });

  it('explains the rank', () => {
    expect(priorityReasons(person('x', { lastContactAt: null }))).toEqual([
      'risk tier 2',
      '1 open gap',
      'never contacted',
    ]);
  });
});
