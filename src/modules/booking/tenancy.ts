// modules/booking/tenancy.ts: the dates of a paid stay, as plain functions so they can be tested without a database.
// Days are "2027-12-31" text, so they never move with the server's time zone.
import type { Booking } from '@entities/booking/booking.entity';

const DAY_MS = 86_400_000;
/** Lagos is one hour ahead of UTC all year. */
const LAGOS_MS = 3_600_000;

/** A `date` column comes back as text, but new rows may still hold a Date. */
export const dayOf = (d: Date | string): string => (typeof d === 'string' ? d.slice(0, 10) : d.toISOString().slice(0, 10));

export const todayInLagos = (now = new Date()): string => new Date(now.getTime() + LAGOS_MS).toISOString().slice(0, 10);

export const addDays = (day: string, n: number): string => dayOf(new Date(Date.parse(day) + n * DAY_MS));

export const daysBetween = (from: string, to: string): number => Math.round((Date.parse(to) - Date.parse(from)) / DAY_MS);

/** The first and last moment of a day in Nigeria. */
export const startOfDay = (day: string): Date => new Date(Date.parse(day) - LAGOS_MS);
export const endOfDay = (day: string): Date => new Date(Date.parse(day) + DAY_MS - 1 - LAGOS_MS);

export function addMonths(day: string, n: number): string {
  const [y, m, d] = day.split('-').map(Number);
  const lastOfMonth = new Date(Date.UTC(y, m - 1 + n + 1, 0)).getUTCDate();
  return dayOf(new Date(Date.UTC(y, m - 1 + n, Math.min(d, lastOfMonth))));
}

export const stayMonths = (property?: { period?: number | string | null } | null): number => Number(property?.period) || 12;

export interface Stay {
  /** The first day of this paid year. */
  from: string;
  /** The last day they rent the home. */
  to: string;
}

export function stayFrom(from: Date | string, months: number): Stay {
  const start = dayOf(from);
  return { from: start, to: addDays(addMonths(start, months), -1) };
}

/** A paid stay keeps its own length; before that it's whatever the home is let for. */
export const monthsOf = (b: { stayMonths?: number | null; property?: { period?: number | string | null } | null }): number => b.stayMonths || stayMonths(b.property);

type Dated = Pick<Booking, 'moveInDate'> & { stayMonths?: number | null; property?: { period?: number | string | null } | null };

export const stayOf = (b: Dated): Stay => stayFrom(b.moveInDate, monthsOf(b));

/** The year after this one. */
export const nextStay = (b: Dated): Stay => stayFrom(addDays(stayOf(b).to, 1), monthsOf(b));
