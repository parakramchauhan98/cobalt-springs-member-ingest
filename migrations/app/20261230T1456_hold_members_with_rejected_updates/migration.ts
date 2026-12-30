#!/usr/bin/env -S node
import type { Contract as Start } from '../../snapshots/31a16005a0e212ce11cb8ba096f62e51f47a4fa95d3cea1ffc1b7445e56e38e5/contract';
import startContract from '../../snapshots/31a16005a0e212ce11cb8ba096f62e51f47a4fa95d3cea1ffc1b7445e56e38e5/contract.json' with { type: 'json' };
import type { Contract as End } from '../../snapshots/927f0a3c978b8871b71174c73cde711eae8c4c5ca38c580188e8ce06034ff639/contract';
import endContract from '../../snapshots/927f0a3c978b8871b71174c73cde711eae8c4c5ca38c580188e8ce06034ff639/contract.json' with { type: 'json' };
import { Migration, MigrationCLI, col } from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.dropConstraint({
        schema: 'public',
        table: 'rejects',
        constraint: 'rejects_tenantId_source_kind_contentHash_key',
      }),
      this.addColumn({
        schema: 'public',
        table: 'rejects',
        column: col('mbrId', 'text', { codecRef: { codecId: 'pg/text@1' } }),
      }),
      this.addColumn({
        schema: 'public',
        table: 'rejects',
        column: col('observedOn', 'date', { codecRef: { codecId: 'pg/date-string@1' } }),
      }),
      this.addUnique({
        schema: 'public',
        table: 'rejects',
        constraint: 'rejects_tenantId_source_kind_observedOn_contentHash_key',
        columns: ['tenantId', 'source', 'kind', 'observedOn', 'contentHash'],
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
