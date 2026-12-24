// modules/reviews/review-rules.ts: when a tenant can review, with no database in it.
import type { ReviewKind } from '@entities/review/review.entity';
import { addDays, addMonths, todayInLagos, type Stay } from '@/modules/booking/tenancy';

/** The review of a year opens this long before it ends. */
export const YEAR_OPENS_DAYS = 14;
/** After this, a visit is too long ago to review fairly. */
export const VISIT_DAYS = 60;
/** Tenants are asked an hour after the visit started, not while they're still at the home. */
export const ASK_AFTER_VISIT_MS = 3_600_000;

interface StayFacts extends Stay {
  /** A second or later year: they were already asked about their first month. */
  renewed: boolean;
  /** Their last day, if they said they're moving out. */
  leftOn?: string | null;
}

/** The review a stay is ready for now, if any. Once the year's opens, the first month's closes. */
export function stayReviewDue({ from, to, renewed, leftOn }: StayFacts, now: Date): Exclude<ReviewKind, 'visit'> | null {
  const today = todayInLagos(now);
  if (today >= addDays(to, -YEAR_OPENS_DAYS) || (leftOn && today > leftOn)) return 'year';
  return !renewed && today >= addMonths(from, 1) ? 'month' : null;
}

export const visitReviewDue = (startsAt: Date, now: Date): boolean => {
  const since = now.getTime() - startsAt.getTime();
  return since >= 0 && since <= VISIT_DAYS * 86_400_000;
};
