#!/usr/bin/env -S node
import type { Contract as Start } from '../../snapshots/2e87288e73e875b18996389ec22dcafb2c2eeb1a6fe11ab63bde0a6a98a27b32/contract';
import startContract from '../../snapshots/2e87288e73e875b18996389ec22dcafb2c2eeb1a6fe11ab63bde0a6a98a27b32/contract.json' with { type: 'json' };
import type { Contract as End } from '../../snapshots/7bafe0ba3f6d6e3e2c44537cd745deebc7120fcf8f02e0664508e281eec2c750/contract';
import endContract from '../../snapshots/7bafe0ba3f6d6e3e2c44537cd745deebc7120fcf8f02e0664508e281eec2c750/contract.json' with { type: 'json' };
import { Migration, MigrationCLI, col, fn, primaryKey } from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.createTable({
        schema: 'public',
        table: 'taskCommentAttachment',
        columns: [
          col('commentId', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('createdAt', 'timestamptz', {
            notNull: true,
            default: fn('now()'),
            codecRef: { codecId: 'pg/timestamptz-string@1' },
          }),
          col('id', 'SERIAL', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('mimeType', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('originalFilename', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('sizeBytes', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('storageKey', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.addUnique({
        schema: 'public',
        table: 'taskCommentAttachment',
        constraint: 'taskCommentAttachment_storageKey_key',
        columns: ['storageKey'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'taskCommentAttachment',
        index: 'taskCommentAttachment_commentId_idx_b5a4f615',
        columns: ['commentId'],
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'taskCommentAttachment',
        foreignKey: {
          name: 'taskCommentAttachment_commentId_fkey',
          columns: ['commentId'],
          references: { schema: 'public', table: 'taskComment', columns: ['id'] },
          onDelete: 'cascade',
        },
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
