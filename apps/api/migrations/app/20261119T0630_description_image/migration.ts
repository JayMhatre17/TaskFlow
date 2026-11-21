#!/usr/bin/env -S node
import type { Contract as Start } from '../../snapshots/7bafe0ba3f6d6e3e2c44537cd745deebc7120fcf8f02e0664508e281eec2c750/contract';
import startContract from '../../snapshots/7bafe0ba3f6d6e3e2c44537cd745deebc7120fcf8f02e0664508e281eec2c750/contract.json' with { type: 'json' };
import type { Contract as End } from '../../snapshots/9ac92238e7d1e6f6552980e37e7e3e17eb9590bbc69e4bddc319b9ae22c65dc8/contract';
import endContract from '../../snapshots/9ac92238e7d1e6f6552980e37e7e3e17eb9590bbc69e4bddc319b9ae22c65dc8/contract.json' with { type: 'json' };
import {
  Migration,
  MigrationCLI,
  checkExpression,
  col,
  fn,
  lit,
  primaryKey,
} from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.createTable({
        schema: 'public',
        table: 'descriptionImage',
        columns: [
          col('createdAt', 'timestamptz', {
            notNull: true,
            default: fn('now()'),
            codecRef: { codecId: 'pg/timestamptz-string@1' },
          }),
          col('draftExpiresAt', 'timestamptz', {
            codecRef: { codecId: 'pg/timestamptz-string@1' },
          }),
          col('draftProjectId', 'int4', { codecRef: { codecId: 'pg/int4@1' } }),
          col('id', 'SERIAL', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('mimeType', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('originalFilename', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('orphanedAt', 'timestamptz', { codecRef: { codecId: 'pg/timestamptz-string@1' } }),
          col('projectId', 'int4', { codecRef: { codecId: 'pg/int4@1' } }),
          col('sizeBytes', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('state', 'text', {
            notNull: true,
            default: lit('UPLOADING'),
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('storageKey', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('target', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('taskId', 'int4', { codecRef: { codecId: 'pg/int4@1' } }),
          col('uploadedById', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
        ],
        constraints: [
          primaryKey(['id']),
          checkExpression(
            'descriptionImage_state_check_d2018768',
            "\"state\" IN ('UPLOADING', 'DRAFT', 'ATTACHED', 'ORPHANED', 'DELETING')",
          ),
          checkExpression(
            'descriptionImage_target_check_fec8250a',
            "\"target\" IN ('PROJECT', 'TASK')",
          ),
          checkExpression(
            'description_image_draft_project_only_e03887e0',
            "\"draftProjectId\" IS NULL OR \"state\" IN ('UPLOADING', 'DRAFT', 'DELETING')",
          ),
          checkExpression(
            'description_image_mime_allowed_0b3c6ff4',
            "\"mimeType\" IN ('image/jpeg', 'image/png', 'image/webp')",
          ),
          checkExpression(
            'description_image_ownership_state_valid_d1fc43e2',
            '("state" IN (\'UPLOADING\', \'DRAFT\') AND "projectId" IS NULL AND "taskId" IS NULL AND "draftExpiresAt" IS NOT NULL AND "orphanedAt" IS NULL) OR ("state" = \'ATTACHED\' AND "draftExpiresAt" IS NULL AND "orphanedAt" IS NULL AND (("target" = \'PROJECT\' AND "projectId" IS NOT NULL AND "taskId" IS NULL) OR ("target" = \'TASK\' AND "taskId" IS NOT NULL AND "projectId" IS NULL))) OR ("state" = \'ORPHANED\' AND "draftExpiresAt" IS NULL AND "orphanedAt" IS NOT NULL AND (("target" = \'PROJECT\' AND "projectId" IS NOT NULL AND "taskId" IS NULL) OR ("target" = \'TASK\' AND "taskId" IS NOT NULL AND "projectId" IS NULL))) OR ("state" = \'DELETING\' AND (("projectId" IS NULL AND "taskId" IS NULL AND "draftExpiresAt" IS NOT NULL AND "orphanedAt" IS NULL) OR ("draftExpiresAt" IS NULL AND "orphanedAt" IS NOT NULL AND (("target" = \'PROJECT\' AND "projectId" IS NOT NULL AND "taskId" IS NULL) OR ("target" = \'TASK\' AND "taskId" IS NOT NULL AND "projectId" IS NULL)))))',
          ),
          checkExpression(
            'description_image_size_valid_37f354af',
            '"sizeBytes" > 0 AND "sizeBytes" <= 5242880',
          ),
          checkExpression(
            'description_image_target_parent_valid_eb1d4ba2',
            '("target" = \'PROJECT\' AND "taskId" IS NULL) OR ("target" = \'TASK\' AND "projectId" IS NULL)',
          ),
        ],
      }),
      this.addUnique({
        schema: 'public',
        table: 'descriptionImage',
        constraint: 'descriptionImage_storageKey_key',
        columns: ['storageKey'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'descriptionImage',
        index: 'descriptionImage_draftProjectId_idx_a7c1ed76',
        columns: ['draftProjectId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'descriptionImage',
        index: 'descriptionImage_draftProjectId_state_idx_c0bfd5b2',
        columns: ['draftProjectId', 'state'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'descriptionImage',
        index: 'descriptionImage_projectId_idx_a96e4d92',
        columns: ['projectId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'descriptionImage',
        index: 'descriptionImage_projectId_state_idx_cea2771c',
        columns: ['projectId', 'state'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'descriptionImage',
        index: 'descriptionImage_state_draftExpiresAt_idx_fe24afd3',
        columns: ['state', 'draftExpiresAt'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'descriptionImage',
        index: 'descriptionImage_state_orphanedAt_idx_3f5e11b8',
        columns: ['state', 'orphanedAt'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'descriptionImage',
        index: 'descriptionImage_taskId_idx_4965c936',
        columns: ['taskId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'descriptionImage',
        index: 'descriptionImage_taskId_state_idx_e8b19231',
        columns: ['taskId', 'state'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'descriptionImage',
        index: 'descriptionImage_uploadedById_idx_b92fad21',
        columns: ['uploadedById'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'descriptionImage',
        index: 'descriptionImage_uploadedById_state_draftExpiresAt_idx_6b894662',
        columns: ['uploadedById', 'state', 'draftExpiresAt'],
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'descriptionImage',
        foreignKey: {
          name: 'descriptionImage_projectId_fkey',
          columns: ['projectId'],
          references: { schema: 'public', table: 'project', columns: ['id'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'descriptionImage',
        foreignKey: {
          name: 'descriptionImage_taskId_fkey',
          columns: ['taskId'],
          references: { schema: 'public', table: 'task', columns: ['id'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'descriptionImage',
        foreignKey: {
          name: 'descriptionImage_draftProjectId_fkey',
          columns: ['draftProjectId'],
          references: { schema: 'public', table: 'project', columns: ['id'] },
          onDelete: 'setNull',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'descriptionImage',
        foreignKey: {
          name: 'descriptionImage_uploadedById_fkey',
          columns: ['uploadedById'],
          references: { schema: 'public', table: 'user', columns: ['id'] },
          onDelete: 'restrict',
        },
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
