import { MigrationInterface, QueryRunner } from 'typeorm';

/** Whose listing a landlord took over, so that agent is told what happened to it. */
export class TakenBack1800400000000 implements MigrationInterface {
  name = 'TakenBack1800400000000';

  async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "property" ADD COLUMN IF NOT EXISTS "takenFromId" uuid, ADD COLUMN IF NOT EXISTS "takenAt" timestamptz`);
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "property" DROP COLUMN IF EXISTS "takenAt", DROP COLUMN IF EXISTS "takenFromId"`);
  }
}
