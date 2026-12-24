import { MigrationInterface, QueryRunner } from 'typeorm';

/** Who looked at a home (once a day each), and the agent's own checklist for it. */
export class HomeViewsAndAgentChecks1799700000000 implements MigrationInterface {
  name = 'HomeViewsAndAgentChecks1799700000000';

  async up(q: QueryRunner): Promise<void> {
    await q.query(`CREATE TABLE IF NOT EXISTS "home_views" (
      "propertyId" uuid NOT NULL REFERENCES "property"("id") ON DELETE CASCADE,
      "viewerId" uuid NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
      "day" date NOT NULL,
      PRIMARY KEY ("propertyId","day","viewerId"))`);
    await q.query(`ALTER TABLE "property" ADD COLUMN IF NOT EXISTS "agentChecks" jsonb`);
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "property" DROP COLUMN IF EXISTS "agentChecks"`);
    await q.query(`DROP TABLE IF EXISTS "home_views"`);
  }
}
