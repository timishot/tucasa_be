import { MigrationInterface, QueryRunner } from 'typeorm';

/** Who started a payout account change, and card payments a tenant's bank asked back. */
export class PayoutChecks1801900000000 implements MigrationInterface {
  name = 'PayoutChecks1801900000000';

  async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "bank_changes" ADD "source" varchar(8) NOT NULL DEFAULT 'staff'`);
    await q.query(`CREATE TABLE "payment_disputes" (
      "id" uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
      "paystackId" varchar(40) NOT NULL UNIQUE,
      "paymentId" uuid REFERENCES "payments"("id") ON DELETE CASCADE,
      "viewingId" uuid REFERENCES "viewings"("id") ON DELETE CASCADE,
      "status" varchar(8) NOT NULL DEFAULT 'open',
      "resolution" varchar(40),
      "amountKobo" bigint,
      "dueAt" timestamptz,
      "closedAt" timestamptz,
      "createdAt" timestamptz NOT NULL DEFAULT now())`);
    await q.query(`CREATE INDEX "IDX_payment_disputes_payment" ON "payment_disputes" ("paymentId")`);
    await q.query(`CREATE INDEX "IDX_payment_disputes_viewing" ON "payment_disputes" ("viewingId")`);
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP TABLE "payment_disputes"`);
    // An account being added by its owner means nothing without where it came from.
    await q.query(`UPDATE "bank_changes" SET "status" = 'cancelled' WHERE "source" <> 'staff' AND "status" = 'code'`);
    await q.query(`ALTER TABLE "bank_changes" DROP COLUMN "source"`);
  }
}
