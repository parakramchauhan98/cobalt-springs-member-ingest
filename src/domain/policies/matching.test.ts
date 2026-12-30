import { describe, expect, it } from 'vitest';
import { member, permutations } from '../../../test/builders.ts';
import { clusterRecords } from './matching.ts';

const ids = (people: { mbrId: string }[][]) =>
  people.map((p) => p.map((r) => r.mbrId).sort()).sort();

describe('matching', () => {
  it.each([
    ['Dolores', 'Lola'],
    ['Patricia', 'Pat'],
    ['Katherine', 'Kate'],
    ['William', 'Bill'],
    ['Bill', 'Will'],
    ['JOSÉ', 'jose'],
  ])('merges %s and %s', (first, second) => {
    const records = [member({ firstName: first }), member({ mbrId: 'M-2', firstName: second })];
    expect(clusterRecords(records)).toMatchObject({ people: [{ length: 2 }], reviews: [] });
  });

  it('ignores case, accents, punctuation and phone format', () => {
    const { people } = clusterRecords([
      member({ lastName: "O'Neíl", phone: '(555) 555-0101' }),
      member({ mbrId: 'M-2', lastName: 'ONEIL', phone: '+1 555.555.0101' }),
    ]);
    expect(people).toHaveLength(1);
  });

  it('keeps twins who share a phone apart and asks for review', () => {
    const { people, reviews } = clusterRecords([
      member({ firstName: 'Mary' }),
      member({ mbrId: 'M-2', firstName: 'Martha' }),
    ]);
    expect(people).toHaveLength(2);
    expect(reviews).toEqual([{ mbrIdA: 'M-1', mbrIdB: 'M-2', reason: 'first_name_differs' }]);
  });

  it.each([
    ['Jonathan', 'Nathan'],
    ['Margaret', 'Rita'],
    ['Dolores', 'Lori'],
    ['William', 'Liam'],
  ])('keeps %s and %s apart, as each is a name in its own right', (first, second) => {
    const records = [member({ firstName: first }), member({ mbrId: 'M-2', firstName: second })];
    expect(clusterRecords(records)).toMatchObject({ people: [{ length: 1 }, { length: 1 }] });
  });

  it('keeps records apart when sex conflicts, even with the same name', () => {
    const { people, reviews } = clusterRecords([
      member({ firstName: 'Pat', sex: 'F' }),
      member({ mbrId: 'M-2', firstName: 'Pat', sex: 'M' }),
    ]);
    expect(people).toHaveLength(2);
    expect(reviews[0]?.reason).toBe('sex_differs');
  });

  it('treats an unknown sex as no conflict', () => {
    expect(clusterRecords([member(), member({ mbrId: 'M-2', sex: null })]).people).toHaveLength(1);
  });

  it('merges nobody when a nickname fits two different people', () => {
    const records = [
      member({ mbrId: 'M-1', firstName: 'Patricia', sex: null }),
      member({ mbrId: 'M-2', firstName: 'Pat', sex: null }),
      member({ mbrId: 'M-3', firstName: 'Patrick', sex: null }),
    ];
    for (const order of permutations(records)) {
      const { people, reviews } = clusterRecords(order);
      expect(ids(people)).toEqual([['M-1'], ['M-2'], ['M-3']]);
      expect(reviews).toHaveLength(3);
    }
  });

  it.each([null, '', '555-0101', '(000) 000-0000'])('never merges on phone %j', (phone) => {
    expect(
      clusterRecords([member({ phone }), member({ mbrId: 'M-2', phone })]).people,
    ).toHaveLength(2);
  });

  it('does not treat a phone shared with an unrelated person as a match', () => {
    const { people, reviews } = clusterRecords([
      member(),
      member({ mbrId: 'M-2', lastName: 'Other' }),
    ]);
    expect(people).toHaveLength(2);
    expect(reviews).toEqual([]);
  });
});
