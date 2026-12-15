import { MigrationInterface, QueryRunner } from 'typeorm';

/** Hosts' saved answers in Messages. */
export class QuickReplies1797600000000 implements MigrationInterface {
  name = 'QuickReplies1797600000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`CREATE TABLE IF NOT EXISTS "quick_reply" (
      "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
      "userId" uuid NOT NULL,
      "title" character varying(60) NOT NULL,
      "body" character varying(1000) NOT NULL,
      "createdAt" TIMESTAMP NOT NULL DEFAULT now(),
      CONSTRAINT "PK_quick_reply_id" PRIMARY KEY ("id"))`);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_quick_reply_userId" ON "quick_reply" ("userId")`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP TABLE IF EXISTS "quick_reply"`);
  }
}
