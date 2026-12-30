import type { MemberRow, RunSummary } from '../db/queries.ts';
import type { Provenance } from '../domain/types.ts';

/** What leaves the service. Fields are listed one by one, so nothing new leaks by default. */

export function presentMember(row: MemberRow) {
  const provenance = row.provenance as unknown as Provenance;
  return {
    goldenId: row.goldenId,
    firstName: row.firstName,
    lastName: row.lastName,
    sex: row.sex,
    birthYear: row.birthYear,
    phone: row.phone,
    preferredLanguage: row.preferredLanguage,
    careManager: row.careManager,
    riskTier: row.riskTier,
    openGaps: row.openGaps,
    lastContactAt: row.lastContactAt,
    lastContactOutcome: row.lastContactOutcome,
    contact: {
      callable: row.exclusion === null,
      excludedBecause: row.exclusion,
      doNotContact: row.doNotContact,
      phonePermitted: row.phonePermitted,
      smsPermitted: row.smsPermitted,
    },
    deceasedDate: row.deceasedDate,
    flags: row.flags,
    provenance: {
      vendorIds: provenance.sources,
      asOf: provenance.newestObservedOn,
      conflictsResolvedFrom: provenance.fieldFrom,
      gapsClosedByClaim: provenance.gapsClosedByClaim,
    },
  };
}

/** Only what a care manager needs to make the call. */
export function presentCall(entry: {
  rank: number;
  reasons: readonly string[];
  member: MemberRow;
}) {
  const { member } = entry;
  return {
    rank: entry.rank,
    reasons: entry.reasons,
    goldenId: member.goldenId,
    firstName: member.firstName,
    lastName: member.lastName,
    phone: member.phone,
    preferredLanguage: member.preferredLanguage,
    openGaps: member.openGaps,
    riskTier: member.riskTier,
    lastContactAt: member.lastContactAt,
    lastContactOutcome: member.lastContactOutcome,
    flags: member.flags,
  };
}

export function presentRun(run: RunSummary) {
  return {
    runId: run.id,
    source: run.source,
    status: run.status,
    snapshotDate: run.snapshotDate,
    startedAt: run.startedAt,
    finishedAt: run.finishedAt,
    failureCode: run.failureCode,
    stats: run.stats,
  };
}
