import { MigrationInterface, QueryRunner } from 'typeorm';

/** A tenant who cancels after paying gets everything back except TuCasa's service fee. */
export class RefundKeepsServiceFee1798000000000 implements MigrationInterface {
  name = 'RefundKeepsServiceFee1798000000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "refunds" ADD COLUMN IF NOT EXISTS "serviceFeeKeptKobo" bigint NOT NULL DEFAULT 0`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "refunds" DROP COLUMN IF EXISTS "serviceFeeKeptKobo"`);
  }
}
