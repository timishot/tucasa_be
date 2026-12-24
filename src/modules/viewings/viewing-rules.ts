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
/** If the host isn't there this long after the visit was due, the tenant can say so and is refunded. */
export const HOST_LATE_MIN = 30;
/** The host has this long to say they were there. */
export const HOST_ANSWER_HOURS = 24;
/** This many missed visits in 90 days pauses bookings with that landlord or agent. */
export const MISSES_TO_PAUSE = 3;
export const MISS_DAYS = 90;

/** An unpaid time is held this long, then goes back to everyone else. */
export const HOLD_MINUTES = 30;
/** A home with this many paid viewings in 30 days and no rental is flagged. */
export const FLAG_VIEWINGS = 8;
export const FLAG_DAYS = 30;
/** How long a landlord or agent has to ask us to look again at a home we kept down. */
export const LOOK_AGAIN_DAYS = 14;

/** We decide on an extra-charge report within this many working days. */
export const REPORT_WORKING_DAYS = 3;

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
export const LAGOS_OFFSET_MS = HOUR;

/** Naira. Free, ₦2,000, ₦3,000, ₦5,000, or steps of ₦2,500 where Settings allows a higher fee. */
export const feeChoices = (highest: number): number[] =>
  highest <= 5000 ? FEE_CHOICES_KOBO.map((k) => k / 100) : Array.from({ length: Math.floor(highest / 2500) + 1 }, (_, i) => i * 2500);

/** Every fee that can be picked somewhere. */
export const ANY_FEE_KOBO = [...new Set([5000, 7500, 10_000].flatMap(feeChoices))].map((n) => n * 100);

export function isFeeChoice(kobo: number, highest = 5000): boolean {
  return feeChoices(highest).includes(kobo / 100);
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

/** From 30 minutes after the visit was due. */
export function canSayHostMissed(startsAt: Date, now: Date): boolean {
  return now.getTime() >= startsAt.getTime() + HOST_LATE_MIN * 60_000;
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
 * they paid for viewings in the 30 days before, the highest inspection fee
 * where the home is (₦5,000 unless Settings says more), and half the fee.
 */
export function viewingCredit(paidFeesKobo: number[], serviceFeeKobo: number, mostKobo: number = MAX_FEE_KOBO): number {
  const paid = paidFeesKobo.reduce((a, b) => a + b, 0);
  return Math.max(0, Math.min(paid, mostKobo, Math.floor(serviceFeeKobo / 2)));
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
/** Days the host usually shows homes but has marked as away, up to the end of the approval. */
export function awayDays(s: ViewingScheduleShape, now: Date, until: Date | null): string[] {
  const day = (d: Date) => new Date(d.getTime() + LAGOS_OFFSET_MS).toISOString().slice(0, 10);
  const last = new Date(Math.min(now.getTime() + s.daysAhead * DAY, until?.getTime() ?? Infinity));
  return s.blockedDates
    .filter((d) => d >= day(now) && d <= day(last) && s.weeklyHours.some((w) => w.day === new Date(d).getUTCDay()))
    .sort();
}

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

/** Every day from one to the other, both included, up to `most`. Empty when they're the wrong way round. */
export function daysFrom(from: string, to: string, most = 92): string[] {
  const out: string[] = [];
  for (let t = Date.parse(from); t <= Date.parse(to) && out.length < most; t += DAY) out.push(new Date(t).toISOString().slice(0, 10));
  return out;
}

/** The time closest to one that can't happen any more. */
export const closestTo = (when: Date, slots: Date[]): Date | null =>
  slots.reduce<Date | null>((best, t) => (!best || Math.abs(t.getTime() - when.getTime()) < Math.abs(best.getTime() - when.getTime()) ? t : best), null);
