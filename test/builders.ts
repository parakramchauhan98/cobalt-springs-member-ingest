import type { Claim, MemberRecord } from '../src/domain/types.ts';

export function member(overrides: Partial<MemberRecord> = {}): MemberRecord {
  return {
    mbrId: 'M-1',
    observedOn: '2026-12-22',
    firstName: 'Dana',
    lastName: 'Example',
    sex: 'F',
    birthYear: 1960,
    preferredLanguage: 'en',
    phone: '(555) 555-0101',
    careManager: 'Lee A.',
    riskTier: 2,
    openGaps: ['COL-E'],
    lastContactAt: null,
    lastContactOutcome: null,
    doNotContact: false,
    phonePermitted: true,
    smsPermitted: true,
    deceasedDate: null,
    ...overrides,
  };
}

export function claim(overrides: Partial<Claim> = {}): Claim {
  return {
    mbrId: 'M-1',
    code: 'COL-E',
    serviceDate: '2026-12-24',
    receivedDate: '2026-12-26',
    ...overrides,
  };
}

/** Every ordering for small inputs. */
export function permutations<T>(items: readonly T[]): T[][] {
  if (items.length <= 1) return [[...items]];
  return items.flatMap((item, i) =>
    permutations([...items.slice(0, i), ...items.slice(i + 1)]).map((rest) => [item, ...rest]),
  );
}
