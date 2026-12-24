import { MigrationInterface, QueryRunner } from 'typeorm';

/** Documents a landlord or agent asked a tenant for after the request came in. */
export class DocumentsAsked1801000000000 implements MigrationInterface {
  name = 'DocumentsAsked1801000000000';

  async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "bookings" ADD COLUMN IF NOT EXISTS "documentsAsked" jsonb NOT NULL DEFAULT '[]'`);
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "bookings" DROP COLUMN IF EXISTS "documentsAsked"`);
  }
}
