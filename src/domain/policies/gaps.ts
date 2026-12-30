import type { Claim, Measure } from '../types.ts';

/**
 * Is this gap still open? (K9)
 *
 * A claim for the same person and measure closes a gap when the service date
 * is after the snapshot that reported the gap. A claim on or before it is
 * suspicious, because the vendor should already have counted it. The gap stays
 * open and is flagged. The claim's free-text note is never used to decide.
 */

export type GapResult = {
  open: Measure[];
  closed: { measure: Measure; serviceDate: string }[];
  needsReview: boolean;
};

export function applyClaims(
  openGaps: readonly Measure[],
  snapshotDate: string,
  claims: readonly Claim[],
): GapResult {
  const result: GapResult = { open: [], closed: [], needsReview: false };
  for (const measure of openGaps) {
    const dates = claims.filter((c) => c.code === measure).map((c) => c.serviceDate);
    const serviceDate = dates.filter((d) => d > snapshotDate).sort()[0];
    if (serviceDate) {
      result.closed.push({ measure, serviceDate });
      continue;
    }
    result.open.push(measure);
    if (dates.length > 0) result.needsReview = true;
  }
  return result;
}
