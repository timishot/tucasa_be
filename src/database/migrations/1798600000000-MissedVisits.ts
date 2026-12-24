import { MigrationInterface, QueryRunner } from 'typeorm';

/** Visits the landlord or agent missed, and the pause after too many of them. */
export class MissedVisits1798600000000 implements MigrationInterface {
  name = 'MissedVisits1798600000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE TABLE IF NOT EXISTS "missed_visits" (
        "id" uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
        "viewingId" uuid NOT NULL REFERENCES "viewings"("id") ON DELETE CASCADE,
        "hostUserId" uuid NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
        "tenantNote" character varying(500),
        "answerBy" timestamptz NOT NULL,
        "answer" character varying(20),
        "answerNote" character varying(1000),
        "answeredAt" timestamptz,
        "decision" character varying(10),
        "decidedAt" timestamptz,
        "decidedBy" uuid,
        "countedAt" timestamptz,
        "createdAt" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "UQ_missed_visits_viewing" UNIQUE ("viewingId")
      )`);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_missed_visits_host" ON "missed_visits" ("hostUserId", "countedAt")`);
    await q.query(`
      CREATE TABLE IF NOT EXISTS "visit_pauses" (
        "id" uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
        "hostUserId" uuid NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
        "liftedAt" timestamptz,
        "liftedBy" uuid,
        "createdAt" timestamptz NOT NULL DEFAULT now()
      )`);
    await q.query(`CREATE UNIQUE INDEX IF NOT EXISTS "UQ_visit_pauses_active" ON "visit_pauses" ("hostUserId") WHERE "liftedAt" IS NULL`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP TABLE IF EXISTS "visit_pauses"`);
    await q.query(`DROP TABLE IF EXISTS "missed_visits"`);
  }
}
