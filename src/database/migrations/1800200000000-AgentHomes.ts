import { MigrationInterface, QueryRunner } from 'typeorm';

const HOME = [
  `"listedById" uuid`,
  `"forLandlordSince" timestamptz`,
  `"landlordApprovedAt" timestamptz`,
  `"sentBackAt" timestamptz`,
  `"sentBackAbout" text[]`,
  `"sentBackNote" text`,
  `"landlordNudges" int NOT NULL DEFAULT 0`,
  `"forIdCheckSince" timestamptz`,
  `"newPin" jsonb`,
  `"agentChange" jsonb`,
];

/** Homes an agent lists for a landlord, changes waiting for a yes, and moved pins. */
export class AgentHomes1800200000000 implements MigrationInterface {
  name = 'AgentHomes1800200000000';

  async up(q: QueryRunner): Promise<void> {
    for (const c of HOME) await q.query(`ALTER TABLE "property" ADD COLUMN IF NOT EXISTS ${c}`);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_property_listed_by" ON "property" ("listedById")`);
    await q.query(`ALTER TABLE "agent_assignment" ADD COLUMN IF NOT EXISTS "listingAskedAt" timestamptz`);
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "agent_assignment" DROP COLUMN IF EXISTS "listingAskedAt"`);
    await q.query(`DROP INDEX IF EXISTS "IDX_property_listed_by"`);
    for (const c of HOME) await q.query(`ALTER TABLE "property" DROP COLUMN IF EXISTS ${c.split(' ')[0]}`);
  }
}
