import { MigrationInterface, QueryRunner } from 'typeorm';

/** What the tenant does, a short note for landlords, and their notification choices. */
export class UserProfileExtras1797200000000 implements MigrationInterface {
  name = 'UserProfileExtras1797200000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "user" ADD COLUMN IF NOT EXISTS "occupation" character varying(120)`);
    await q.query(`ALTER TABLE "user" ADD COLUMN IF NOT EXISTS "bio" text`);
    await q.query(`ALTER TABLE "user" ADD COLUMN IF NOT EXISTS "notificationPrefs" text`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "user" DROP COLUMN IF EXISTS "notificationPrefs"`);
    await q.query(`ALTER TABLE "user" DROP COLUMN IF EXISTS "bio"`);
    await q.query(`ALTER TABLE "user" DROP COLUMN IF EXISTS "occupation"`);
  }
}
