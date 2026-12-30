#!/usr/bin/env -S node
import type { Contract as Start } from '../../snapshots/2b3d3e7dbfa968186523464cfab3b911ca3261b23e49cd59581c3f4d1aeff41f/contract';
import startContract from '../../snapshots/2b3d3e7dbfa968186523464cfab3b911ca3261b23e49cd59581c3f4d1aeff41f/contract.json' with { type: 'json' };
import type { Contract as End } from '../../snapshots/31a16005a0e212ce11cb8ba096f62e51f47a4fa95d3cea1ffc1b7445e56e38e5/contract';
import endContract from '../../snapshots/31a16005a0e212ce11cb8ba096f62e51f47a4fa95d3cea1ffc1b7445e56e38e5/contract.json' with { type: 'json' };
import { Migration, MigrationCLI } from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.dropIndex({
        schema: 'public',
        table: 'call_list_entries',
        index: 'call_list_entries_tenantId_idx_c93ed4f1',
      }),
      this.dropIndex({
        schema: 'public',
        table: 'golden_members',
        index: 'golden_members_tenantId_idx_c93ed4f1',
      }),
      this.dropIndex({
        schema: 'public',
        table: 'ingest_runs',
        index: 'ingest_runs_tenantId_idx_c93ed4f1',
      }),
      this.dropIndex({
        schema: 'public',
        table: 'member_links',
        index: 'member_links_tenantId_idx_c93ed4f1',
      }),
      this.dropIndex({
        schema: 'public',
        table: 'merge_reviews',
        index: 'merge_reviews_tenantId_idx_c93ed4f1',
      }),
      this.dropIndex({
        schema: 'public',
        table: 'raw_records',
        index: 'raw_records_tenantId_idx_c93ed4f1',
      }),
      this.dropIndex({
        schema: 'public',
        table: 'rejects',
        index: 'rejects_tenantId_idx_c93ed4f1',
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
