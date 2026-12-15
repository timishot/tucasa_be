import { MigrationInterface, QueryRunner } from 'typeorm';

/** Messages from the Contact us page. */
export class SupportMessages1797400000000 implements MigrationInterface {
  name = 'SupportMessages1797400000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`DO $$ BEGIN
      CREATE TYPE "public"."support_message_topic_enum" AS ENUM('booking', 'payment', 'listing', 'agent', 'other');
    EXCEPTION WHEN duplicate_object THEN null; END $$`);
    await q.query(`CREATE TABLE IF NOT EXISTS "support_message" (
      "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
      "name" character varying(100) NOT NULL,
      "email" character varying(200) NOT NULL,
      "topic" "public"."support_message_topic_enum" NOT NULL DEFAULT 'other',
      "bookingReference" character varying(40),
      "message" text NOT NULL,
      "userId" uuid,
      "createdAt" TIMESTAMP NOT NULL DEFAULT now(),
      CONSTRAINT "PK_support_message_id" PRIMARY KEY ("id"))`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP TABLE IF EXISTS "support_message"`);
    await q.query(`DROP TYPE IF EXISTS "public"."support_message_topic_enum"`);
  }
}
