import { MigrationInterface, QueryRunner } from 'typeorm';

/** What the tenant told the host before a visit, who cancelled one, and why a tenant passed on a home. */
export class VisitDetails1799400000000 implements MigrationInterface {
  name = 'VisitDetails1799400000000';

  async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "viewings" ADD COLUMN IF NOT EXISTS "tenantNote" varchar(300)`);
    await q.query(`ALTER TABLE "viewings" ADD COLUMN IF NOT EXISTS "cancelledBy" varchar(10)`);
    await q.query(`UPDATE "viewings" SET "cancelledBy" = 'tenant' WHERE "status" = 'cancelled' AND "cancelReason" = 'Cancelled by the tenant'`);
    await q.query(`UPDATE "viewings" SET "cancelledBy" = 'host' WHERE "status" = 'cancelled' AND "cancelReason" = 'Cancelled by the host'`);
    await q.query(`ALTER TABLE "bookings" ADD COLUMN IF NOT EXISTS "passReason" varchar(60)`);
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "bookings" DROP COLUMN IF EXISTS "passReason"`);
    await q.query(`ALTER TABLE "viewings" DROP COLUMN IF EXISTS "cancelledBy"`);
    await q.query(`ALTER TABLE "viewings" DROP COLUMN IF EXISTS "tenantNote"`);
  }
}
