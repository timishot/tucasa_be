import { MigrationInterface, QueryRunner } from 'typeorm';

/** Tenants' ID checks. The photos themselves are in the private file store. */
export class IdentityChecks1798100000000 implements MigrationInterface {
  name = 'IdentityChecks1798100000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE TABLE IF NOT EXISTS "identity_checks" (
        "id" uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
        "userId" uuid NOT NULL UNIQUE REFERENCES "user"("id") ON DELETE CASCADE,
        "status" character varying(20) NOT NULL DEFAULT 'draft',
        "documentType" character varying(30),
        "files" jsonb NOT NULL DEFAULT '[]',
        "reasonCode" character varying(30),
        "reason" text,
        "sentAt" timestamptz,
        "checkedAt" timestamptz,
        "checkedBy" uuid,
        "createdAt" timestamptz NOT NULL DEFAULT now(),
        "updatedAt" timestamptz NOT NULL DEFAULT now()
      )`);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_identity_checks_status" ON "identity_checks" ("status", "sentAt")`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP TABLE IF EXISTS "identity_checks"`);
  }
}
