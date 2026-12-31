import { MigrationInterface, QueryRunner } from 'typeorm';

/** Columns better-auth 1.7 needs. It refuses every log-in while one is missing. */
export class LogInColumns1802400000000 implements MigrationInterface {
  name = 'LogInColumns1802400000000';

  async up(q: QueryRunner): Promise<void> {
    // True only for a checked authenticator app, which TuCasa doesn't offer.
    await q.query(`ALTER TABLE "twoFactor" ADD COLUMN IF NOT EXISTS "verified" boolean NOT NULL DEFAULT false`);
    await q.query(`ALTER TABLE "twoFactor" ADD COLUMN IF NOT EXISTS "failedVerificationCount" integer NOT NULL DEFAULT 0`);
    await q.query(`ALTER TABLE "twoFactor" ADD COLUMN IF NOT EXISTS "lockedUntil" timestamptz`);
    await q.query(`ALTER TABLE "jwks" ADD COLUMN IF NOT EXISTS "alg" character varying`);
    await q.query(`ALTER TABLE "jwks" ADD COLUMN IF NOT EXISTS "crv" character varying`);
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "jwks" DROP COLUMN IF EXISTS "crv"`);
    await q.query(`ALTER TABLE "jwks" DROP COLUMN IF EXISTS "alg"`);
    await q.query(`ALTER TABLE "twoFactor" DROP COLUMN IF EXISTS "lockedUntil"`);
    await q.query(`ALTER TABLE "twoFactor" DROP COLUMN IF EXISTS "failedVerificationCount"`);
    await q.query(`ALTER TABLE "twoFactor" DROP COLUMN IF EXISTS "verified"`);
  }
}
