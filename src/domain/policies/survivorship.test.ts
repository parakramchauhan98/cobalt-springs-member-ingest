import { describe, expect, it } from 'vitest';
import { member, permutations } from '../../../test/builders.ts';
import { latestVersions, survive } from './survivorship.ts';

const older = member({ mbrId: 'M-1', observedOn: '2026-12-21' });
const newer = member({ mbrId: 'M-2', observedOn: '2026-12-22' });

describe('survivorship', () => {
  it('takes values from the newest event, whatever order records arrive in', () => {
    const records = [
      { ...older, careManager: 'Old M.', riskTier: 4 },
      { ...newer, careManager: 'New M.', riskTier: 1 },
      member({ mbrId: 'M-3', observedOn: '2026-12-20', careManager: 'Oldest M.' }),
    ];
    for (const order of permutations(records)) {
      expect(survive(order)).toMatchObject({
        careManager: 'New M.',
        riskTier: 1,
        fieldFrom: { careManager: 'M-2' },
      });
    }
  });

  it('does not let a missing value replace a known one', () => {
    const result = survive([
      { ...older, phone: '(555) 555-0101' },
      { ...newer, phone: null },
    ]);
    expect(result.phone).toBe('(555) 555-0101');
  });

  it('keeps an older opt-out, contact limit and date of death', () => {
    const result = survive([
      { ...older, doNotContact: true, phonePermitted: false, deceasedDate: '2026-11-01' },
      newer,
    ]);
    expect(result).toMatchObject({
      doNotContact: true,
      phonePermitted: false,
      deceasedDate: '2026-11-01',
    });
  });

  it('drops a gap that the newest event no longer reports', () => {
    const result = survive([
      { ...older, openGaps: ['BCS-E', 'COL-E'] },
      { ...newer, openGaps: ['COL-E'] },
    ]);
    expect(result.openGaps).toEqual(['COL-E']);
  });

  it('on a tie keeps every gap, picks the lowest ID and flags the conflict', () => {
    const records = [
      member({ mbrId: 'M-2', careManager: 'Beta', openGaps: ['COL-E'] }),
      member({ mbrId: 'M-1', careManager: 'Alpha', openGaps: ['BCS-E'] }),
    ];
    for (const order of permutations(records)) {
      expect(survive(order)).toMatchObject({
        careManager: 'Alpha',
        openGaps: ['BCS-E', 'COL-E'],
        flags: ['care_manager_conflict', 'gaps_conflict'],
      });
    }
  });

  it('uses the last contact time to order records from the same snapshot', () => {
    const records = [
      member({ mbrId: 'M-1', lastContactAt: '2026-12-01T00:00:00.000Z', careManager: 'Old' }),
      member({ mbrId: 'M-2', lastContactAt: '2026-12-20T00:00:00.000Z', careManager: 'New' }),
    ];
    for (const order of permutations(records)) expect(survive(order).careManager).toBe('New');
  });

  it('keeps every gap reported in the same snapshot, whoever was called last', () => {
    const result = survive([
      member({ mbrId: 'M-1', lastContactAt: '2026-12-20T00:00:00.000Z', openGaps: ['COL-E'] }),
      member({ mbrId: 'M-2', lastContactAt: null, openGaps: ['BCS-E'] }),
    ]);
    expect(result).toMatchObject({ openGaps: ['BCS-E', 'COL-E'], flags: ['gaps_conflict'] });
  });

  it('takes the contact date and outcome from the same call', () => {
    const result = survive([
      { ...older, lastContactAt: '2026-12-10T00:00:00.000Z', lastContactOutcome: 'reached' },
      { ...newer, lastContactAt: '2026-12-01T00:00:00.000Z', lastContactOutcome: 'voicemail' },
    ]);
    expect(result).toMatchObject({
      lastContactAt: '2026-12-10T00:00:00.000Z',
      lastContactOutcome: 'reached',
    });
  });
});

describe('versions of one vendor record', () => {
  it('uses the newest version but remembers an earlier date of death', () => {
    const versions = [
      member({ observedOn: '2026-12-01', deceasedDate: '2026-11-30', riskTier: 1 }),
      member({ observedOn: '2026-12-22', deceasedDate: null, riskTier: 3 }),
    ];
    for (const order of permutations(versions)) {
      expect(latestVersions(order)).toEqual([
        member({ observedOn: '2026-12-22', deceasedDate: '2026-11-30', riskTier: 3 }),
      ]);
    }
  });

  it('honours an explicit opt back in from the same record', () => {
    const [latest] = latestVersions([
      member({ observedOn: '2026-12-01', doNotContact: true }),
      member({ observedOn: '2026-12-22', doNotContact: false }),
    ]);
    expect(latest?.doNotContact).toBe(false);
  });

  it('keeps the opt-out when two versions with the same event time disagree', () => {
    // An earlier field differs too, so text order cannot give the right answer by luck.
    const versions = [
      member({ careManager: 'A', doNotContact: true }),
      member({ careManager: 'Z', doNotContact: false }),
      member({ careManager: 'M', doNotContact: false }),
    ];
    for (const order of permutations(versions)) {
      expect(latestVersions(order)[0]?.doNotContact).toBe(true);
    }
  });

  it('keeps every gap and the strictest preference when a snapshot is sent twice', () => {
    const versions = [
      member({ careManager: 'A', phonePermitted: false, openGaps: ['BCS-E', 'COL-E'] }),
      member({ careManager: 'Z', phonePermitted: true, openGaps: ['COL-E'] }),
    ];
    for (const order of permutations(versions)) {
      expect(latestVersions(order)).toMatchObject([
        { phonePermitted: false, openGaps: ['BCS-E', 'COL-E'] },
      ]);
    }
  });

  it('does not let a blank in a newer version erase a known phone', () => {
    const [latest] = latestVersions([
      member({ observedOn: '2026-12-01' }),
      member({ observedOn: '2026-12-22', phone: null }),
    ]);
    expect(latest?.phone).toBe('(555) 555-0101');
  });
});
