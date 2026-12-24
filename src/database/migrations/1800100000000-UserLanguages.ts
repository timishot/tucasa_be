import { MigrationInterface, QueryRunner } from 'typeorm';

/** The languages a landlord speaks, shown to tenants with "About you". */
export class UserLanguages1800100000000 implements MigrationInterface {
  name = 'UserLanguages1800100000000';

  async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "user" ADD COLUMN IF NOT EXISTS "languages" varchar(120)`);
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "user" DROP COLUMN IF EXISTS "languages"`);
  }
}
