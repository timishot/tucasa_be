import { MigrationInterface, QueryRunner } from 'typeorm';

/** Which bank account a payout went to, so a failed one is tried again once it's changed. Papers a landlord keeps about a tenant they added themselves, and when we invited that tenant to TuCasa. */
export class TenantFilesAndPayoutAccounts1800900000000 implements MigrationInterface {
  name = 'TenantFilesAndPayoutAccounts1800900000000';

  async up(q: QueryRunner): Promise<void> {
    await q.query(`
      ALTER TABLE "landlord_tenant"
        ADD COLUMN IF NOT EXISTS "files" jsonb NOT NULL DEFAULT '[]',
        ADD COLUMN IF NOT EXISTS "invitedAt" timestamptz`);
    await q.query(`ALTER TABLE "payouts" ADD COLUMN IF NOT EXISTS "toAccount" varchar(40)`);
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "landlord_tenant" DROP COLUMN IF EXISTS "files", DROP COLUMN IF EXISTS "invitedAt"`);
    await q.query(`ALTER TABLE "payouts" DROP COLUMN IF EXISTS "toAccount"`);
  }
}
