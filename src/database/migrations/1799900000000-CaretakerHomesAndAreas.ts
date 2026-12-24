import { MigrationInterface, QueryRunner } from 'typeorm';

/** Which homes, or areas, a landlord wants a caretaker for. */
export class CaretakerHomesAndAreas1799900000000 implements MigrationInterface {
  name = 'CaretakerHomesAndAreas1799900000000';

  async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "agent_request" ADD COLUMN IF NOT EXISTS "propertyIds" uuid array`);
    await q.query(`ALTER TABLE "agent_request" ADD COLUMN IF NOT EXISTS "forNewHomes" boolean NOT NULL DEFAULT false`);
    await q.query(`ALTER TABLE "agent_assignment" ADD COLUMN IF NOT EXISTS "areas" text array`);
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "agent_assignment" DROP COLUMN IF EXISTS "areas"`);
    await q.query(`ALTER TABLE "agent_request" DROP COLUMN IF EXISTS "forNewHomes", DROP COLUMN IF EXISTS "propertyIds"`);
  }
}
