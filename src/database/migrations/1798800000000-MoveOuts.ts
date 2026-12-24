import { MigrationInterface, QueryRunner } from 'typeorm';

/** Moving out: the notice, the check of the home, and the caution fee going back. */
export class MoveOuts1798800000000 implements MigrationInterface {
  name = 'MoveOuts1798800000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE TABLE IF NOT EXISTS "move_outs" (
        "id" uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
        "bookingId" uuid NOT NULL REFERENCES "bookings"("id") ON DELETE CASCADE,
        "status" character varying(12) NOT NULL DEFAULT 'open',
        "outcome" character varying(20),
        "closedAt" timestamptz,
        "noticeAt" timestamptz,
        "lastDay" date NOT NULL,
        "why" character varying(1000),
        "reminded" integer NOT NULL DEFAULT 0,
        "agentUserId" uuid REFERENCES "user"("id") ON DELETE SET NULL,
        "agentReportedAt" timestamptz,
        "agentFound" character varying(2000),
        "agentCostKobo" bigint,
        "checkedAt" timestamptz,
        "checkedById" uuid REFERENCES "user"("id") ON DELETE SET NULL,
        "heldKobo" bigint,
        "keepKobo" bigint,
        "damage" character varying(2000),
        "photos" jsonb NOT NULL DEFAULT '[]',
        "disagreeBy" timestamptz,
        "disputedAt" timestamptz,
        "disputeText" character varying(2000),
        "disputePhotos" jsonb NOT NULL DEFAULT '[]',
        "landlordReplyAt" timestamptz,
        "landlordReply" character varying(2000),
        "landlordReplyPhotos" jsonb NOT NULL DEFAULT '[]',
        "agentReplyAt" timestamptz,
        "agentReply" character varying(2000),
        "agentReplyPhotos" jsonb NOT NULL DEFAULT '[]',
        "decidedAt" timestamptz,
        "decidedById" uuid REFERENCES "user"("id") ON DELETE SET NULL,
        "decidedKeepKobo" bigint,
        "decidedWhy" character varying(1000),
        "createdAt" timestamptz NOT NULL DEFAULT now(),
        "updatedAt" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "UQ_move_outs_booking" UNIQUE ("bookingId")
      )`);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_move_outs_status" ON "move_outs" ("status")`);
    await q.query(`ALTER TABLE "refunds" ADD COLUMN IF NOT EXISTS "forCaution" boolean NOT NULL DEFAULT false`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "refunds" DROP COLUMN IF EXISTS "forCaution"`);
    await q.query(`DROP TABLE IF EXISTS "move_outs"`);
  }
}
