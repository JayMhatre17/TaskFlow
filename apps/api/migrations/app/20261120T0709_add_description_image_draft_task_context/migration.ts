#!/usr/bin/env -S node
import type { Contract as Start } from '../../snapshots/9ac92238e7d1e6f6552980e37e7e3e17eb9590bbc69e4bddc319b9ae22c65dc8/contract';
import startContract from '../../snapshots/9ac92238e7d1e6f6552980e37e7e3e17eb9590bbc69e4bddc319b9ae22c65dc8/contract.json' with { type: 'json' };
import type { Contract as End } from '../../snapshots/c0c50da955f7cdf4f724f0c56cdcfafa296b260f1963c89903a2dc191fa1d04b/contract';
import endContract from '../../snapshots/c0c50da955f7cdf4f724f0c56cdcfafa296b260f1963c89903a2dc191fa1d04b/contract.json' with { type: 'json' };
import { Migration, MigrationCLI, col } from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.addColumn({
        schema: 'public',
        table: 'descriptionImage',
        column: col('draftTaskId', 'int4', { codecRef: { codecId: 'pg/int4@1' } }),
      }),
      this.addCheckConstraint({
        schema: 'public',
        table: 'descriptionImage',
        constraint: 'description_image_draft_task_only_d7e95e3e',
        expression:
          '"draftTaskId" IS NULL OR ("target" = \'TASK\' AND "draftProjectId" IS NOT NULL AND "state" IN (\'UPLOADING\', \'DRAFT\', \'DELETING\'))',
      }),
      this.createIndex({
        schema: 'public',
        table: 'descriptionImage',
        index: 'descriptionImage_draftTaskId_idx_fa3a3302',
        columns: ['draftTaskId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'descriptionImage',
        index: 'descriptionImage_draftTaskId_state_idx_e61ede8d',
        columns: ['draftTaskId', 'state'],
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'descriptionImage',
        foreignKey: {
          name: 'descriptionImage_draftTaskId_fkey',
          columns: ['draftTaskId'],
          references: { schema: 'public', table: 'task', columns: ['id'] },
          onDelete: 'setNull',
        },
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
