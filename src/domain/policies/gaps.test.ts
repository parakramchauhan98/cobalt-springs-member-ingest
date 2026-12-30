import { describe, expect, it } from 'vitest';
import { claim } from '../../../test/builders.ts';
import { applyClaims } from './gaps.ts';

const SNAPSHOT = '2026-12-22';

describe('gaps', () => {
  it('closes only the measure on the claim', () => {
    expect(applyClaims(['BCS-E', 'COL-E'], SNAPSHOT, [claim({ code: 'BCS-E' })])).toEqual({
      open: ['COL-E'],
      closed: [{ measure: 'BCS-E', serviceDate: '2026-12-24' }],
      needsReview: false,
    });
  });

  it.each(['FLU', 'AWV'])('ignores %s claims', (code) => {
    expect(applyClaims(['COL-E'], SNAPSHOT, [claim({ code })])).toMatchObject({
      open: ['COL-E'],
      needsReview: false,
    });
  });

  it.each(['2026-12-22', '2026-12-01'])('keeps the gap open and flags service on %s', (date) => {
    expect(applyClaims(['COL-E'], SNAPSHOT, [claim({ serviceDate: date })])).toEqual({
      open: ['COL-E'],
      closed: [],
      needsReview: true,
    });
  });

  it('closes on the first day after the snapshot', () => {
    const { open } = applyClaims(['COL-E'], SNAPSHOT, [claim({ serviceDate: '2026-12-23' })]);
    expect(open).toEqual([]);
  });
});
