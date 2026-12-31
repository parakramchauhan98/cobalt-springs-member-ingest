import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { Db } from '../../db/client.ts';
import { getCallableMembers, type MemberRow } from '../../db/queries.ts';
import { slug } from '../../domain/normalise.ts';
import {
  deadlineWeight,
  measureYearOn,
  rankToday,
  type TodayEntry,
} from '../../domain/policies/today.ts';
import type { Flag, Measure, Provenance } from '../../domain/types.ts';
import type { Config } from '../../platform/config.ts';
import { callerOf } from '../auth.ts';
import { parseInput } from '../errors.ts';
import { presentCall } from '../present.ts';
import { loadPublishedList } from '../published-list.ts';
import { CareManagerParams } from './care-managers.ts';

export type TodayConfig = Pick<
  Config,
  'STALE_AFTER_HOURS' | 'STALE_SNAPSHOT_DAYS' | 'DEADLINE_WEIGHTING' | 'MEASURE_YEAR_END'
>;

const CALLS_A_DAY = 20;
/** Simulates another day. Without it, today in Virginia, where the care managers are. */
const Query = z.strictObject({ asOf: z.iso.date().optional() });

export function todayRoutes(app: FastifyInstance, db: Db, config: TodayConfig): void {
  // Ranks the stored golden records on each request, so it needs no new ingest.
  app.get('/care-managers/:careManager/today', async (request) => {
    const { tenantId } = callerOf(request);
    const careManager = slug(parseInput(CareManagerParams, request.params).careManager);
    const { asOf = todayInVirginia() } = parseInput(Query, request.query);

    const list = await loadPublishedList(db, tenantId, config);
    const endsOn = config.MEASURE_YEAR_END ?? `${list.snapshotDate.slice(0, 4)}-12-31`;
    const measureYear = measureYearOn(asOf, endsOn);
    const enabled = config.DEADLINE_WEIGHTING === 'on';
    const weight = enabled ? deadlineWeight(measureYear) : 0;

    const members = (await getCallableMembers(db, tenantId, careManager)).map(toFacts);
    const { calls, verifyPhoneFirst } = rankToday(members, { asOf, weight, limit: CALLS_A_DAY });
    return {
      careManager,
      asOf,
      measureYear,
      deadlineWeighting: { enabled, weight },
      list,
      items: calls.map(present),
      verifyPhoneFirst: verifyPhoneFirst.map(present),
    };
  });
}

type Facts = ReturnType<typeof toFacts>;

function toFacts(row: MemberRow) {
  return {
    row,
    mbrIds: (row.provenance as unknown as Provenance).sources,
    riskTier: row.riskTier,
    openGaps: [...row.openGaps] as Measure[],
    lastContactAt: row.lastContactAt?.toISOString() ?? null,
    lastContactOutcome: row.lastContactOutcome,
    flags: [...row.flags] as Flag[],
  };
}

function present({ person, rank, score, reasons }: TodayEntry<Facts>) {
  return { score, ...presentCall({ rank, reasons, member: person.row }) };
}

function todayInVirginia(): string {
  // en-CA formats a date as YYYY-MM-DD.
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date());
}
