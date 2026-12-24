import { MigrationInterface, QueryRunner } from 'typeorm';

/** What people see on their Notifications page. */
export class Notifications1798300000000 implements MigrationInterface {
  name = 'Notifications1798300000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE TABLE IF NOT EXISTS "notifications" (
        "id" uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
        "userId" uuid NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
        "key" character varying(120) NOT NULL,
        "fromName" character varying(160),
        "text" text NOT NULL,
        "linkLabel" character varying(60),
        "href" character varying(300),
        "readAt" timestamptz,
        "createdAt" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "UQ_notifications_user_key" UNIQUE ("userId", "key")
      )`);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_notifications_user_newest" ON "notifications" ("userId", "createdAt" DESC)`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP TABLE IF EXISTS "notifications"`);
  }
}
