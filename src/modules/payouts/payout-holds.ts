// modules/payouts/payout-holds.ts: reasons money that's due still has to wait.
import type { EntityManager } from 'typeorm';

/** Why this can't be sent yet, in plain words, or null. */
export async function payoutHold(em: EntityManager, bookingId: string | null, userId: string | null | undefined): Promise<string | null> {
  const [row] = await em.query(
    `SELECT EXISTS (SELECT 1 FROM "refund_cases" WHERE "bookingId" = $1 AND "status" IN ('to_decide', 'waiting')) AS "refund",
            EXISTS (SELECT 1 FROM "bank_changes" WHERE "userId" = $2 AND "status" = 'waiting') AS "bank"`,
    [bookingId, userId ?? null],
  );
  if (row.refund) return 'The tenant asked for a refund, so this waits until it’s decided';
  if (row.bank) return 'Their bank account is being changed, so this waits until Finance approves it';
  return null;
}
