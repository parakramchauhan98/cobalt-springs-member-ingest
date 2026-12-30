import { createHash } from 'node:crypto';
import { z } from 'zod';
import { type Claim, MEASURES, type MemberRecord } from '../domain/types.ts';
import { isStorableJson } from '../platform/text.ts';

// Longer than any real value, and short enough for every database index.
const text = z.string().trim().min(1).max(200);
const optionalText = z
  .string()
  .max(200)
  .nullish()
  .transform((v) => v?.trim() || null);

const PageSchema = z.object({
  snapshot_date: z.iso.date(),
  page: z.number().int().positive(),
  page_size: z.number().int().positive(),
  total_pages: z.number().int().positive(),
  data: z.array(z.unknown()),
});
export type Page = z.infer<typeof PageSchema>;

const MemberSchema = z.object({
  mbr_id: text,
  first_name: text,
  last_name: text,
  sex: optionalText,
  birth_year: z.number().int().min(1900).max(2100),
  preferred_language: optionalText,
  phone: optionalText,
  care_manager: optionalText,
  risk_tier: z.number().int().min(0).max(100).nullish(),
  open_gaps: z.array(z.enum(MEASURES)),
  last_contact_at: z.iso.datetime({ offset: true }).nullish(),
  last_contact_outcome: optionalText,
  // Required: a missing preference must never be read as permission to call.
  contact_prefs: z.object({ phone: z.boolean(), sms: z.boolean(), do_not_contact: z.boolean() }),
  deceased_date: z.iso.date().nullish(),
});

const ClaimSchema = z
  .object({ mbr_id: text, code: text, service_date: z.iso.date(), received_date: z.iso.date() })
  .refine((c) => c.service_date <= c.received_date, {
    path: ['service_date'],
    params: { reason: 'after_received_date' },
  });

export type Kind = 'member' | 'claim';
export type ValidRow<T> = {
  ok: true;
  recordKey: string;
  observedOn: string;
  hash: string;
  payload: unknown;
  value: T;
};
export type RejectedRow = {
  ok: false;
  kind: Kind;
  locator: string;
  reason: string;
  hash: string;
  payload: unknown;
  /** Read leniently, so a member whose update was refused can be put on hold. */
  mbrId: string | null;
};
export type Row<T> = ValidRow<T> | RejectedRow;

export function parseMember(
  payload: unknown,
  snapshotDate: string,
  locator: string,
): Row<MemberRecord> {
  if (!isStorableJson(payload)) return rejectUnstorable('member', locator, payload);
  const hash = contentHash(payload);
  const result = MemberSchema.safeParse(payload);
  if (!result.success) return reject('member', locator, result.error, hash, payload);
  const m = result.data;
  const value: MemberRecord = {
    mbrId: m.mbr_id,
    observedOn: snapshotDate,
    firstName: m.first_name,
    lastName: m.last_name,
    sex: m.sex?.toUpperCase() ?? null,
    birthYear: m.birth_year,
    preferredLanguage: m.preferred_language,
    phone: m.phone,
    careManager: m.care_manager,
    riskTier: m.risk_tier ?? null,
    openGaps: [...new Set(m.open_gaps)],
    // One UTC format, so contact times compare correctly as text.
    lastContactAt: m.last_contact_at ? new Date(m.last_contact_at).toISOString() : null,
    lastContactOutcome: m.last_contact_outcome,
    doNotContact: m.contact_prefs.do_not_contact,
    phonePermitted: m.contact_prefs.phone,
    smsPermitted: m.contact_prefs.sms,
    deceasedDate: m.deceased_date ?? null,
  };
  return { ok: true, recordKey: m.mbr_id, observedOn: snapshotDate, hash, payload, value };
}

export function parseClaim(payload: unknown, locator: string): Row<Claim> {
  if (!isStorableJson(payload)) return rejectUnstorable('claim', locator, payload);
  const hash = contentHash(payload);
  const result = ClaimSchema.safeParse(payload);
  if (!result.success) return reject('claim', locator, result.error, hash, payload);
  const c = result.data;
  return {
    ok: true,
    recordKey: `${c.mbr_id}|${c.code}|${c.service_date}`,
    observedOn: c.received_date,
    hash,
    payload,
    value: {
      mbrId: c.mbr_id,
      code: c.code,
      serviceDate: c.service_date,
      receivedDate: c.received_date,
    },
  };
}

const MIN_REJECTS = 10;
const MAX_REJECT_SHARE = 0.2;

