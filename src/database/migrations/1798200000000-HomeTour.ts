import { MigrationInterface, QueryRunner } from 'typeorm';

/** A home's 360° photos, one per room, and its floor plan. */
export class HomeTour1798200000000 implements MigrationInterface {
  name = 'HomeTour1798200000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "media" ADD COLUMN IF NOT EXISTS "photos360" jsonb NOT NULL DEFAULT '[]'`);
    await q.query(`ALTER TABLE "media" ADD COLUMN IF NOT EXISTS "floorPlanUrl" character varying`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "media" DROP COLUMN IF EXISTS "floorPlanUrl"`);
    await q.query(`ALTER TABLE "media" DROP COLUMN IF EXISTS "photos360"`);
  }
}
