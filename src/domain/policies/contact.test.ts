import { describe, expect, it } from 'vitest';
import { type ContactFacts, exclusionFor } from './contact.ts';

const callable: ContactFacts = {
  deceasedDate: null,
  doNotContact: false,
  phonePermitted: true,
  phone: '(555) 555-0101',
  openGaps: ['COL-E'],
  possibleDuplicateIsBlocked: false,
};

describe('contact', () => {
  it('allows a call when nothing prevents it', () => {
    expect(exclusionFor(callable)).toBeNull();
  });

  it.each([
    ['deceased', { deceasedDate: '2026-12-01' }],
    ['opted_out', { doNotContact: true }],
    // The export has rows that say do-not-contact and phone: true. The opt-out wins.
    ['opted_out', { doNotContact: true, phonePermitted: true }],
    ['awaiting_review', { possibleDuplicateIsBlocked: true }],
    ['phone_not_permitted', { phonePermitted: false }],
    ['no_phone', { phone: null }],
    ['no_open_gaps', { openGaps: [] }],
  ] as const)('excludes as %s', (reason, facts) => {
    expect(exclusionFor({ ...callable, ...facts } as ContactFacts)).toBe(reason);
  });
});
