import { MigrationInterface, QueryRunner } from 'typeorm';

/** Invite codes that work more than once, and meeting an applicant before anyone approves them. */
export class AgentsDesk1801300000000 implements MigrationInterface {
  name = 'AgentsDesk1801300000000';

  async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "agent_code" ADD COLUMN IF NOT EXISTS "maxUses" integer NOT NULL DEFAULT 1, ADD COLUMN IF NOT EXISTS "uses" integer NOT NULL DEFAULT 0, ADD COLUMN IF NOT EXISTS "offAt" TIMESTAMPTZ, ADD COLUMN IF NOT EXISTS "email" character varying(254), ADD COLUMN IF NOT EXISTS "areas" character varying(200)`);
    await q.query(`UPDATE "agent_code" SET "uses" = 1 WHERE "usedById" IS NOT NULL AND "uses" = 0`);
    await q.query(`ALTER TABLE "agent_profile" ADD COLUMN IF NOT EXISTS "codeId" uuid, ADD COLUMN IF NOT EXISTS "meetAt" TIMESTAMPTZ, ADD COLUMN IF NOT EXISTS "meetPlace" character varying(200), ADD COLUMN IF NOT EXISTS "meetById" uuid, ADD COLUMN IF NOT EXISTS "metAt" TIMESTAMPTZ, ADD COLUMN IF NOT EXISTS "metById" uuid, ADD COLUMN IF NOT EXISTS "metNote" text, ADD COLUMN IF NOT EXISTS "idCheckedAt" TIMESTAMPTZ, ADD COLUMN IF NOT EXISTS "idCheckedById" uuid`);
    await q.query(`UPDATE "agent_profile" g SET "codeId" = c."id" FROM "agent_code" c WHERE c."usedById" = g."userId" AND g."codeId" IS NULL`);
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "agent_profile" DROP COLUMN IF EXISTS "codeId", DROP COLUMN IF EXISTS "meetAt", DROP COLUMN IF EXISTS "meetPlace", DROP COLUMN IF EXISTS "meetById", DROP COLUMN IF EXISTS "metAt", DROP COLUMN IF EXISTS "metById", DROP COLUMN IF EXISTS "metNote", DROP COLUMN IF EXISTS "idCheckedAt", DROP COLUMN IF EXISTS "idCheckedById"`);
    await q.query(`ALTER TABLE "agent_code" DROP COLUMN IF EXISTS "maxUses", DROP COLUMN IF EXISTS "uses", DROP COLUMN IF EXISTS "offAt", DROP COLUMN IF EXISTS "email", DROP COLUMN IF EXISTS "areas"`);
  }
}
