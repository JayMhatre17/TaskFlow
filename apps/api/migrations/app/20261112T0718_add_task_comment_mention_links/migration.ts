#!/usr/bin/env -S node
import type { Contract as End } from '../../snapshots/2e87288e73e875b18996389ec22dcafb2c2eeb1a6fe11ab63bde0a6a98a27b32/contract';
import endContract from '../../snapshots/2e87288e73e875b18996389ec22dcafb2c2eeb1a6fe11ab63bde0a6a98a27b32/contract.json' with { type: 'json' };
import type { Contract as Start } from '../../snapshots/464fb40e4e1a25b6505f79960a7c7e1b0e50be6814dee1533ed8523d53952854/contract';
import startContract from '../../snapshots/464fb40e4e1a25b6505f79960a7c7e1b0e50be6814dee1533ed8523d53952854/contract.json' with { type: 'json' };
import { Migration, MigrationCLI, col } from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.addColumn({
        schema: 'public',
        table: 'notification',
        column: col('commentId', 'int4', { codecRef: { codecId: 'pg/int4@1' } }),
      }),
      this.addUnique({
        schema: 'public',
        table: 'notification',
        constraint: 'notification_userId_commentId_key',
        columns: ['userId', 'commentId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'notification',
        index: 'notification_commentId_idx_b5a4f615',
        columns: ['commentId'],
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'notification',
        foreignKey: {
          name: 'notification_commentId_fkey',
          columns: ['commentId'],
          references: { schema: 'public', table: 'taskComment', columns: ['id'] },
          onDelete: 'setNull',
        },
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
