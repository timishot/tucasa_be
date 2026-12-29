import { MigrationInterface, QueryRunner } from 'typeorm';

/** What was agreed when money moved is kept with it, and wrong codes are counted. */
export class KeptWithTheMoney1801800000000 implements MigrationInterface {
  name = 'KeptWithTheMoney1801800000000';

  async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "bookings" ADD "stayMonths" integer, ADD "agentCut" jsonb`);
    await q.query(`ALTER TABLE "payments" ADD "creditKobo" bigint NOT NULL DEFAULT 0`);
    await q.query(`ALTER TABLE "viewings" ADD "wrongCodes" integer NOT NULL DEFAULT 0, ADD "creditHeldByPaymentId" uuid`);
    await q.query(`ALTER TABLE "bank_changes" ADD "wrongCodes" integer NOT NULL DEFAULT 0`);
    // Stays already paid for keep the length they have today.
    await q.query(`UPDATE "bookings" b
         SET "stayMonths" = COALESCE((SELECT (a."terms"->>'months')::int FROM "agreements" a WHERE a."bookingId" = b."id"), NULLIF(p."period", 0), 12)
        FROM "property" p
       WHERE p."id" = b."propertyId" AND b."status" IN ('completed', 'expired')`);
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "bank_changes" DROP COLUMN "wrongCodes"`);
    await q.query(`ALTER TABLE "viewings" DROP COLUMN "creditHeldByPaymentId", DROP COLUMN "wrongCodes"`);
    await q.query(`ALTER TABLE "payments" DROP COLUMN "creditKobo"`);
    await q.query(`ALTER TABLE "bookings" DROP COLUMN "agentCut", DROP COLUMN "stayMonths"`);
  }
}
