// common/utils/working-days.ts

/** Money from a tenant is held this long before it's approved for payout. */
export const PAYOUT_HOLD_WORKING_DAYS = 2;

/**
 * `date` plus `days` working days (Monday to Friday), same time of day.
 * Public holidays are not counted out yet.
 */
export function addWorkingDays(date: Date, days: number): Date {
  const out = new Date(date);
  let left = days;
  while (left > 0) {
    out.setUTCDate(out.getUTCDate() + 1);
    const day = out.getUTCDay();
    if (day !== 0 && day !== 6) left--;
  }
  return out;
}

/** When a payment's shares can be paid out to landlords and agents. */
export const payoutAvailableAt = (paidAt: Date) =>
  addWorkingDays(paidAt, PAYOUT_HOLD_WORKING_DAYS);

export type ShareStage = 'pending' | 'available' | 'paid' | 'refunded';

/**
 * Where one share of a payment stands, for landlords, agents and admins:
 * pending (inside the hold), available (approved, not yet sent), paid,
 * or refunded.
 */
export function shareStage(
  a: { status: string; availableAt?: Date | null },
  paidAt?: Date | null,
  now = new Date(),
): { stage: ShareStage; availableAt: Date | null } {
  const availableAt = a.availableAt ?? (paidAt ? payoutAvailableAt(new Date(paidAt)) : null);
  if (a.status === 'REFUNDED') return { stage: 'refunded', availableAt };
  if (a.status === 'RELEASED') return { stage: 'paid', availableAt };
  if (availableAt && now < availableAt) return { stage: 'pending', availableAt };
  return { stage: 'available', availableAt };
}
