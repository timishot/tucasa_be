import { MigrationInterface, QueryRunner } from 'typeorm';

/** Staff can book a call about a flagged home, and Support can ask Ops to suspend someone. */
export class StaffLists1801200000000 implements MigrationInterface {
  name = 'StaffLists1801200000000';

  async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "property_flags" ADD COLUMN IF NOT EXISTS "callAt" TIMESTAMPTZ, ADD COLUMN IF NOT EXISTS "calledAt" TIMESTAMPTZ`);
    await q.query(`ALTER TABLE "message_reports" ADD COLUMN IF NOT EXISTS "opsAskedAt" TIMESTAMPTZ, ADD COLUMN IF NOT EXISTS "opsDecidedAt" TIMESTAMPTZ, ADD COLUMN IF NOT EXISTS "opsDecidedById" uuid`);
    await q.query(`ALTER TABLE "landlord_verification" ADD COLUMN IF NOT EXISTS "personPhoto" jsonb, ADD COLUMN IF NOT EXISTS "personPhotoAt" TIMESTAMPTZ, ADD COLUMN IF NOT EXISTS "personPhotoById" uuid`);
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "landlord_verification" DROP COLUMN IF EXISTS "personPhoto", DROP COLUMN IF EXISTS "personPhotoAt", DROP COLUMN IF EXISTS "personPhotoById"`);
    await q.query(`ALTER TABLE "message_reports" DROP COLUMN IF EXISTS "opsAskedAt", DROP COLUMN IF EXISTS "opsDecidedAt", DROP COLUMN IF EXISTS "opsDecidedById"`);
    await q.query(`ALTER TABLE "property_flags" DROP COLUMN IF EXISTS "callAt", DROP COLUMN IF EXISTS "calledAt"`);
  }
}
