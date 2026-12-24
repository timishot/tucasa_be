import { MigrationInterface, QueryRunner } from 'typeorm';

/** A call leaves one line in the chat: how long it was, or 0 when nobody picked up. */
export class Calls1799300000000 implements MigrationInterface {
  name = 'Calls1799300000000';

  async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "message" ADD COLUMN IF NOT EXISTS "callSeconds" integer`);
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "message" DROP COLUMN IF EXISTS "callSeconds"`);
  }
}
