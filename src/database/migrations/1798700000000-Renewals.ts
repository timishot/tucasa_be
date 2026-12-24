import { MigrationInterface, QueryRunner } from 'typeorm';

/** Another year in the same home. Each paid year is its own booking, linked to the one before. */
export class Renewals1798700000000 implements MigrationInterface {
  name = 'Renewals1798700000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE TABLE IF NOT EXISTS "renewals" (
        "id" uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
        "bookingId" uuid NOT NULL REFERENCES "bookings"("id") ON DELETE CASCADE,
        "status" character varying(20) NOT NULL DEFAULT 'waiting',
        "rent" integer,
        "reason" character varying(500),
        "offeredAt" timestamptz,
        "payBy" timestamptz,
        "askedRent" integer,
        "askedAgainst" integer,
        "askedNote" character varying(1000),
        "askedAt" timestamptz,
        "askedAnswer" character varying(10),
        "notRenewingWhy" character varying(20),
        "notRenewingNote" character varying(1000),
        "notRenewingAt" timestamptz,
        "leavingAt" timestamptz,
        "reminded" integer,
        "newBookingId" uuid REFERENCES "bookings"("id") ON DELETE SET NULL,
        "agreedAt" timestamptz,
        "paidAt" timestamptz,
        "createdAt" timestamptz NOT NULL DEFAULT now(),
        "updatedAt" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "UQ_renewals_booking" UNIQUE ("bookingId")
      )`);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_renewals_new_booking" ON "renewals" ("newBookingId")`);
    await q.query(`ALTER TABLE "bookings" ADD COLUMN IF NOT EXISTS "agreedRent" integer`);
    await q.query(`ALTER TABLE "bookings" ADD COLUMN IF NOT EXISTS "renewedFromId" uuid REFERENCES "bookings"("id") ON DELETE SET NULL`);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_bookings_renewed_from" ON "bookings" ("renewedFromId")`);
    await q.query(`ALTER TABLE "payments" ADD COLUMN IF NOT EXISTS "renewalId" uuid REFERENCES "renewals"("id") ON DELETE SET NULL`);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_payments_renewal" ON "payments" ("renewalId")`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "payments" DROP COLUMN IF EXISTS "renewalId"`);
    await q.query(`ALTER TABLE "bookings" DROP COLUMN IF EXISTS "renewedFromId"`);
    await q.query(`ALTER TABLE "bookings" DROP COLUMN IF EXISTS "agreedRent"`);
    await q.query(`DROP TABLE IF EXISTS "renewals"`);
  }
}
