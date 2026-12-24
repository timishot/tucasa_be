import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * A host can suggest another time, a tenant can dispute a missed visit, and
 * extra-charge reports get their own table (they were one line of text on the
 * inspection, which hosts could read).
 */
export class InspectionTimesAndReports1798500000000 implements MigrationInterface {
  name = 'InspectionTimesAndReports1798500000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`
      ALTER TABLE "viewings"
        ADD COLUMN IF NOT EXISTS "suggestedStartsAt" TIMESTAMP,
        ADD COLUMN IF NOT EXISTS "suggestionNote" character varying(300),
        ADD COLUMN IF NOT EXISTS "suggestedAt" TIMESTAMP,
        ADD COLUMN IF NOT EXISTS "disputedAt" TIMESTAMP,
        ADD COLUMN IF NOT EXISTS "disputeClosedAt" TIMESTAMP`);
    await q.query(`
      CREATE TABLE IF NOT EXISTS "charge_reports" (
        "id" uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
        "viewingId" uuid NOT NULL REFERENCES "viewings"("id") ON DELETE CASCADE,
        "propertyId" uuid NOT NULL REFERENCES "property"("id") ON DELETE CASCADE,
        "tenantId" uuid NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
        "askedBy" character varying(20) NOT NULL,
        "amountKobo" integer,
        "paid" boolean,
        "details" text NOT NULL,
        "additions" jsonb NOT NULL DEFAULT '[]',
        "status" character varying(20) NOT NULL DEFAULT 'open',
        "decideBy" timestamptz NOT NULL,
        "calledAt" timestamptz,
        "talkedAt" timestamptz,
        "decidedAt" timestamptz,
        "decidedBy" uuid,
        "answer" text,
        "refundedKobo" integer NOT NULL DEFAULT 0,
        "createdAt" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "UQ_charge_reports_viewing" UNIQUE ("viewingId")
      )`);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_charge_reports_property_status" ON "charge_reports" ("propertyId", "status")`);

    // Reports already sent follow the decision made on the home, if there is one.
    await q.query(`
      INSERT INTO "charge_reports" ("viewingId", "propertyId", "tenantId", "askedBy", "details", "status", "decideBy", "decidedAt", "decidedBy", "createdAt")
      SELECT v."id", v."propertyId", v."tenantId", 'other', v."extraChargeReport",
             CASE f."status"::text WHEN 'cleared' THEN 'not_confirmed' WHEN 'upheld' THEN 'confirmed' ELSE 'open' END,
             now() + interval '5 days', f."decidedAt", f."decidedBy", COALESCE(f."createdAt", v."updatedAt")
      FROM "viewings" v
      LEFT JOIN LATERAL (
        SELECT * FROM "property_flags" p WHERE p."viewingId" = v."id" ORDER BY p."createdAt" DESC LIMIT 1
      ) f ON true
      WHERE v."extraChargeReport" IS NOT NULL
      ON CONFLICT ("viewingId") DO NOTHING`);
    await q.query(`ALTER TABLE "viewings" DROP COLUMN IF EXISTS "extraChargeReport"`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "viewings" ADD COLUMN IF NOT EXISTS "extraChargeReport" text`);
    await q.query(`UPDATE "viewings" v SET "extraChargeReport" = r."details" FROM "charge_reports" r WHERE r."viewingId" = v."id"`);
    await q.query(`DROP TABLE IF EXISTS "charge_reports"`);
    await q.query(`
      ALTER TABLE "viewings"
        DROP COLUMN IF EXISTS "suggestedStartsAt",
        DROP COLUMN IF EXISTS "suggestionNote",
        DROP COLUMN IF EXISTS "suggestedAt",
        DROP COLUMN IF EXISTS "disputedAt",
        DROP COLUMN IF EXISTS "disputeClosedAt"`);
  }
}
