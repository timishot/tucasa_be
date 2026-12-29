// modules/payouts/payout-holds.ts: reasons money that's due still has to wait.
import type { EntityManager } from 'typeorm';

/** How long a payout account they set themselves waits before any money goes to it. */
export const NEW_ACCOUNT_HOURS = 24;

const HOLDS = {
  refund: 'The tenant may be getting a refund, so this waits until it’s decided',
  dispute: "The tenant's bank is asking for this money back, so this waits until that’s settled",
  taken_down: 'We took this home down, so this waits until that’s decided',
  suspended: 'Their account is suspended, so this waits until that’s lifted',
  bank: 'Their bank account is being changed, so this waits until Finance approves it',
  new_bank: `They changed their bank account less than ${NEW_ACCOUNT_HOURS} hours ago, so this waits`,
  dispute_lost: "The tenant's bank took this money back",
  kept_down: 'We decided to keep this home down',
};
export type PayoutHold = keyof typeof HOLDS;
/** Already decided, so the daily run leaves these out but Finance can still send one. */
export const FINANCE_CAN_SEND: PayoutHold[] = ['dispute_lost', 'kept_down'];

/** Staff asked to give a booking's money back and it's waiting for a second person. */
const refundAsked = (booking: string) => `(
  EXISTS (SELECT 1 FROM "refund_cases" hc WHERE hc."bookingId" = ${booking} AND hc."status" = 'waiting')
  OR EXISTS (SELECT 1 FROM "approvals" ha WHERE ha."kind" = 'refund' AND ha."status" = 'waiting'
       AND (ha."itemId" = (${booking})::text OR ha."itemId" IN (SELECT hy."id"::text FROM "payments" hy WHERE hy."bookingId" = ${booking}))))`;

/** Why it waits, as SQL: one of HOLDS or NULL. An inspection fee has a viewing and no booking here. */
export function holdSql(booking: string, user: string, viewing: string): string {
  const dispute = (status: string) => `EXISTS (SELECT 1 FROM "payment_disputes" hd WHERE hd."status" = '${status}'
       AND (hd."viewingId" = ${viewing} OR hd."paymentId" IN (SELECT hy."id" FROM "payments" hy WHERE hy."bookingId" = ${booking})))`;
  const flagged = (status: string) => `EXISTS (SELECT 1 FROM "property_flags" hf JOIN "bookings" hb ON hb."propertyId" = hf."propertyId" WHERE hb."id" = ${booking} AND hf."status"::text = '${status}')`;
  return `CASE
    WHEN EXISTS (SELECT 1 FROM "refund_cases" hc WHERE hc."bookingId" = ${booking} AND hc."status" = 'to_decide') OR ${refundAsked(booking)} THEN 'refund'
    WHEN ${dispute('open')} THEN 'dispute'
    WHEN ${flagged('under_review')} THEN 'taken_down'
    WHEN EXISTS (SELECT 1 FROM "user" hu WHERE hu."id" = ${user} AND hu."banned") THEN 'suspended'
    WHEN EXISTS (SELECT 1 FROM "bank_changes" hn WHERE hn."userId" = ${user} AND hn."status" = 'waiting') THEN 'bank'
    WHEN EXISTS (SELECT 1 FROM "bank_changes" hn WHERE hn."userId" = ${user} AND hn."status" = 'approved' AND hn."source" <> 'staff'
       AND hn."confirmedAt" > now() - interval '${NEW_ACCOUNT_HOURS} hours') THEN 'new_bank'
    WHEN ${dispute('lost')} THEN 'dispute_lost'
    WHEN ${flagged('upheld')} THEN 'kept_down'
  END`;
}

export async function refundWaiting(em: EntityManager, bookingId: string): Promise<boolean> {
  const [row] = await em.query(`SELECT ${refundAsked('$1::uuid')} AS "waiting"`, [bookingId]);
  return !!row.waiting;
}

type Held = { bookingId?: string | null; viewingId?: string | null; userId: string | null | undefined };

/** Why this can't be sent yet, in plain words, or null. byFinance: someone there chose to send this one. */
export async function payoutHold(em: EntityManager, { bookingId, viewingId, userId }: Held, byFinance = false): Promise<string | null> {
  const [{ why }]: { why: PayoutHold | null }[] = await em.query(`SELECT ${holdSql('$1::uuid', '$2::uuid', '$3::uuid')} AS "why"`, [bookingId ?? null, userId ?? null, viewingId ?? null]);
  if (!why || (byFinance && FINANCE_CAN_SEND.includes(why))) return null;
  return HOLDS[why];
}

/** When money starts going to the account they just set, or null when it already does. */
export async function accountWaitsUntil(em: EntityManager, userId: string): Promise<Date | null> {
  const [row] = await em.query(
    `SELECT MAX("confirmedAt") + interval '${NEW_ACCOUNT_HOURS} hours' AS "until" FROM "bank_changes" WHERE "userId" = $1 AND "status" = 'approved' AND "source" <> 'staff'`,
    [userId],
  );
  return row?.until && row.until > new Date() ? row.until : null;
}
