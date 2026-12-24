// modules/renewals/renewal-rules.ts: the timing rules for another year, with no database in them.
import type { Renewal } from '@entities/renewal/renewal.entity';
import { addDays, daysBetween, endOfDay, todayInLagos } from '@/modules/booking/tenancy';

/** Both sides are reminded this many days before the year ends. The first is also when an offer can be made. */
export const REMIND_DAYS = [90, 60, 30] as const;
export const OPENS_DAYS = REMIND_DAYS[0];
/** Paid this long before the end, so an empty home can be let again in time. */
const PAY_BEFORE_DAYS = 30;
/** A late offer still leaves the tenant this long to pay. */
const AT_LEAST_DAYS = 7;
/** With nothing settled this close to the end, TuCasa steps in. */
export const OPS_DAYS = 30;
export const ANSWER_PRICE_MS = 2 * 86_400_000;

export type RenewalStage = 'early' | 'waiting' | 'offered' | 'price_asked' | 'lapsed' | 'not_renewed' | 'leaving' | 'renewed' | 'ended';

/** When the tenant has to have paid by, for an offer made now. */
export function payBy(yearEnds: string, now: Date): Date {
  const usual = addDays(yearEnds, -PAY_BEFORE_DAYS);
  const soonest = addDays(todayInLagos(now), AT_LEAST_DAYS);
  const day = usual > soonest ? usual : soonest;
  return endOfDay(day > yearEnds ? yearEnds : day);
}

export const opensOn = (yearEnds: string): string => addDays(yearEnds, -OPENS_DAYS);

type Timing = Pick<Renewal, 'status' | 'payBy'>;

/** Where it stands. An offer nobody paid in time has lapsed, and the landlord can make another. */
export function renewalStage(r: Timing | null, yearEnds: string, now: Date): RenewalStage {
  if (r?.status === 'renewed') return 'renewed';
  if (todayInLagos(now) > yearEnds) return 'ended';
  if (r?.status === 'not_renewed' || r?.status === 'leaving') return r.status;
  if (r && (r.status === 'offered' || r.status === 'price_asked')) return r.payBy && now > r.payBy ? 'lapsed' : r.status;
  return daysBetween(todayInLagos(now), yearEnds) > OPENS_DAYS ? 'early' : 'waiting';
}

/** The tenant can pay now. Asking for a price doesn't take the offer away. */
export const canPay = (stage: RenewalStage) => stage === 'offered' || stage === 'price_asked';

/** Nobody has decided yet, or they have and it isn't paid. */
export const unsettled = (stage: RenewalStage) => ['waiting', 'offered', 'price_asked', 'lapsed'].includes(stage);

/** The reminder to send now, if one is due. Only the latest one, after a gap. */
export function reminderDue(reminded: number | null, daysLeft: number): number | null {
  if (daysLeft < 0) return null;
  const due = REMIND_DAYS.filter((d) => daysLeft <= d).pop() ?? null;
  return due !== null && (reminded === null || due < reminded) ? due : null;
}
