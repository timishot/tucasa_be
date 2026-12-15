import { MigrationInterface, QueryRunner } from 'typeorm';

/** Tenants' reviews of homes, with the landlord's reply. */
export class Reviews1797800000000 implements MigrationInterface {
  name = 'Reviews1797800000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`CREATE TABLE IF NOT EXISTS "review" (
      "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
      "bookingId" uuid NOT NULL,
      "propertyId" uuid NOT NULL,
      "tenantUserId" uuid NOT NULL,
      "rating" smallint NOT NULL,
      "cleanliness" smallint NOT NULL,
      "accuracy" smallint NOT NULL,
      "responsiveness" smallint NOT NULL,
      "value" smallint NOT NULL,
      "body" character varying(2000) NOT NULL,
      "reply" character varying(1000),
      "repliedAt" TIMESTAMP,
      "createdAt" TIMESTAMP NOT NULL DEFAULT now(),
      CONSTRAINT "PK_review_id" PRIMARY KEY ("id"))`);
    await q.query(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_review_bookingId" ON "review" ("bookingId")`);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_review_propertyId" ON "review" ("propertyId")`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP TABLE IF EXISTS "review"`);
  }
}
