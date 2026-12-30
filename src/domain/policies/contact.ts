import { phoneKey } from '../normalise.ts';
import type { Exclusion, GoldenPerson } from '../types.ts';

/**
 * May we call this person? (K5, K6, K7, B13)
 *
 * Returns the first reason not to, or null when they may be called. There is no
 * override: an opted-out or deceased member can never reach a call list.
 */

export type ContactFacts = Pick<
  GoldenPerson,
  'deceasedDate' | 'doNotContact' | 'phonePermitted' | 'phone' | 'openGaps'
> & {
  /**
   * We cannot tell whether they opted out or died: an update for them was
   * refused, or a possible duplicate is itself deceased or opted out.
   */
  statusUncertain: boolean;
};

export function exclusionFor(person: ContactFacts): Exclusion | null {
  if (person.deceasedDate !== null) return 'deceased';
  if (person.doNotContact) return 'opted_out';
  if (person.statusUncertain) return 'awaiting_review';
  if (!person.phonePermitted) return 'phone_not_permitted';
  if (phoneKey(person.phone) === null) return 'no_phone';
  if (person.openGaps.length === 0) return 'no_open_gaps';
  return null;
}
