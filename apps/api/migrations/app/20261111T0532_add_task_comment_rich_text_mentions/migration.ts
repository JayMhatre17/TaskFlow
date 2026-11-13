#!/usr/bin/env -S node
import type { Contract as End } from '../../snapshots/464fb40e4e1a25b6505f79960a7c7e1b0e50be6814dee1533ed8523d53952854/contract';
import endContract from '../../snapshots/464fb40e4e1a25b6505f79960a7c7e1b0e50be6814dee1533ed8523d53952854/contract.json' with { type: 'json' };
import type { Contract as Start } from '../../snapshots/ee21adc561c0634aefe0916851a14f398bc5776a8db8aec020f84b14607fedf7/contract';
import startContract from '../../snapshots/ee21adc561c0634aefe0916851a14f398bc5776a8db8aec020f84b14607fedf7/contract.json' with { type: 'json' };
import { Migration, MigrationCLI, col } from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.addColumn({
        schema: 'public',
        table: 'taskComment',
        column: col('contentContent', 'jsonb', { codecRef: { codecId: 'pg/jsonb@1' } }),
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
