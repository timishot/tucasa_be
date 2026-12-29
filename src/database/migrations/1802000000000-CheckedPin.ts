import { MigrationInterface, QueryRunner } from 'typeorm';

/** Where a home's pin was when TuCasa last checked it. Homes already checked start from where they are now. */
export class CheckedPin1802000000000 implements MigrationInterface {
  name = 'CheckedPin1802000000000';

  async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "property" ADD "checkedPin" jsonb`);
    await q.query(`UPDATE "property" SET "checkedPin" = jsonb_build_object('latitude', "latitude", 'longitude', "longitude")
      WHERE "verifiedAt" IS NOT NULL AND "latitude" IS NOT NULL AND "longitude" IS NOT NULL`);
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "property" DROP COLUMN "checkedPin"`);
  }
}
