import { MigrationInterface, QueryRunner } from 'typeorm';

/** Homes TuCasa lists for a landlord: what they asked for, who filled it in, and waiting for their YES. */
export class ListForMe1800600000000 implements MigrationInterface {
  name = 'ListForMe1800600000000';

  async up(q: QueryRunner): Promise<void> {
    await q.query(`
      ALTER TABLE "property"
        ADD COLUMN IF NOT EXISTS "listForMe" jsonb,
        ADD COLUMN IF NOT EXISTS "filledById" uuid,
        ADD COLUMN IF NOT EXISTS "filledAt" timestamptz,
        ADD COLUMN IF NOT EXISTS "forYesSince" timestamptz,
        ADD COLUMN IF NOT EXISTS "yesTextedAt" timestamptz,
        ADD COLUMN IF NOT EXISTS "yesHow" varchar(10),
        ADD COLUMN IF NOT EXISTS "papers" jsonb
    `);
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query(`
      ALTER TABLE "property"
        DROP COLUMN IF EXISTS "papers", DROP COLUMN IF EXISTS "yesHow", DROP COLUMN IF EXISTS "yesTextedAt", DROP COLUMN IF EXISTS "forYesSince",
        DROP COLUMN IF EXISTS "filledAt", DROP COLUMN IF EXISTS "filledById", DROP COLUMN IF EXISTS "listForMe"
    `);
  }
}