/** Why an export cannot be trusted as a whole. Such a run changes nothing. */
export type ExportProblem =
  | 'invalid_page'
  | 'no_pages'
  | 'mixed_snapshots'
  | 'missing_pages'
  | 'conflicting_pages'
  | 'short_page'
  | 'future_snapshot'
  | 'no_valid_rows'
  | 'too_many_rejects'
  | 'unreadable_file'
  | 'invalid_claims';

export class ExportError extends Error {
  readonly code: ExportProblem;
  constructor(code: ExportProblem) {
    super(`Export refused: ${code}`);
    this.name = 'ExportError';
    this.code = code;
  }
}

/** Checks that every page is present and full, and returns them in page order. */
export function checkPages(rawPages: readonly unknown[], now: Date): Page[] {
  if (rawPages.length === 0) throw new ExportError('no_pages');
  const byNumber = new Map<number, Page>();
  for (const raw of rawPages) {
    const parsed = PageSchema.safeParse(raw);
    if (!parsed.success) throw new ExportError('invalid_page');
    const page = parsed.data;
    const seen = byNumber.get(page.page);
    if (seen && plainHash(seen) !== plainHash(page)) throw new ExportError('conflicting_pages');
    byNumber.set(page.page, page);
  }
  const pages = [...byNumber.values()].sort((a, b) => a.page - b.page);
  const first = pages[0] as Page;
  if (pages.some((p) => p.snapshot_date !== first.snapshot_date)) {
    throw new ExportError('mixed_snapshots');
  }
  // A future date would outrank every real export after it, including opt-outs.
  // One day of slack covers time zones.
  if (first.snapshot_date > isoDate(now.getTime() + 86_400_000)) {
    throw new ExportError('future_snapshot');
  }
  const complete =
    pages.every((p, i) => p.page === i + 1 && p.total_pages === first.total_pages) &&
    pages.length === first.total_pages;
  if (!complete) throw new ExportError('missing_pages');
  // Only the last page may be partly full, and it exists because it has rows. Any
  // other short page means rows were lost.
  const isFull = (p: Page, i: number) =>
    p.page_size === first.page_size &&
    (i < pages.length - 1 ? p.data.length === p.page_size : i === 0 || p.data.length > 0);
  if (!pages.every(isFull)) throw new ExportError('short_page');
  return pages;
}

/** A few bad rows are normal. Many at once mean the format changed, so trust none of it. */
export function checkRejects(received: number, rejected: number): void {
  if (rejected === received) throw new ExportError('no_valid_rows');
  if (rejected >= MIN_REJECTS && rejected / received > MAX_REJECT_SHARE) {
    throw new ExportError('too_many_rejects');
  }
}

export function checkClaims(raw: unknown): unknown[] {
  const parsed = z.object({ data: z.array(z.unknown()) }).safeParse(raw);
  if (!parsed.success) throw new ExportError('invalid_claims');
  return parsed.data.data;
}

/** Same content gives the same hash, whatever the key order. */
export function contentHash(value: unknown): string {
  return createHash('sha256').update(canonicalJson(value)).digest('hex');
}

function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (value && typeof value === 'object') {
    const entries = Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
}

/** For values not yet known to be safe to recurse into. Null when nested too deeply to read. */
function plainHash(value: unknown): string | null {
  try {
    return createHash('sha256').update(JSON.stringify(value)).digest('hex');
  } catch {
    return null;
  }
}

/** The reason names fields and problems only, because rejected values may be PHI. */
function reject(
  kind: Kind,
  locator: string,
  error: z.ZodError,
  hash: string,
  payload: unknown,
): RejectedRow {
  const reasons = error.issues.map((issue) => {
    const custom = issue.code === 'custom' ? (issue.params?.reason as string) : issue.code;
    return `${issue.path.filter((p) => typeof p === 'string').join('.') || 'record'}: ${custom}`;
  });
  const reason = [...new Set(reasons)].join('; ');
  return { ok: false, kind, locator, reason, hash, payload, mbrId: readMbrId(payload) };
}

/** The payload is left empty, because the database could not hold it. */
function rejectUnstorable(kind: Kind, locator: string, payload: unknown): RejectedRow {
  const hash = plainHash(payload) ?? plainHash(locator) ?? '';
  const reason = 'record: unreadable text or too deeply nested';
  return { ok: false, kind, locator, reason, hash, payload: {}, mbrId: readMbrId(payload) };
}

function readMbrId(payload: unknown): string | null {
  const id = (payload as { mbr_id?: unknown } | null)?.mbr_id;
  const parsed = text.safeParse(id);
  return parsed.success && isStorableJson(parsed.data) ? parsed.data : null;
}

function isoDate(time: number): string {
  return new Date(time).toISOString().slice(0, 10);
}
