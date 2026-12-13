import { MigrationInterface, QueryRunner } from 'typeorm';

/** Each home's pin on the map. */
export class PropertyLocation1797300000000 implements MigrationInterface {
  name = 'PropertyLocation1797300000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "property" ADD COLUMN IF NOT EXISTS "latitude" double precision`);
    await q.query(`ALTER TABLE "property" ADD COLUMN IF NOT EXISTS "longitude" double precision`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "property" DROP COLUMN IF EXISTS "longitude"`);
    await q.query(`ALTER TABLE "property" DROP COLUMN IF EXISTS "latitude"`);
  }
}
