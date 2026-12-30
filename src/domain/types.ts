export const MEASURES = ['COL-E', 'BCS-E'] as const;
export type Measure = (typeof MEASURES)[number];

/** One vendor row, validated. Dates are ISO strings, so they sort as text. */
export type MemberRecord = {
  mbrId: string;
  /** Snapshot date of the export this row came from. */
  observedOn: string;
  firstName: string;
  lastName: string;
  sex: string | null;
  birthYear: number;
  preferredLanguage: string | null;
  phone: string | null;
  careManager: string | null;
  riskTier: number | null;
  openGaps: Measure[];
  lastContactAt: string | null;
  lastContactOutcome: string | null;
  doNotContact: boolean;
  phonePermitted: boolean;
  smsPermitted: boolean;
  deceasedDate: string | null;
};

export type Claim = {
  mbrId: string;
  code: string;
  serviceDate: string;
  receivedDate: string;
};

export type Exclusion =
  | 'deceased'
  | 'opted_out'
  | 'awaiting_review'
  | 'no_phone'
  | 'phone_not_permitted'
  | 'no_open_gaps';

export type Flag =
  | 'shared_phone'
  | 'verify_phone'
  | 'care_manager_conflict'
  | 'gaps_conflict'
  | 'no_care_manager'
  | 'possible_duplicate'
  | 'rejected_update'
  | 'too_many_matches'
  | 'not_in_latest_export'
  | 'claim_needs_review'
  | 'bcs_e_over_age'
  | 'bcs_e_sex_mismatch';

export type GoldenPerson = Omit<MemberRecord, 'mbrId' | 'observedOn'> & {
  /** Every vendor ID for this person, sorted. */
  mbrIds: string[];
  exclusion: Exclusion | null;
  flags: Flag[];
  /** Which vendor ID supplied each conflicting value, and which claims closed gaps. */
  provenance: Provenance;
};

export type Provenance = {
  sources: string[];
  newestObservedOn: string;
  fieldFrom: Record<string, string>;
  gapsClosedByClaim: { measure: Measure; serviceDate: string }[];
};
