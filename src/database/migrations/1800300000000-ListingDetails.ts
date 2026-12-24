import { MigrationInterface, QueryRunner } from 'typeorm';

const COLUMNS: Record<string, string[]> = {
  property: [`"title" varchar(80)`, `"flat" varchar(80)`, `"nearby" jsonb`],
  space_overview: [`"floor" varchar(40)`, `"furnishing" varchar(10)`, `"rooms" jsonb`],
  amenities: [`"features" jsonb`],
  rules_preferences: [`"tenantTypes" jsonb`, `"optionalDocuments" jsonb`, `"guarantorFormUrl" text`, `"rulesFileUrl" text`, `"rulesFileName" varchar(120)`],
};

const BILLS = ['electricityType', 'waterType', 'wasteDisposalType', 'internetType'];

/** What the listing steps ask for: a title, the floor, each room, and which documents are optional. */
export class ListingDetails1800300000000 implements MigrationInterface {
  name = 'ListingDetails1800300000000';

  async up(q: QueryRunner): Promise<void> {
    for (const [table, columns] of Object.entries(COLUMNS)) for (const c of columns) await q.query(`ALTER TABLE "${table}" ADD COLUMN IF NOT EXISTS ${c}`);
    for (const kind of ['room', 'hostel_room']) await q.query(`ALTER TYPE "public"."property_listingtype_enum" ADD VALUE IF NOT EXISTS '${kind}'`);
    // No type means the home doesn't have it.
    for (const b of BILLS) await q.query(`ALTER TABLE "rental_conditions" ALTER COLUMN "${b}" DROP NOT NULL`);
    await q.query(`UPDATE "space_overview" SET "furnishing" = 'fully' WHERE "bedroomFurnished" AND "furnishing" IS NULL`);
  }

  // Postgres can't take a value out of a type, so 'room' and 'hostel_room' stay.
  async down(q: QueryRunner): Promise<void> {
    for (const b of BILLS) {
      await q.query(`UPDATE "rental_conditions" SET "${b}" = 'included' WHERE "${b}" IS NULL`);
      await q.query(`ALTER TABLE "rental_conditions" ALTER COLUMN "${b}" SET NOT NULL`);
    }
    for (const [table, columns] of Object.entries(COLUMNS)) for (const c of columns) await q.query(`ALTER TABLE "${table}" DROP COLUMN IF EXISTS ${c.split(' ')[0]}`);
  }
}
