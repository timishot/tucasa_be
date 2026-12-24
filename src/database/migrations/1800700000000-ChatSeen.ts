import { MigrationInterface, QueryRunner } from 'typeorm';

/** When messages arrived and were read, and how far a landlord has read their agent's chats. */
export class ChatSeen1800700000000 implements MigrationInterface {
  name = 'ChatSeen1800700000000';

  async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "message" ADD COLUMN IF NOT EXISTS "deliveredAt" timestamptz, ADD COLUMN IF NOT EXISTS "readAt" timestamptz`);
    await q.query(`
      CREATE TABLE IF NOT EXISTS "chat_readers" (
        "conversationId" uuid NOT NULL REFERENCES "conversation"("id") ON DELETE CASCADE,
        "userId" uuid NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
        "seenAt" timestamptz NOT NULL,
        PRIMARY KEY ("conversationId", "userId")
      )`);
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP TABLE IF EXISTS "chat_readers"`);
    await q.query(`ALTER TABLE "message" DROP COLUMN IF EXISTS "deliveredAt", DROP COLUMN IF EXISTS "readAt"`);
  }
}
