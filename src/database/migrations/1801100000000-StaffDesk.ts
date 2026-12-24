import { MigrationInterface, QueryRunner } from 'typeorm';

/** The staff side: second approvals, invites, refund cases, fees by city, support threads and reported messages. */
export class StaffDesk1801100000000 implements MigrationInterface {
  name = 'StaffDesk1801100000000';

  async up(q: QueryRunner): Promise<void> {
    await q.query(`CREATE TABLE IF NOT EXISTS "approvals" (
      "id" uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
      "kind" varchar(20) NOT NULL,
      "title" varchar(200) NOT NULL,
      "detail" jsonb NOT NULL DEFAULT '{}',
      "data" jsonb NOT NULL DEFAULT '{}',
      "reason" text,
      "amountKobo" bigint,
      "itemType" varchar(20) NOT NULL,
      "itemId" varchar(64),
      "zoneId" varchar(60),
      "status" varchar(12) NOT NULL DEFAULT 'waiting',
      "raisedById" uuid,
      "decidedById" uuid,
      "decidedAt" timestamptz,
      "note" text,
      "createdAt" timestamptz NOT NULL DEFAULT now())`);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_approvals_status" ON "approvals" ("status", "createdAt")`);
    // The same thing is never waiting twice.
    await q.query(`CREATE UNIQUE INDEX IF NOT EXISTS "UQ_approvals_waiting" ON "approvals" ("kind", "itemId") WHERE "status" = 'waiting' AND "itemId" IS NOT NULL`);

    await q.query(`CREATE TABLE IF NOT EXISTS "staff_invites" (
      "id" uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
      "name" varchar(160) NOT NULL,
      "email" varchar(200) NOT NULL,
      "role" varchar(20) NOT NULL,
      "zoneIds" text[] NOT NULL DEFAULT '{}',
      "cityLead" boolean NOT NULL DEFAULT false,
      "headOfOps" boolean NOT NULL DEFAULT false,
      "tokenHash" varchar(64),
      "expiresAt" timestamptz,
      "status" varchar(12) NOT NULL DEFAULT 'waiting',
      "invitedById" uuid,
      "createdAt" timestamptz NOT NULL DEFAULT now())`);
    await q.query(`CREATE UNIQUE INDEX IF NOT EXISTS "UQ_staff_invites_open" ON "staff_invites" (lower("email")) WHERE "status" IN ('waiting', 'sent')`);

    await q.query(`ALTER TABLE "staff_members" ADD COLUMN IF NOT EXISTS "needsTwoStep" boolean NOT NULL DEFAULT false`);
    await q.query(`CREATE TABLE IF NOT EXISTS "staff_settings" (
      "key" varchar(40) PRIMARY KEY, "value" jsonb NOT NULL, "updatedById" uuid, "updatedAt" timestamptz NOT NULL DEFAULT now())`);

    await q.query(`CREATE TABLE IF NOT EXISTS "fee_rules" (
      "id" uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
      "city" varchar(60),
      "percent" numeric(5,2) NOT NULL,
      "startsOn" date NOT NULL,
      "endsOn" date,
      "why" text,
      "createdById" uuid,
      "createdAt" timestamptz NOT NULL DEFAULT now())`);
    await q.query(`ALTER TABLE "property" ADD COLUMN IF NOT EXISTS "ownFeePct" numeric(5,2)`);
    await q.query(`ALTER TABLE "property" ADD COLUMN IF NOT EXISTS "ownFeeWhy" text`);
    await q.query(`ALTER TABLE "property" ADD COLUMN IF NOT EXISTS "ownFeeById" uuid`);
    await q.query(`ALTER TABLE "property" ADD COLUMN IF NOT EXISTS "ownFeeAt" timestamptz`);
    // The service fee the tenant saw when they asked.
    await q.query(`ALTER TABLE "bookings" ADD COLUMN IF NOT EXISTS "serviceFeePct" numeric(5,2)`);
    // Part of a payment went back: which share it came out of.
    await q.query(`ALTER TABLE "refunds" ADD COLUMN IF NOT EXISTS "takenFrom" varchar(10)`);
    await q.query(`CREATE TABLE IF NOT EXISTS "blocked_addresses" (
      "id" uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
      "propertyId" uuid NOT NULL, "address" text NOT NULL, "latitude" double precision, "longitude" double precision,
      "why" text, "createdById" uuid, "createdAt" timestamptz NOT NULL DEFAULT now())`);

    await q.query(`CREATE SEQUENCE IF NOT EXISTS "refund_case_number" START 301`);
    await q.query(`CREATE TABLE IF NOT EXISTS "refund_cases" (
      "id" uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
      "reference" varchar(20) NOT NULL UNIQUE DEFAULT ('RF-' || nextval('refund_case_number')),
      "bookingId" uuid NOT NULL REFERENCES "bookings"("id"),
      "paymentId" uuid NOT NULL REFERENCES "payments"("id"),
      "tenantId" uuid NOT NULL,
      "kind" varchar(24) NOT NULL,
      "says" text NOT NULL,
      "photos" jsonb NOT NULL DEFAULT '[]',
      "landlordSays" text,
      "landlordSaidAt" timestamptz,
      "status" varchar(12) NOT NULL DEFAULT 'to_decide',
      "outcome" varchar(8),
      "amountKobo" bigint,
      "takenFrom" varchar(10),
      "takeDown" boolean NOT NULL DEFAULT false,
      "declineReason" varchar(24),
      "message" text,
      "refundId" uuid,
      "openedById" uuid,
      "decidedById" uuid,
      "decidedAt" timestamptz,
      "createdAt" timestamptz NOT NULL DEFAULT now())`);
    await q.query(`CREATE UNIQUE INDEX IF NOT EXISTS "UQ_refund_cases_open" ON "refund_cases" ("bookingId") WHERE "status" IN ('to_decide', 'waiting')`);

    await q.query(`CREATE TABLE IF NOT EXISTS "bank_changes" (
      "id" uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
      "userId" uuid NOT NULL,
      "bankName" varchar(120) NOT NULL, "bankCode" varchar(20) NOT NULL, "accountNumber" varchar(20) NOT NULL, "accountName" varchar(160) NOT NULL,
      "proof" varchar(300),
      "why" text NOT NULL,
      "codeHash" varchar(64), "codeSentAt" timestamptz, "codeTries" int NOT NULL DEFAULT 0, "confirmedAt" timestamptz,
      "status" varchar(12) NOT NULL DEFAULT 'code',
      "createdById" uuid,
      "createdAt" timestamptz NOT NULL DEFAULT now())`);
    await q.query(`CREATE UNIQUE INDEX IF NOT EXISTS "UQ_bank_changes_open" ON "bank_changes" ("userId") WHERE "status" IN ('code', 'waiting')`);

    await q.query(`ALTER TYPE "property_flags_reason_enum" ADD VALUE IF NOT EXISTS 'not_as_listed'`);
    // "Not yet" on a request for an area: hidden until someone else asks.
    await q.query(`ALTER TABLE "city_requests" ADD COLUMN IF NOT EXISTS "putOffAt" timestamptz`);
    await q.query(`ALTER TABLE "property_flags" ADD COLUMN IF NOT EXISTS "staffId" uuid`);
    await q.query(`ALTER TABLE "support_message" ADD COLUMN IF NOT EXISTS "solvedAt" timestamptz`);
    await q.query(`ALTER TABLE "support_message" ADD COLUMN IF NOT EXISTS "solvedById" uuid`);
    await q.query(`CREATE TABLE IF NOT EXISTS "support_replies" (
      "id" uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
      "messageId" uuid NOT NULL REFERENCES "support_message"("id") ON DELETE CASCADE,
      "staffId" uuid, "text" text NOT NULL, "createdAt" timestamptz NOT NULL DEFAULT now())`);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_support_replies_message" ON "support_replies" ("messageId", "createdAt")`);

    await q.query(`ALTER TABLE "message" ADD COLUMN IF NOT EXISTS "removedAt" timestamptz`);
    await q.query(`CREATE TABLE IF NOT EXISTS "message_reports" (
      "id" uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
      "messageId" uuid NOT NULL REFERENCES "message"("id") ON DELETE CASCADE,
      "senderId" uuid NOT NULL, "reportedById" uuid NOT NULL,
      "why" varchar(24) NOT NULL, "note" text,
      "decision" varchar(12), "decidedById" uuid, "decidedAt" timestamptz,
      "createdAt" timestamptz NOT NULL DEFAULT now(),
      UNIQUE ("messageId", "reportedById"))`);
    await q.query(`CREATE TABLE IF NOT EXISTS "warnings" (
      "id" uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
      "userId" uuid NOT NULL, "text" text NOT NULL, "reportId" uuid, "propertyId" uuid, "byId" uuid, "createdAt" timestamptz NOT NULL DEFAULT now())`);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_warnings_user" ON "warnings" ("userId")`);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_staff_log_created" ON "staff_log" ("createdAt")`);
  }

  async down(q: QueryRunner): Promise<void> {
    for (const t of ['warnings', 'message_reports', 'support_replies', 'bank_changes', 'refund_cases', 'blocked_addresses', 'fee_rules', 'staff_settings', 'staff_invites', 'approvals'])
      await q.query(`DROP TABLE IF EXISTS "${t}"`);
    await q.query(`DROP SEQUENCE IF EXISTS "refund_case_number"`);
    await q.query(`DROP INDEX IF EXISTS "IDX_staff_log_created"`);
    await q.query(`ALTER TABLE "staff_members" DROP COLUMN IF EXISTS "needsTwoStep"`);
    await q.query(`ALTER TABLE "message" DROP COLUMN IF EXISTS "removedAt"`);
    await q.query(`ALTER TABLE "support_message" DROP COLUMN IF EXISTS "solvedAt", DROP COLUMN IF EXISTS "solvedById"`);
    await q.query(`ALTER TABLE "city_requests" DROP COLUMN IF EXISTS "putOffAt"`);
    await q.query(`ALTER TABLE "property_flags" DROP COLUMN IF EXISTS "staffId"`);
    await q.query(`ALTER TABLE "refunds" DROP COLUMN IF EXISTS "takenFrom"`);
    await q.query(`ALTER TABLE "bookings" DROP COLUMN IF EXISTS "serviceFeePct"`);
    await q.query(`ALTER TABLE "property" DROP COLUMN IF EXISTS "ownFeePct", DROP COLUMN IF EXISTS "ownFeeWhy", DROP COLUMN IF EXISTS "ownFeeById", DROP COLUMN IF EXISTS "ownFeeAt"`);
  }
}
