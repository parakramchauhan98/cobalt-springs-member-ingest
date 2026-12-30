#!/usr/bin/env -S node
import type { Contract as End } from '../../snapshots/2b3d3e7dbfa968186523464cfab3b911ca3261b23e49cd59581c3f4d1aeff41f/contract';
import endContract from '../../snapshots/2b3d3e7dbfa968186523464cfab3b911ca3261b23e49cd59581c3f4d1aeff41f/contract.json' with { type: 'json' };
import {
  Migration,
  MigrationCLI,
  checkExpression,
  col,
  fn,
  primaryKey,
  sql,
} from '@prisma/orm-postgres/migration';

export default class M extends Migration<never, End> {
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.createSchema({ schema: 'public' }),
      this.createTable({
        schema: 'public',
        table: 'api_keys',
        columns: [
          col('id', 'SERIAL', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('keyHash', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('role', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('tenantId', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'call_list_entries',
        columns: [
          col('careManagerKey', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('goldenId', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('rank', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('reasons', 'text[]', {
            notNull: true,
            codecRef: { codecId: 'pg/text@1', many: true },
          }),
          col('runId', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('tenantId', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [
          primaryKey(['tenantId', 'runId', 'careManagerKey', 'rank']),
          checkExpression(
            'call_list_entries_reasons_elem_not_null_3036d3dd',
            sql`array_position("reasons", NULL) IS NULL`,
          ),
        ],
      }),
      this.createTable({
        schema: 'public',
        table: 'golden_members',
        columns: [
          col('birthYear', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('careManager', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('careManagerKey', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('deceasedDate', 'date', { codecRef: { codecId: 'pg/date-string@1' } }),
          col('doNotContact', 'bool', { notNull: true, codecRef: { codecId: 'pg/bool@1' } }),
          col('exclusion', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('firstName', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('flags', 'text[]', { notNull: true, codecRef: { codecId: 'pg/text@1', many: true } }),
          col('goldenId', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('lastContactAt', 'timestamptz(3)', {
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('lastContactOutcome', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('lastName', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('lastNameKey', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('openGaps', 'text[]', {
            notNull: true,
            codecRef: { codecId: 'pg/text@1', many: true },
          }),
          col('phone', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('phonePermitted', 'bool', { notNull: true, codecRef: { codecId: 'pg/bool@1' } }),
          col('preferredLanguage', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('provenance', 'jsonb', { notNull: true, codecRef: { codecId: 'pg/jsonb@1' } }),
          col('riskTier', 'int4', { codecRef: { codecId: 'pg/int4@1' } }),
          col('sex', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('smsPermitted', 'bool', { notNull: true, codecRef: { codecId: 'pg/bool@1' } }),
          col('tenantId', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [
          primaryKey(['tenantId', 'goldenId']),
          checkExpression(
            'golden_members_flags_elem_not_null_b0673ba3',
            sql`array_position("flags", NULL) IS NULL`,
          ),
          checkExpression(
            'golden_members_openGaps_elem_not_null_f7fb72e5',
            sql`array_position("openGaps", NULL) IS NULL`,
          ),
        ],
      }),
      this.createTable({
        schema: 'public',
        table: 'ingest_runs',
        columns: [
          col('failureCode', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('finishedAt', 'timestamptz(3)', {
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('snapshotDate', 'date', { codecRef: { codecId: 'pg/date-string@1' } }),
          col('source', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('startedAt', 'timestamptz(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('stats', 'jsonb', { notNull: true, codecRef: { codecId: 'pg/jsonb@1' } }),
          col('status', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('tenantId', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'member_links',
        columns: [
          col('goldenId', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('mbrId', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('tenantId', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [primaryKey(['tenantId', 'mbrId'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'merge_reviews',
        columns: [
          col('mbrIdA', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('mbrIdB', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('reason', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('tenantId', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [primaryKey(['tenantId', 'mbrIdA', 'mbrIdB'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'raw_records',
        columns: [
          col('contentHash', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('firstRunId', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('id', 'BIGSERIAL', { notNull: true, codecRef: { codecId: 'pg/int8@1' } }),
          col('kind', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('observedOn', 'date', { notNull: true, codecRef: { codecId: 'pg/date-string@1' } }),
          col('payload', 'jsonb', { notNull: true, codecRef: { codecId: 'pg/jsonb@1' } }),
          col('recordKey', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('source', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('tenantId', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'rejects',
        columns: [
          col('contentHash', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('createdAt', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('firstRunId', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('id', 'BIGSERIAL', { notNull: true, codecRef: { codecId: 'pg/int8@1' } }),
          col('kind', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('locator', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('payload', 'jsonb', { notNull: true, codecRef: { codecId: 'pg/jsonb@1' } }),
          col('reason', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('source', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('tenantId', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'tenants',
        columns: [
          col('createdAt', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('name', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('publishedRunId', 'uuid', { codecRef: { codecId: 'pg/uuid@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.addUnique({
        schema: 'public',
        table: 'api_keys',
        constraint: 'api_keys_keyHash_key',
        columns: ['keyHash'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'raw_records',
        constraint: 'raw_records_tenantId_source_kind_recordKey_observedOn_contentHa',
        columns: ['tenantId', 'source', 'kind', 'recordKey', 'observedOn', 'contentHash'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'rejects',
        constraint: 'rejects_tenantId_source_kind_contentHash_key',
        columns: ['tenantId', 'source', 'kind', 'contentHash'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'api_keys',
        index: 'api_keys_tenantId_idx_c93ed4f1',
        columns: ['tenantId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'call_list_entries',
        index: 'call_list_entries_tenantId_idx_c93ed4f1',
        columns: ['tenantId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'golden_members',
        index: 'golden_members_tenantId_careManagerKey_goldenId_idx_a19f5b1b',
        columns: ['tenantId', 'careManagerKey', 'goldenId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'golden_members',
        index: 'golden_members_tenantId_idx_c93ed4f1',
        columns: ['tenantId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'golden_members',
        index: 'golden_members_tenantId_lastNameKey_goldenId_idx_333db0f4',
        columns: ['tenantId', 'lastNameKey', 'goldenId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'ingest_runs',
        index: 'ingest_runs_tenantId_idx_c93ed4f1',
        columns: ['tenantId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'ingest_runs',
        index: 'ingest_runs_tenantId_startedAt_idx_ca7d38f3',
        columns: ['tenantId', { name: 'startedAt', direction: 'desc' }],
      }),
      this.createIndex({
        schema: 'public',
        table: 'member_links',
        index: 'member_links_tenantId_goldenId_idx_91a39a6c',
        columns: ['tenantId', 'goldenId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'member_links',
        index: 'member_links_tenantId_idx_c93ed4f1',
        columns: ['tenantId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'merge_reviews',
        index: 'merge_reviews_tenantId_idx_c93ed4f1',
        columns: ['tenantId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'raw_records',
        index: 'raw_records_tenantId_idx_c93ed4f1',
        columns: ['tenantId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'rejects',
        index: 'rejects_tenantId_idx_c93ed4f1',
        columns: ['tenantId'],
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'api_keys',
        foreignKey: {
          name: 'api_keys_tenantId_fkey',
          columns: ['tenantId'],
          references: { schema: 'public', table: 'tenants', columns: ['id'] },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'call_list_entries',
        foreignKey: {
          name: 'call_list_entries_tenantId_fkey',
          columns: ['tenantId'],
          references: { schema: 'public', table: 'tenants', columns: ['id'] },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'golden_members',
        foreignKey: {
          name: 'golden_members_tenantId_fkey',
          columns: ['tenantId'],
          references: { schema: 'public', table: 'tenants', columns: ['id'] },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'ingest_runs',
        foreignKey: {
          name: 'ingest_runs_tenantId_fkey',
          columns: ['tenantId'],
          references: { schema: 'public', table: 'tenants', columns: ['id'] },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'member_links',
        foreignKey: {
          name: 'member_links_tenantId_fkey',
          columns: ['tenantId'],
          references: { schema: 'public', table: 'tenants', columns: ['id'] },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'merge_reviews',
        foreignKey: {
          name: 'merge_reviews_tenantId_fkey',
          columns: ['tenantId'],
          references: { schema: 'public', table: 'tenants', columns: ['id'] },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'raw_records',
        foreignKey: {
          name: 'raw_records_tenantId_fkey',
          columns: ['tenantId'],
          references: { schema: 'public', table: 'tenants', columns: ['id'] },
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'rejects',
        foreignKey: {
          name: 'rejects_tenantId_fkey',
          columns: ['tenantId'],
          references: { schema: 'public', table: 'tenants', columns: ['id'] },
        },
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
