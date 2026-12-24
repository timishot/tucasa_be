import { MigrationInterface, QueryRunner } from 'typeorm';

/** What a home's landlord or agent says about its flag, and what the decision did with the held money. */
export class FlagAnswers1800500000000 implements MigrationInterface {
  name = 'FlagAnswers1800500000000';

  async up(q: QueryRunner): Promise<void> {
    await q.query(`
      ALTER TABLE "property_flags"
        ADD COLUMN IF NOT EXISTS "answers" jsonb NOT NULL DEFAULT '[]',
        ADD COLUMN IF NOT EXISTS "settledKobo" bigint NOT NULL DEFAULT 0,
        ADD COLUMN IF NOT EXISTS "settledCount" integer NOT NULL DEFAULT 0,
        ADD COLUMN IF NOT EXISTS "askedAgainAt" timestamp,
        ADD COLUMN IF NOT EXISTS "lookedAgainAt" timestamp
    `);
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query(`
      ALTER TABLE "property_flags"
        DROP COLUMN IF EXISTS "lookedAgainAt", DROP COLUMN IF EXISTS "askedAgainAt",
        DROP COLUMN IF EXISTS "settledCount", DROP COLUMN IF EXISTS "settledKobo", DROP COLUMN IF EXISTS "answers"
    `);
  }
}
