import { MigrationInterface, QueryRunner } from 'typeorm';

/** Repairs tenants report, and everything that happened on each. The photos are in the private file store. */
export class Repairs1798400000000 implements MigrationInterface {
  name = 'Repairs1798400000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE TABLE IF NOT EXISTS "repairs" (
        "id" uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
        "bookingId" uuid NOT NULL REFERENCES "bookings"("id") ON DELETE CASCADE,
        "propertyId" uuid NOT NULL REFERENCES "property"("id") ON DELETE CASCADE,
        "tenantId" uuid NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
        "kind" character varying(20) NOT NULL,
        "details" text NOT NULL,
        "urgent" boolean NOT NULL,
        "status" character varying(20) NOT NULL DEFAULT 'open',
        "waitingSince" timestamptz,
        "reminders" integer NOT NULL DEFAULT 0,
        "replyKind" character varying(20),
        "replyDate" timestamptz,
        "replyMessage" text,
        "repliedAt" timestamptz,
        "opsSince" timestamptz,
        "opsReason" character varying(20),
        "fixedAt" timestamptz,
        "closedAt" timestamptz,
        "closedBecause" character varying(20),
        "createdAt" timestamptz NOT NULL DEFAULT now(),
        "updatedAt" timestamptz NOT NULL DEFAULT now()
      )`);
    await q.query(`
      CREATE TABLE IF NOT EXISTS "repair_events" (
        "id" uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
        "repairId" uuid NOT NULL REFERENCES "repairs"("id") ON DELETE CASCADE,
        "kind" character varying(20) NOT NULL,
        "actorId" uuid REFERENCES "user"("id") ON DELETE SET NULL,
        "calledId" uuid REFERENCES "user"("id") ON DELETE SET NULL,
        "note" text,
        "replyKind" character varying(20),
        "date" timestamptz,
        "opsReason" character varying(20),
        "photos" jsonb NOT NULL DEFAULT '[]',
        "at" timestamptz NOT NULL DEFAULT clock_timestamp()
      )`);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_repairs_tenant" ON "repairs" ("tenantId")`);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_repairs_property" ON "repairs" ("propertyId")`);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_repairs_status_ops" ON "repairs" ("status", "opsSince")`);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_repair_events_repair" ON "repair_events" ("repairId", "at")`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP TABLE IF EXISTS "repair_events"`);
    await q.query(`DROP TABLE IF EXISTS "repairs"`);
  }
}
