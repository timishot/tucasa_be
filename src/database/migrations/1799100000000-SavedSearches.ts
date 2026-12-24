import { MigrationInterface, QueryRunner } from 'typeorm';

/** Saved places, saved searches with alerts, and people waiting for a city to open. */
export class SavedSearches1799100000000 implements MigrationInterface {
  name = 'SavedSearches1799100000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "property" ADD COLUMN IF NOT EXISTS "publishedAt" TIMESTAMP WITH TIME ZONE`);
    await q.query(`UPDATE "property" SET "publishedAt" = "createdAt" WHERE "publishedAt" IS NULL AND "status" IN ('published', 'rented')`);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_property_publishedAt" ON "property" ("publishedAt") WHERE "status" = 'published'`);
    await q.query(`CREATE TABLE IF NOT EXISTS "saved_places" (
      "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
      "userId" uuid NOT NULL,
      "kind" character varying(10) NOT NULL,
      "name" character varying(120) NOT NULL,
      "latitude" double precision NOT NULL,
      "longitude" double precision NOT NULL,
      "mode" character varying(5) NOT NULL,
      "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
      CONSTRAINT "PK_saved_places" PRIMARY KEY ("id"),
      CONSTRAINT "FK_saved_places_user" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE CASCADE)`);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_saved_places_userId" ON "saved_places" ("userId")`);
    await q.query(`CREATE TABLE IF NOT EXISTS "saved_searches" (
      "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
      "userId" uuid NOT NULL,
      "place" character varying(120),
      "latitude" double precision,
      "longitude" double precision,
      "listingType" character varying(20),
      "maxPrice" integer,
      "minBeds" smallint,
      "furnished" boolean NOT NULL DEFAULT false,
      "travelMode" character varying(5),
      "travelMinutes" smallint,
      "often" character varying(5) NOT NULL DEFAULT 'now',
      "byApp" boolean NOT NULL DEFAULT true,
      "byEmail" boolean NOT NULL DEFAULT true,
      "bySms" boolean NOT NULL DEFAULT false,
      "paused" boolean NOT NULL DEFAULT false,
      "seenAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
      "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
      CONSTRAINT "PK_saved_searches" PRIMARY KEY ("id"),
      CONSTRAINT "FK_saved_searches_user" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE CASCADE)`);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_saved_searches_userId" ON "saved_searches" ("userId")`);
    await q.query(`CREATE TABLE IF NOT EXISTS "saved_search_homes" (
      "searchId" uuid NOT NULL,
      "propertyId" uuid NOT NULL,
      "foundAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
      "sentAt" TIMESTAMP WITH TIME ZONE,
      CONSTRAINT "PK_saved_search_homes" PRIMARY KEY ("searchId", "propertyId"),
      CONSTRAINT "FK_saved_search_homes_search" FOREIGN KEY ("searchId") REFERENCES "saved_searches"("id") ON DELETE CASCADE,
      CONSTRAINT "FK_saved_search_homes_property" FOREIGN KEY ("propertyId") REFERENCES "property"("id") ON DELETE CASCADE)`);
    await q.query(`CREATE TABLE IF NOT EXISTS "city_requests" (
      "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
      "city" character varying(60) NOT NULL,
      "email" character varying(254) NOT NULL,
      "userId" uuid,
      "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
      CONSTRAINT "PK_city_requests" PRIMARY KEY ("id"),
      CONSTRAINT "UQ_city_requests_city_email" UNIQUE ("city", "email"))`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP TABLE IF EXISTS "city_requests"`);
    await q.query(`DROP TABLE IF EXISTS "saved_search_homes"`);
    await q.query(`DROP TABLE IF EXISTS "saved_searches"`);
    await q.query(`DROP TABLE IF EXISTS "saved_places"`);
    await q.query(`DROP INDEX IF EXISTS "IDX_property_publishedAt"`);
    await q.query(`ALTER TABLE "property" DROP COLUMN IF EXISTS "publishedAt"`);
  }
}
