import { MigrationInterface, QueryRunner } from 'typeorm';

/** Whether a landlord checks what their agent lists before TuCasa sees it. */
export class AgentListing1800000000000 implements MigrationInterface {
  name = 'AgentListing1800000000000';

  async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "agent_assignment" ADD COLUMN IF NOT EXISTS "checksListings" boolean NOT NULL DEFAULT true`);
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "agent_assignment" DROP COLUMN IF EXISTS "checksListings"`);
  }
}
