import { MigrationInterface, QueryRunner } from 'typeorm';

/** Tenants a landlord adds by hand. */
export class LandlordTenants1797700000000 implements MigrationInterface {
  name = 'LandlordTenants1797700000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`CREATE TABLE IF NOT EXISTS "landlord_tenant" (
      "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
      "landlordUserId" uuid NOT NULL,
      "propertyId" uuid NOT NULL,
      "name" character varying(100) NOT NULL,
      "email" character varying(200),
      "phone" character varying(30) NOT NULL,
      "unit" character varying(60),
      "rentAYear" integer NOT NULL,
      "movedInOn" date NOT NULL,
      "leaseEndsOn" date,
      "emergencyName" character varying(100),
      "emergencyPhone" character varying(30),
      "notes" character varying(500),
      "movedOutOn" date,
      "createdAt" TIMESTAMP NOT NULL DEFAULT now(),
      "updatedAt" TIMESTAMP NOT NULL DEFAULT now(),
      CONSTRAINT "PK_landlord_tenant_id" PRIMARY KEY ("id"))`);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_landlord_tenant_landlordUserId" ON "landlord_tenant" ("landlordUserId")`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP TABLE IF EXISTS "landlord_tenant"`);
  }
}
