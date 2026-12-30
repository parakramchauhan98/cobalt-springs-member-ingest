import { describe, expect, it } from 'vitest';
import { checkPages, contentHash, ExportError, parseClaim, parseMember } from './parse.ts';

const vendorRow = {
  mbr_id: 'M-1',
  first_name: 'Dana',
  last_name: 'Example',
  sex: 'F',
  birth_year: 1960,
  preferred_language: 'en',
  phone: '(555) 555-0101',
  care_manager: 'Lee A.',
  risk_tier: 2,
  open_gaps: ['COL-E'],
  last_contact_at: '2026-10-01T12:00:00+02:00',
  last_contact_outcome: 'reached',
  contact_prefs: { phone: true, sms: false, do_not_contact: false },
  deceased_date: null,
};
const parse = (overrides: object) =>
  parseMember({ ...vendorRow, ...overrides }, '2026-12-22', 'p1#0');
const reasonOf = (row: ReturnType<typeof parseMember>) => (row.ok ? null : row.reason);

describe('member rows', () => {
  it('normalises contact times to UTC', () => {
    const row = parse({});
    expect(row.ok && row.value.lastContactAt).toBe('2026-10-01T10:00:00.000Z');
  });

  it.each([
    [{ mbr_id: '' }, 'mbr_id: too_small'],
    [{ last_name: undefined }, 'last_name: invalid_type'],
    [{ birth_year: 'unknown' }, 'birth_year: invalid_type'],
    [{ open_gaps: ['XYZ'] }, 'open_gaps: invalid_value'],
    [{ deceased_date: '2026-02-30' }, 'deceased_date: invalid_format'],
    [{ contact_prefs: { phone: true, sms: true } }, 'contact_prefs.do_not_contact: invalid_type'],
  ])('rejects %j', (overrides, reason) => {
    expect(reasonOf(parse(overrides))).toBe(reason);
  });

  it('rejects something that is not an object', () => {
    expect(reasonOf(parseMember('oops', '2026-12-22', 'p1#0'))).toBe('record: invalid_type');
  });

  it('accepts fields it does not know, so a vendor addition does not stop the feed', () => {
    expect(parse({ new_vendor_field: 1 }).ok).toBe(true);
  });
});

describe('claims', () => {
  it('rejects a service date after the received date', () => {
    const row = parseClaim(
      { mbr_id: 'M-1', code: 'COL-E', service_date: '2027-01-01', received_date: '2026-12-28' },
      'claims#0',
    );
    expect(row).toMatchObject({ ok: false, reason: 'service_date: after_received_date' });
  });
});

describe('page checks', () => {
  const NOW = new Date('2026-12-28T12:00:00Z');
  const page = (n: number, overrides: object = {}) => ({
    snapshot_date: '2026-12-22',
    page: n,
    page_size: 2,
    total_pages: 3,
    data: n === 3 ? ['x'] : ['x', 'y'],
    ...overrides,
  });

  it('puts shuffled and repeated pages in order', () => {
    const pages = checkPages([page(3), page(1), page(2), page(1)], NOW);
    expect(pages.map((p) => p.page)).toEqual([1, 2, 3]);
  });

  it.each([
    ['no_pages', []],
    ['invalid_page', [{ page: 1 }]],
    ['missing_pages', [page(1), page(3)]],
    ['missing_pages', [page(1), page(2)]],
    ['short_page', [page(1), page(2, { data: ['x'] }), page(3)]],
    ['future_snapshot', [1, 2, 3].map((n) => page(n, { snapshot_date: '2026-12-30' }))],
    ['short_page', [page(1), page(2), page(3, { data: [] })]],
    ['short_page', [page(1), page(2, { page_size: 1, data: ['x'] }), page(3)]],
    ['mixed_snapshots', [page(1), page(2, { snapshot_date: '2026-12-23' }), page(3)]],
    ['conflicting_pages', [page(1), page(1, { data: ['a', 'b'] }), page(2), page(3)]],
  ])('refuses an export with %s', (code, pages) => {
    expect(() => checkPages(pages, NOW)).toThrow(new ExportError(code as ExportError['code']));
  });
});

it('hashes content, not key order', () => {
  expect(contentHash({ a: 1, b: { c: 2, d: [1, 2] } })).toBe(
    contentHash({ b: { d: [1, 2], c: 2 }, a: 1 }),
  );
  expect(contentHash({ a: [1, 2] })).not.toBe(contentHash({ a: [2, 1] }));
});
