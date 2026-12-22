// modules/viewings/viewing-rules.ts
/**
 * TuCasa's viewing (inspection) rules as plain functions, so they can be
 * tested without a database. Money is in kobo. Times are Lagos time (UTC+1,
 * no daylight saving).
 */

/** Fees a host can pick: Free, ₦2,000, ₦3,000, ₦5,000. */
export const FEE_CHOICES_KOBO = [0, 200_000, 300_000, 500_000] as const;
/** The most a viewing can cost; also the most that comes off a service fee. */
export const MAX_FEE_KOBO = 500_000;
/** Whoever shows the home gets 90%, TuCasa 10%. */
export const HOST_SHARE_PCT = 90;
/** Bookings and free cancellations close this long before the visit. */
export const NOTICE_HOURS = 12;
/** The host can change the fee once in this many days. */
export const FEE_CHANGE_DAYS = 7;
/** Fees paid in this many days before renting come off the service fee. */
export const CREDIT_DAYS = 30;
/** Check in opens this long before the visit. */
export const CHECKIN_OPENS_MIN = 30;
/** The tenant has this long to answer "Did you see the home?". */
export const TENANT_ANSWER_HOURS = 24;
/** An unpaid time is held this long, then goes back to everyone else. */
export const HOLD_MINUTES = 30;
/** A home with this many paid viewings in 30 days and no rental is flagged. */
export const FLAG_VIEWINGS = 8;
export const FLAG_DAYS = 30;

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const LAGOS_OFFSET_MS = HOUR;

export function isFeeChoice(kobo: number): boolean {
  return (FEE_CHOICES_KOBO as readonly number[]).includes(kobo);
}

export function splitFee(feeKobo: number) {
  const host = Math.round((feeKobo * HOST_SHARE_PCT) / 100);
  return { hostKobo: host, tucasaKobo: feeKobo - host };
}

/** When the host may next change the fee, or null if they can now. */
export function nextFeeChange(changedAt: Date | null, now: Date): Date | null {
  if (!changedAt) return null;
  const next = new Date(changedAt.getTime() + FEE_CHANGE_DAYS * DAY);
  return next > now ? next : null;
}

/** A visit can be booked only 12 hours or more ahead. */
export function canBook(startsAt: Date, now: Date): boolean {
  return startsAt.getTime() - now.getTime() >= NOTICE_HOURS * HOUR;
}

/** Tenant cancelling: full refund up to 12 hours before, nothing after. */
export function tenantCancelRefunds(startsAt: Date, now: Date): boolean {
  return canBook(startsAt, now);
}

/** End of the visit's day, in Lagos. */
export function endOfLagosDay(d: Date): Date {
  const local = new Date(d.getTime() + LAGOS_OFFSET_MS);
  local.setUTCHours(23, 59, 59, 999);
  return new Date(local.getTime() - LAGOS_OFFSET_MS);
}

export type CheckinWindow = 'not_yet' | 'open' | 'closed';

/** Check in opens 30 minutes before the visit and closes at the end of that day. */
export function checkinWindow(startsAt: Date, now: Date): CheckinWindow {
  if (now.getTime() < startsAt.getTime() - CHECKIN_OPENS_MIN * 60_000) return 'not_yet';
  if (now > endOfLagosDay(startsAt)) return 'closed';
  return 'open';
}

/** A fresh 4-digit check-in code. `rand` is injectable for tests. */
export function newCheckinCode(rand: () => number = Math.random): string {
  return String(Math.floor(rand() * 10_000)).padStart(4, '0');
}

/**
 * What comes off the service fee when a tenant rents: the smallest of what
 * they paid for viewings in the 30 days before, ₦5,000, and half the fee.
 */
export function viewingCredit(paidFeesKobo: number[], serviceFeeKobo: number): number {
  const paid = paidFeesKobo.reduce((a, b) => a + b, 0);
  return Math.max(0, Math.min(paid, MAX_FEE_KOBO, Math.floor(serviceFeeKobo / 2)));
}

/** 8+ paid viewings in 30 days with no rental flags the home. */
export function shouldFlag(paidViewingsLast30Days: number, rentedInWindow: boolean): boolean {
  return !rentedInWindow && paidViewingsLast30Days >= FLAG_VIEWINGS;
}

export type WeeklyHours = { day: number; from: string; to: string }[];

export interface ViewingScheduleShape {
  /** 0 = Sunday … 6 = Saturday, with "HH:MM" Lagos times. */
  weeklyHours: WeeklyHours;
  /** How often a visit can start, in minutes. */
  everyMinutes: number;
  /** Tenants per slot. */
  perSlot: number;
  /** At least 12. */
  noticeHours: number;
  /** How many days ahead tenants can book. */
  daysAhead: number;
  /** "YYYY-MM-DD" Lagos days with no visits. */
  blockedDates: string[];
}

const toMin = (hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
};

/**
 * The times a tenant can pick: the host's weekly hours, minus blocked days,
 * full slots, anything under the notice and anything after `until` (the end
 * of their 7-day approval).
 */
export function openSlots(
  s: ViewingScheduleShape,
  now: Date,
  until: Date | null,
  bookedCounts: Map<number, number>,
): Date[] {
  const notice = Math.max(NOTICE_HOURS, s.noticeHours) * HOUR;
  const out: Date[] = [];
  const todayLagos = new Date(now.getTime() + LAGOS_OFFSET_MS);
  todayLagos.setUTCHours(0, 0, 0, 0);
  for (let i = 0; i <= s.daysAhead; i++) {
    const dayStartLagos = new Date(todayLagos.getTime() + i * DAY);
    const iso = dayStartLagos.toISOString().slice(0, 10);
    if (s.blockedDates.includes(iso)) continue;
    const weekday = dayStartLagos.getUTCDay();
    for (const h of s.weeklyHours.filter((w) => w.day === weekday)) {
      for (let m = toMin(h.from); m + s.everyMinutes <= toMin(h.to); m += s.everyMinutes) {
        const start = new Date(dayStartLagos.getTime() + m * 60_000 - LAGOS_OFFSET_MS);
        if (start.getTime() - now.getTime() < notice) continue;
        if (until && start > until) continue;
        if ((bookedCounts.get(start.getTime()) ?? 0) >= s.perSlot) continue;
        out.push(start);
      }
    }
  }
  return out;
}
