/**
 * What a tenant gets back when they cancel after paying, as plain functions
 * so they can be tested without a database.
 */

/** The landlord is paid no sooner than this, so the money is still with TuCasa. */
export const TENANT_CANCEL_HOURS = 48;

export const cancelUntil = (paidAt: Date) =>
  new Date(new Date(paidAt).getTime() + TENANT_CANCEL_HOURS * 3_600_000);

export const canStillCancel = (paidAt: Date, now = new Date()) => now < cancelUntil(paidAt);

/** Everything comes back except TuCasa's service fee, as it was charged. */
export function cancellationAmounts(paidKobo: number, serviceFeeKobo: number) {
  const keptKobo = Math.min(Math.max(serviceFeeKobo, 0), paidKobo);
  return { paidKobo, serviceFeeKobo: keptKobo, refundKobo: paidKobo - keptKobo };
}
