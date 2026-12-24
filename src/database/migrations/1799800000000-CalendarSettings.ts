import { MigrationInterface, QueryRunner } from 'typeorm';

/** What a landlord sets on their calendar, and why a day is blocked. */
export class CalendarSettings1799800000000 implements MigrationInterface {
  name = 'CalendarSettings1799800000000';

  async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "landlord"
      ADD COLUMN IF NOT EXISTS "moveInNoticeDays" integer NOT NULL DEFAULT 0,
      ADD COLUMN IF NOT EXISTS "acceptsByItself" boolean NOT NULL DEFAULT false,
      ADD COLUMN IF NOT EXISTS "calendarToken" varchar(64) UNIQUE`);
    await q.query(`ALTER TABLE "viewing_settings" ADD COLUMN IF NOT EXISTS "blockedWhy" jsonb NOT NULL DEFAULT '{}'`);
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "viewing_settings" DROP COLUMN IF EXISTS "blockedWhy"`);
    await q.query(`ALTER TABLE "landlord" DROP COLUMN IF EXISTS "calendarToken", DROP COLUMN IF EXISTS "acceptsByItself", DROP COLUMN IF EXISTS "moveInNoticeDays"`);
  }
}
