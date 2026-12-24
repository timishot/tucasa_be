import { MigrationInterface, QueryRunner } from 'typeorm';

/** Two-step login (better-auth's twoFactor plugin), and when an account was deleted. */
export class TwoStepAndClosedAccounts1799200000000 implements MigrationInterface {
  name = 'TwoStepAndClosedAccounts1799200000000';

  async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "user" ADD COLUMN IF NOT EXISTS "twoFactorEnabled" boolean NOT NULL DEFAULT false`);
    await q.query(`ALTER TABLE "user" ADD COLUMN IF NOT EXISTS "deletedAt" timestamptz`);
    await q.query(`CREATE TABLE IF NOT EXISTS "twoFactor" (
      "id" uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
      "secret" text NOT NULL,
      "backupCodes" text NOT NULL,
      "userId" uuid NOT NULL REFERENCES "user"("id") ON DELETE CASCADE
    )`);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_twoFactor_secret" ON "twoFactor" ("secret")`);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_twoFactor_userId" ON "twoFactor" ("userId")`);
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP TABLE IF EXISTS "twoFactor"`);
    await q.query(`ALTER TABLE "user" DROP COLUMN IF EXISTS "deletedAt"`);
    await q.query(`ALTER TABLE "user" DROP COLUMN IF EXISTS "twoFactorEnabled"`);
  }
}
