import { MigrationInterface, QueryRunner } from 'typeorm';

/** Marketplace items, saved items, and chats that are about an item instead of a home. */
export class Marketplace1797900000000 implements MigrationInterface {
  name = 'Marketplace1797900000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`CREATE TABLE IF NOT EXISTS "market_item" (
      "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
      "sellerId" uuid NOT NULL,
      "title" character varying(100) NOT NULL,
      "description" character varying(1000),
      "category" character varying(20) NOT NULL,
      "condition" character varying(20) NOT NULL,
      "price" integer NOT NULL,
      "boughtYear" smallint,
      "size" character varying(60),
      "canDeliver" boolean NOT NULL DEFAULT false,
      "deliveryFee" integer,
      "area" character varying(60) NOT NULL,
      "city" character varying(40) NOT NULL,
      "photos" text array NOT NULL,
      "status" character varying(20) NOT NULL DEFAULT 'selling',
      "buyerId" uuid,
      "agreedPrice" integer,
      "reservedAt" TIMESTAMP WITH TIME ZONE,
      "meetAt" TIMESTAMP WITH TIME ZONE,
      "meetPlace" character varying(120),
      "soldAt" TIMESTAMP WITH TIME ZONE,
      "createdAt" TIMESTAMP NOT NULL DEFAULT now(),
      "updatedAt" TIMESTAMP NOT NULL DEFAULT now(),
      CONSTRAINT "PK_market_item_id" PRIMARY KEY ("id"),
      CONSTRAINT "FK_market_item_seller" FOREIGN KEY ("sellerId") REFERENCES "user"("id") ON DELETE CASCADE,
      CONSTRAINT "FK_market_item_buyer" FOREIGN KEY ("buyerId") REFERENCES "user"("id") ON DELETE SET NULL)`);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_market_item_sellerId" ON "market_item" ("sellerId")`);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_market_item_status_createdAt" ON "market_item" ("status", "createdAt")`);
    await q.query(`CREATE TABLE IF NOT EXISTS "saved_item" (
      "userId" uuid NOT NULL,
      "itemId" uuid NOT NULL,
      "createdAt" TIMESTAMP NOT NULL DEFAULT now(),
      CONSTRAINT "PK_saved_item" PRIMARY KEY ("userId", "itemId"),
      CONSTRAINT "FK_saved_item_user" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE CASCADE,
      CONSTRAINT "FK_saved_item_item" FOREIGN KEY ("itemId") REFERENCES "market_item"("id") ON DELETE CASCADE)`);
    await q.query(`ALTER TABLE "conversation" ALTER COLUMN "propertyId" DROP NOT NULL`);
    await q.query(`ALTER TABLE "conversation" ADD COLUMN IF NOT EXISTS "itemId" uuid`);
    await q.query(`ALTER TABLE "conversation" ADD CONSTRAINT "FK_conversation_item" FOREIGN KEY ("itemId") REFERENCES "market_item"("id") ON DELETE SET NULL`);
    await q.query(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_conversation_people_item" ON "conversation" ("participantOneId", "participantTwoId", "itemId")`);
  }

  /** Chats about items have no home, so they go too: the old table can't hold them. */
  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DELETE FROM "message" WHERE "conversationId" IN (SELECT "id" FROM "conversation" WHERE "propertyId" IS NULL)`);
    await q.query(`DELETE FROM "conversation" WHERE "propertyId" IS NULL`);
    await q.query(`DROP INDEX IF EXISTS "IDX_conversation_people_item"`);
    await q.query(`ALTER TABLE "conversation" DROP CONSTRAINT IF EXISTS "FK_conversation_item"`);
    await q.query(`ALTER TABLE "conversation" DROP COLUMN IF EXISTS "itemId"`);
    await q.query(`ALTER TABLE "conversation" ALTER COLUMN "propertyId" SET NOT NULL`);
    await q.query(`DROP TABLE IF EXISTS "saved_item"`);
    await q.query(`DROP TABLE IF EXISTS "market_item"`);
  }
}
