import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Paid viewings: fee and times per home, viewings with check-in codes,
 * flagged homes, and the landlord undoing an agent's yes on bookings.
 * Written by hand (no database was running); regenerate against a scratch
 * database before release to check it matches the entities exactly.
 */
export class Viewings1797100000000 implements MigrationInterface {
  name = 'Viewings1797100000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "bookings" ADD COLUMN IF NOT EXISTS "undoneAt" TIMESTAMP`);
    await q.query(`ALTER TABLE "bookings" ADD COLUMN IF NOT EXISTS "undoneBy" uuid`);
    await q.query(`ALTER TABLE "bookings" ADD COLUMN IF NOT EXISTS "undoReason" character varying(60)`);
    await q.query(`ALTER TABLE "bookings" ADD COLUMN IF NOT EXISTS "undoNote" text`);

    await q.query(`CREATE TABLE IF NOT EXISTS "viewing_settings" (
      "propertyId" uuid NOT NULL,
      "feeKobo" bigint NOT NULL DEFAULT 0,
      "feeChangedAt" TIMESTAMP,
      "weeklyHours" jsonb NOT NULL DEFAULT '[]',
      "everyMinutes" integer NOT NULL DEFAULT 60,
      "perSlot" integer NOT NULL DEFAULT 1,
      "noticeHours" integer NOT NULL DEFAULT 12,
      "daysAhead" integer NOT NULL DEFAULT 14,
      "blockedDates" text array NOT NULL DEFAULT '{}',
      "updatedAt" TIMESTAMP NOT NULL DEFAULT now(),
      CONSTRAINT "PK_viewing_settings" PRIMARY KEY ("propertyId"),
      CONSTRAINT "FK_cf41acc58478cfba12de68a4908" FOREIGN KEY ("propertyId") REFERENCES "property"("id") ON DELETE CASCADE
    )`);

    await q.query(`CREATE TYPE "public"."viewings_status_enum" AS ENUM('awaiting_payment','requested','confirmed','awaiting_tenant','done','no_show','cancelled')`);
    await q.query(`CREATE TYPE "public"."viewings_hostpayout_enum" AS ENUM('none','pending','held','due','paid','refunded')`);
    await q.query(`CREATE TABLE "viewings" (
      "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
      "propertyId" uuid NOT NULL,
      "bookingId" uuid NOT NULL,
      "tenantId" uuid NOT NULL,
      "hostUserId" uuid NOT NULL,
      "startsAt" TIMESTAMP NOT NULL,
      "status" "public"."viewings_status_enum" NOT NULL DEFAULT 'awaiting_payment',
      "feeKobo" bigint NOT NULL DEFAULT 0,
      "hostShareKobo" bigint NOT NULL DEFAULT 0,
      "checkinCode" character varying(4) NOT NULL,
      "paymentReference" character varying(100),
      "paystackTransactionId" character varying(100),
      "paidAt" TIMESTAMP,
      "confirmedAt" TIMESTAMP,
      "checkedInAt" TIMESTAMP,
      "checkedInWithCode" boolean NOT NULL DEFAULT false,
      "tenantAnswerBy" TIMESTAMP,
      "cancelledAt" TIMESTAMP,
      "cancelReason" character varying(200),
      "refundedAt" TIMESTAMP,
      "hostPayout" "public"."viewings_hostpayout_enum" NOT NULL DEFAULT 'none',
      "hostPaidAt" TIMESTAMP,
      "extraChargeReport" text,
      "creditUsedByPaymentId" uuid,
      "createdAt" TIMESTAMP NOT NULL DEFAULT now(),
      "updatedAt" TIMESTAMP NOT NULL DEFAULT now(),
      CONSTRAINT "UQ_viewings_paymentReference" UNIQUE ("paymentReference"),
      CONSTRAINT "PK_viewings" PRIMARY KEY ("id"),
      CONSTRAINT "FK_c688c12cbf853c2f9290e374b1f" FOREIGN KEY ("propertyId") REFERENCES "property"("id") ON DELETE CASCADE,
      CONSTRAINT "FK_111eb6592eaeb77fa9ba13bd1c4" FOREIGN KEY ("bookingId") REFERENCES "bookings"("id") ON DELETE CASCADE,
      CONSTRAINT "FK_47051d71eb078d46de669d4929b" FOREIGN KEY ("tenantId") REFERENCES "user"("id")
    )`);
    await q.query(`CREATE INDEX "IDX_33172b8a9ff94a917abc00612e" ON "viewings" ("propertyId", "startsAt")`);
    await q.query(`CREATE INDEX "IDX_47051d71eb078d46de669d4929" ON "viewings" ("tenantId")`);
    await q.query(`CREATE INDEX "IDX_b25f02e42665647172bd57053b" ON "viewings" ("hostUserId")`);

    await q.query(`CREATE TYPE "public"."property_flags_reason_enum" AS ENUM('many_viewings','extra_charge')`);
    await q.query(`CREATE TYPE "public"."property_flags_status_enum" AS ENUM('open','under_review','cleared','upheld')`);
    await q.query(`CREATE TABLE "property_flags" (
      "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
      "propertyId" uuid NOT NULL,
      "reason" "public"."property_flags_reason_enum" NOT NULL,
      "viewingId" uuid,
      "status" "public"."property_flags_status_enum" NOT NULL DEFAULT 'open',
      "decideBy" TIMESTAMP,
      "adminNote" text,
      "decidedBy" uuid,
      "decidedAt" TIMESTAMP,
      "createdAt" TIMESTAMP NOT NULL DEFAULT now(),
      CONSTRAINT "PK_property_flags" PRIMARY KEY ("id"),
      CONSTRAINT "FK_54eaa07ac009cb400917d50f1a6" FOREIGN KEY ("propertyId") REFERENCES "property"("id") ON DELETE CASCADE
    )`);
    await q.query(`CREATE INDEX "IDX_e066a6ab8fecc2440ab4a999ac" ON "property_flags" ("propertyId", "status")`);
    await q.query(`ALTER TABLE "payouts" ADD "viewingId" uuid`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "payouts" DROP COLUMN "viewingId"`);
    await q.query(`DROP TABLE "property_flags"`);
    await q.query(`DROP TYPE "public"."property_flags_status_enum"`);
    await q.query(`DROP TYPE "public"."property_flags_reason_enum"`);
    await q.query(`DROP TABLE "viewings"`);
    await q.query(`DROP TYPE "public"."viewings_hostpayout_enum"`);
    await q.query(`DROP TYPE "public"."viewings_status_enum"`);
    await q.query(`DROP TABLE "viewing_settings"`);
    for (const c of ['undoNote', 'undoReason', 'undoneBy', 'undoneAt'])
      await q.query(`ALTER TABLE "bookings" DROP COLUMN "${c}"`);
  }
}
