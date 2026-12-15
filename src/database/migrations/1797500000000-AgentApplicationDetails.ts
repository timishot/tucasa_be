import { MigrationInterface, QueryRunner } from 'typeorm';

/** The agent application's experience answer and government ID. */
export class AgentApplicationDetails1797500000000 implements MigrationInterface {
  name = 'AgentApplicationDetails1797500000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "agent_profile" ADD COLUMN IF NOT EXISTS "experience" character varying(20)`);
    await q.query(`ALTER TABLE "agent_profile" ADD COLUMN IF NOT EXISTS "idDocumentUrl" character varying`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "agent_profile" DROP COLUMN IF EXISTS "idDocumentUrl"`);
    await q.query(`ALTER TABLE "agent_profile" DROP COLUMN IF EXISTS "experience"`);
  }
}
