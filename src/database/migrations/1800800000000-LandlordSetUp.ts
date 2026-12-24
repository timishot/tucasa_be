import { MigrationInterface, QueryRunner } from 'typeorm';

/** What a landlord tells us first: their business if they have one, how many homes, and where. Agencies' CAC certificate, and areas landlords ask us to open. */
export class LandlordSetUp1800800000000 implements MigrationInterface {
  name = 'LandlordSetUp1800800000000';

  async up(q: QueryRunner): Promise<void> {
    await q.query(`
      ALTER TABLE "landlord"
        ADD COLUMN IF NOT EXISTS "businessName" varchar(120),
        ADD COLUMN IF NOT EXISTS "cacNumber" varchar(20),
        ADD COLUMN IF NOT EXISTS "businessRole" varchar(20),
        ADD COLUMN IF NOT EXISTS "officeAddress" varchar(200),
        ADD COLUMN IF NOT EXISTS "homesRange" varchar(10),
        ADD COLUMN IF NOT EXISTS "areas" text[] NOT NULL DEFAULT '{}'`);
    await q.query(`
      ALTER TABLE "landlord_verification"
        ADD COLUMN IF NOT EXISTS "cacStatus" varchar(20) NOT NULL DEFAULT 'none',
        ADD COLUMN IF NOT EXISTS "cacDocumentKey" text,
        ADD COLUMN IF NOT EXISTS "cacReason" text,
        ADD COLUMN IF NOT EXISTS "cacDecidedAt" timestamptz,
        ADD COLUMN IF NOT EXISTS "cacDecidedBy" uuid`);
    await q.query(`
      ALTER TABLE "city_requests"
        ADD COLUMN IF NOT EXISTS "state" varchar(40),
        ADD COLUMN IF NOT EXISTS "places" varchar(200),
        ADD COLUMN IF NOT EXISTS "homesRange" varchar(10)`);
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "city_requests" DROP COLUMN IF EXISTS "state", DROP COLUMN IF EXISTS "places", DROP COLUMN IF EXISTS "homesRange"`);
    await q.query(`ALTER TABLE "landlord_verification" DROP COLUMN IF EXISTS "cacStatus", DROP COLUMN IF EXISTS "cacDocumentKey", DROP COLUMN IF EXISTS "cacReason", DROP COLUMN IF EXISTS "cacDecidedAt", DROP COLUMN IF EXISTS "cacDecidedBy"`);
    await q.query(`ALTER TABLE "landlord" DROP COLUMN IF EXISTS "businessName", DROP COLUMN IF EXISTS "cacNumber", DROP COLUMN IF EXISTS "businessRole", DROP COLUMN IF EXISTS "officeAddress", DROP COLUMN IF EXISTS "homesRange", DROP COLUMN IF EXISTS "areas"`);
  }
}
