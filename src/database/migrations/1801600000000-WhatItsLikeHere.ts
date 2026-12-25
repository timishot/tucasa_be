import { MigrationInterface, QueryRunner } from 'typeorm';

/** Light, heavy rain, water and safety: what landlords, tenants and neighbours say about a home, and where they disagree. */
export class WhatItsLikeHere1801600000000 implements MigrationInterface {
  name = 'WhatItsLikeHere1801600000000';

  async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "property" ADD COLUMN "living" jsonb`);
    await q.query(`ALTER TABLE "site_visits" ADD COLUMN "neighbour" jsonb`);
    await q.query(`ALTER TABLE "review"
      ADD COLUMN "light" character varying(10),
      ADD COLUMN "rain" character varying(10),
      ADD COLUMN "water" character varying(10),
      ADD COLUMN "safe" character varying(10)`);
    await q.query(`CREATE TABLE "living_mismatches" (
      "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
      "propertyId" uuid NOT NULL,
      "topic" character varying(10) NOT NULL,
      "reviewId" uuid NOT NULL,
      "landlordSaid" character varying(10) NOT NULL,
      "landlordSaidAt" TIMESTAMP WITH TIME ZONE NOT NULL,
      "tenantSaid" character varying(10) NOT NULL,
      "askedAt" TIMESTAMP WITH TIME ZONE,
      "decision" character varying(10),
      "decidedAt" TIMESTAMP WITH TIME ZONE,
      "decidedBy" uuid,
      "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
      CONSTRAINT "PK_living_mismatches" PRIMARY KEY ("id"),
      CONSTRAINT "FK_living_mismatches_property" FOREIGN KEY ("propertyId") REFERENCES "property"("id") ON DELETE CASCADE,
      CONSTRAINT "FK_living_mismatches_review" FOREIGN KEY ("reviewId") REFERENCES "review"("id") ON DELETE CASCADE)`);
    await q.query(`CREATE UNIQUE INDEX "UQ_living_mismatches_open" ON "living_mismatches" ("propertyId", "topic") WHERE "decidedAt" IS NULL`);
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP TABLE "living_mismatches"`);
    await q.query(`ALTER TABLE "review" DROP COLUMN "light", DROP COLUMN "rain", DROP COLUMN "water", DROP COLUMN "safe"`);
    // Visits to look at a live home again only exist with this feature.
    await q.query(`DELETE FROM "site_visits" WHERE "kind" = 'again'`);
    await q.query(`ALTER TABLE "site_visits" DROP COLUMN "neighbour"`);
    await q.query(`ALTER TABLE "property" DROP COLUMN "living"`);
  }
}
