import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Tenants review after a visit, after their first month and each year, and landlords can report a review.
 * "Clean" and "value for money" aren't asked any more; what was already saved is kept but not shown.
 */
export class ReviewMoments1799000000000 implements MigrationInterface {
  name = 'ReviewMoments1799000000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "review"
      ADD COLUMN IF NOT EXISTS "kind" character varying(10) NOT NULL DEFAULT 'month',
      ADD COLUMN IF NOT EXISTS "viewingId" uuid,
      ADD COLUMN IF NOT EXISTS "punctuality" smallint,
      ADD COLUMN IF NOT EXISTS "repairs" smallint,
      ADD COLUMN IF NOT EXISTS "originalBody" character varying(2000),
      ADD COLUMN IF NOT EXISTS "removedAt" TIMESTAMP WITH TIME ZONE,
      ALTER COLUMN "cleanliness" DROP NOT NULL,
      ALTER COLUMN "value" DROP NOT NULL`);
    await q.query(`DROP INDEX IF EXISTS "IDX_review_bookingId"`);
    await q.query(`CREATE UNIQUE INDEX IF NOT EXISTS "UQ_review_stay" ON "review" ("bookingId", "kind") WHERE "viewingId" IS NULL`);
    await q.query(`CREATE UNIQUE INDEX IF NOT EXISTS "UQ_review_viewing" ON "review" ("viewingId") WHERE "viewingId" IS NOT NULL`);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_review_tenantUserId" ON "review" ("tenantUserId")`);
    await q.query(`CREATE TABLE IF NOT EXISTS "review_reports" (
      "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
      "reviewId" uuid NOT NULL,
      "reportedBy" uuid NOT NULL,
      "reason" character varying(20) NOT NULL,
      "note" character varying(500),
      "decision" character varying(10),
      "decidedAt" TIMESTAMP WITH TIME ZONE,
      "decidedBy" uuid,
      "warnedAt" TIMESTAMP WITH TIME ZONE,
      "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
      CONSTRAINT "PK_review_reports" PRIMARY KEY ("id"),
      CONSTRAINT "UQ_review_reports_review" UNIQUE ("reviewId"),
      CONSTRAINT "FK_review_reports_review" FOREIGN KEY ("reviewId") REFERENCES "review"("id") ON DELETE CASCADE)`);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_review_reports_open" ON "review_reports" ("createdAt") WHERE "decidedAt" IS NULL`);
  }

  /** The old table holds one review for each stay and has no visits, so the newer ones can't be kept. */
  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP TABLE IF EXISTS "review_reports"`);
    await q.query(`DELETE FROM "review" WHERE "viewingId" IS NOT NULL`);
    await q.query(`DELETE FROM "review" a USING "review" b WHERE a."bookingId" = b."bookingId" AND a."kind" = 'year' AND b."kind" = 'month'`);
    await q.query(`UPDATE "review" SET "cleanliness" = COALESCE("cleanliness", "rating"), "value" = COALESCE("value", "rating"), "body" = COALESCE("originalBody", "body")`);
    await q.query(`DROP INDEX IF EXISTS "UQ_review_stay"`);
    await q.query(`DROP INDEX IF EXISTS "UQ_review_viewing"`);
    await q.query(`DROP INDEX IF EXISTS "IDX_review_tenantUserId"`);
    await q.query(`ALTER TABLE "review"
      DROP COLUMN "kind", DROP COLUMN "viewingId", DROP COLUMN "punctuality", DROP COLUMN "repairs", DROP COLUMN "originalBody", DROP COLUMN "removedAt",
      ALTER COLUMN "cleanliness" SET NOT NULL, ALTER COLUMN "value" SET NOT NULL`);
    await q.query(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_review_bookingId" ON "review" ("bookingId")`);
  }
}
