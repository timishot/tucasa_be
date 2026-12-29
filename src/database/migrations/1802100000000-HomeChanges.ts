import { MigrationInterface, QueryRunner } from 'typeorm';

/** What a landlord changed in a home after TuCasa saw it: its address, its photos, or anything before their yes. */
export class HomeChanges1802100000000 implements MigrationInterface {
  name = 'HomeChanges1802100000000';

  async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "property" ADD "newAddress" jsonb, ADD "newPhotos" jsonb, ADD "editedAfterFillAt" TIMESTAMP WITH TIME ZONE`);
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "property" DROP COLUMN "newAddress", DROP COLUMN "newPhotos", DROP COLUMN "editedAfterFillAt"`);
  }
}
