import { describe, expect, it } from 'vitest';
import { claim, member, permutations } from '../../test/builders.ts';
import { buildCallLists, buildGoldenRecords } from './golden.ts';

describe('golden records', () => {
  it('gives the same result for any input order', () => {
    const records = [
      member({ mbrId: 'M-1', firstName: 'Dolores', doNotContact: true }),
      member({ mbrId: 'M-2', firstName: 'Lola', careManager: 'Kim B.' }),
      member({ mbrId: 'M-3', lastName: 'Other' }),
      member({ mbrId: 'M-4', firstName: 'Mary' }),
    ];
    const expected = buildGoldenRecords(records, [claim()]);
    for (const order of permutations(records)) {
      expect(buildGoldenRecords(order, [claim()])).toEqual(expected);
    }
  });

  it('closes a gap from a claim filed under any of the person’s IDs', () => {
    const records = [member(), member({ mbrId: 'M-2' })];
    const { people } = buildGoldenRecords(records, [claim({ mbrId: 'M-2' })]);
    expect(people).toMatchObject([{ openGaps: [], exclusion: 'no_open_gaps' }]);
  });

  it('counts claims for unknown members', () => {
    expect(buildGoldenRecords([member()], [claim({ mbrId: 'M-99' })]).unmatchedClaims).toBe(1);
  });

  it('holds a member whose possible duplicate opted out', () => {
    const { people } = buildGoldenRecords(
      [
        member({ firstName: 'Mary' }),
        member({ mbrId: 'M-2', firstName: 'Ann', doNotContact: true }),
      ],
      [],
    );
    expect(people.map((p) => p.exclusion)).toEqual(['awaiting_review', 'opted_out']);
  });

  it('holds a member whose possible duplicate has died', () => {
    const { people } = buildGoldenRecords(
      [
        member({ firstName: 'Mary' }),
        member({ mbrId: 'M-2', firstName: 'Ann', deceasedDate: '2026-12-01' }),
      ],
      [],
    );
    expect(people.map((p) => p.exclusion)).toEqual(['awaiting_review', 'deceased']);
  });

  it('compares a claim with the snapshot that reported that person’s gap', () => {
    const { people } = buildGoldenRecords(
      [
        member({ observedOn: '2026-12-20' }),
        member({ mbrId: 'M-2', lastName: 'Other', observedOn: '2026-12-26' }),
      ],
      [claim({ serviceDate: '2026-12-22' }), claim({ mbrId: 'M-2', serviceDate: '2026-12-22' })],
    );
    expect(people.map((p) => p.openGaps)).toEqual([[], ['COL-E']]);
  });

  it('keeps both possible duplicates callable when neither is blocked', () => {
    const { people } = buildGoldenRecords(
      [member({ firstName: 'Mary' }), member({ mbrId: 'M-2', firstName: 'Ann' })],
      [],
    );
    expect(people.map((p) => p.exclusion)).toEqual([null, null]);
    expect(people.every((p) => p.flags.includes('possible_duplicate'))).toBe(true);
  });

  it('keeps and flags a member missing from the latest export', () => {
    const { people } = buildGoldenRecords(
      [member({ observedOn: '2026-12-21' }), member({ mbrId: 'M-2', lastName: 'Other' })],
      [],
    );
    expect(people[0]).toMatchObject({
      exclusion: null,
      flags: expect.arrayContaining(['not_in_latest_export']),
    });
  });

  it('flags doubtful BCS-E gaps without dropping them', () => {
    const old = member({ birthYear: 1951, sex: 'M', openGaps: ['BCS-E'] });
    const { people } = buildGoldenRecords(
      [old, member({ ...old, mbrId: 'M-2', lastName: 'B', birthYear: 1952, sex: 'F' })],
      [],
    );
    expect(people[0]).toMatchObject({ exclusion: null, openGaps: ['BCS-E'] });
    expect(people[0]?.flags).toEqual(
      expect.arrayContaining(['bcs_e_over_age', 'bcs_e_sex_mismatch']),
    );
    expect(people[1]?.flags).toEqual(['shared_phone']);
  });
});

describe('call lists', () => {
  it('ranks callable people per care manager and keeps unassigned ones', () => {
    const { people } = buildGoldenRecords(
      [
        member({ mbrId: 'M-1', lastName: 'A', riskTier: 1 }),
        member({ mbrId: 'M-2', lastName: 'B', riskTier: 4 }),
        member({ mbrId: 'M-3', lastName: 'C', deceasedDate: '2026-12-01' }),
        member({ mbrId: 'M-4', lastName: 'D', careManager: null }),
        member({ mbrId: 'M-5', lastName: 'E', careManager: 'Engström K.' }),
      ],
      [],
    );
    const lists = buildCallLists(people).map((e) => [e.careManagerKey, e.rank, e.person.mbrIds[0]]);
    expect(lists.sort()).toEqual([
      ['engstrom-k', 1, 'M-5'],
      ['lee-a', 1, 'M-2'],
      ['lee-a', 2, 'M-1'],
      ['unassigned', 1, 'M-4'],
    ]);
  });
});
