import { describe, expect, it } from 'vitest';
import { permutations } from '../../../test/builders.ts';
import { byPriority } from './priority.ts';
import { deadlineWeight, measureYearOn, rankToday, type TodayFacts } from './today.ts';

const person = (id: string, overrides: Partial<TodayFacts> = {}): TodayFacts => ({
  mbrIds: [id],
  riskTier: 2,
  openGaps: ['COL-E'],
  lastContactAt: '2026-11-01T00:00:00.000Z',
  lastContactOutcome: 'voicemail',
  flags: [],
  ...overrides,
});
const YEAR_END = '2026-12-31';
const ids = (people: TodayFacts[], weight: number, asOf = '2026-12-28') =>
  rankToday(people, { asOf, weight, limit: 20 }).calls.map((e) => e.person.mbrIds[0]);
const weightOn = (asOf: string) => deadlineWeight(measureYearOn(asOf, YEAR_END));

describe('the deadline', () => {
  it.each([
    ['2026-12-01', 30, 0],
    ['2026-12-02', 29, 0.067],
    ['2026-12-28', 3, 1.8],
    ['2026-12-31', 0, 2],
  ])('on %s leaves %i days and weighs %f', (asOf, daysLeft, weight) => {
    expect(measureYearOn(asOf, YEAR_END)).toMatchObject({ daysLeft, closed: false });
    expect(weightOn(asOf)).toBe(weight);
  });

  it('stops weighting once the measure year has closed', () => {
    expect(measureYearOn('2027-01-01', YEAR_END)).toEqual({
      year: 2026,
      endsOn: '2026-12-31',
      daysLeft: 0,
      closed: true,
    });
    expect(weightOn('2027-01-01')).toBe(0);
  });
});

describe('today’s order', () => {
  it('is the usual order when there is no weight', () => {
    const people = [
      person('a', { riskTier: 4, openGaps: ['BCS-E'], flags: ['bcs_e_over_age'] }),
      person('b', { riskTier: 3 }),
      person('c', { riskTier: 3, openGaps: ['BCS-E', 'COL-E'] }),
      person('d', { riskTier: 3, lastContactAt: null, lastContactOutcome: null }),
      person('e', { riskTier: null }),
    ];
    const usual = [...people].sort(byPriority).map((p) => p.mbrIds[0]);
    for (const order of permutations(people)) expect(ids(order, 0)).toEqual(usual);
  });

  it('near the deadline puts gaps that can still close first', () => {
    const people = [
      person('kit and appointment', { openGaps: ['BCS-E', 'COL-E'] }),
      person('kit at home'),
      person('appointment', { openGaps: ['BCS-E'] }),
      person('may not count', { openGaps: ['BCS-E'], flags: ['bcs_e_over_age'] }),
    ];
    for (const order of permutations(people)) {
      expect(ids(order, weightOn('2026-12-28'))).toEqual(people.map((p) => p.mbrIds[0]));
    }
  });

  it('lets a closable gap outrank a higher tier only as the deadline nears', () => {
    const people = [
      person('higher tier', { riskTier: 4, openGaps: ['BCS-E'] }),
      person('more closable', { riskTier: 3, openGaps: ['BCS-E', 'COL-E'] }),
    ];
    expect(ids(people, weightOn('2026-12-02'))).toEqual(['higher tier', 'more closable']);
    expect(ids(people, weightOn('2026-12-28'))).toEqual(['more closable', 'higher tier']);
  });

  it('near the deadline puts a gap that may not count below every one that does', () => {
    const doubtful = person('doubtful', {
      riskTier: 4,
      openGaps: ['BCS-E'],
      flags: ['bcs_e_over_age'],
    });
    const people = [doubtful, person('counts', { riskTier: 1 })];
    expect(ids(people, 0)).toEqual(['doubtful', 'counts']);
    expect(ids(people, 1.8)).toEqual(['counts', 'doubtful']);
  });

  it.each([0, 1.8])('lists wrong numbers apart, so they take no slot (weight %f)', (weight) => {
    const people = [
      person('wrong number', { riskTier: 4, flags: ['verify_phone'] }),
      person('reachable'),
    ];
    const list = rankToday(people, { asOf: '2026-12-28', weight, limit: 1 });
    expect(list.calls.map((e) => e.person.mbrIds[0])).toEqual(['reachable']);
    expect(list.verifyPhoneFirst.map((e) => e.person.mbrIds[0])).toEqual(['wrong number']);
  });

  it.each([
    ['2026-12-21', true],
    ['2026-12-20', false],
  ])('for someone reached on %s, moved down is %s', (date, movedDown) => {
    const reached = person('reached', {
      riskTier: 4,
      lastContactAt: `${date}T15:00:00.000Z`,
      lastContactOutcome: 'reached',
    });
    const order = ids([reached, person('other', { riskTier: 1 })], 1.8);
    expect(order).toEqual(movedDown ? ['other', 'reached'] : ['reached', 'other']);
  });

  it('does not move down someone who only got a voicemail', () => {
    const called = person('called', { riskTier: 4, lastContactAt: '2026-12-27T15:00:00.000Z' });
    expect(ids([person('other'), called], 1.8)[0]).toBe('called');
  });

  it('stops at the limit and explains each place', () => {
    const people = Array.from({ length: 25 }, (_, i) => person(`p${String(i).padStart(2, '0')}`));
    const { calls: list } = rankToday(people, { asOf: '2026-12-28', weight: 1.8, limit: 20 });
    expect(list).toHaveLength(20);
    expect(list[0]).toMatchObject({ rank: 1, score: 3.8 });
    expect(list[0]?.reasons).toContain('gap can still close before the deadline');
  });
});
