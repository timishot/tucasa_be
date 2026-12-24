import { MigrationInterface, QueryRunner } from 'typeorm';

/** Notices someone only wants by email or text are kept too, so they're never sent twice, but not listed. */
export class NoticesByEmail1799500000000 implements MigrationInterface {
  name = 'NoticesByEmail1799500000000';

  async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "notifications" ADD COLUMN IF NOT EXISTS "inApp" boolean NOT NULL DEFAULT true`);
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query(`DELETE FROM "notifications" WHERE NOT "inApp"`);
    await q.query(`ALTER TABLE "notifications" DROP COLUMN IF EXISTS "inApp"`);
  }
}
