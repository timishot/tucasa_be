// modules/site-visits/visit-rules.ts: when TuCasa can visit a home and who goes, as plain functions.
// Days are "2026-12-19" and times "10:00", both in Nigeria, one hour ahead of UTC all year.
import type { WeeklyTimes } from '@entities/staff/staff-member.entity';
import type { DayPart, SiteVisit } from '@entities/site-visit/site-visit.entity';
import { addDays, dayOf } from '@/modules/booking/tenancy';
import { LIVING_CHECKS } from '@/modules/living/living-rules';

export const CHECK_MINUTES = 30;
/** Filling in the listing with the landlord takes longer. */
export const LISTING_MINUTES = 60;
/** Nobody can pick a time sooner than this. */
export const NOTICE_MS = 12 * 3_600_000;
/** How far ahead people can pick. */
export const DAYS_AHEAD = 28;
/** After this long without "Got it", their lead is told. */
export const GOT_IT_MS = 12 * 3_600_000;
/** And always this long before the visit. */
export const GOT_IT_BEFORE_MS = 2 * 3_600_000;
/** We remind people to pick a visit time this many days after they send a home. */
export const NUDGE_DAYS = [2, 5];
/** A visit nobody could take is cancelled this long before, so the landlord isn't left waiting. */
export const GIVE_UP_MS = 18 * 3_600_000;

export const PARTS: Record<DayPart, { from: string; to: string; label: string }> = {
  morning: { from: '09:00', to: '12:00', label: 'morning (9:00 to 12:00)' },
  afternoon: { from: '12:00', to: '15:00', label: 'afternoon (12:00 to 3:00)' },
  late: { from: '15:00', to: '18:00', label: 'late afternoon (3:00 to 6:00)' },
};

const LAGOS_MS = 3_600_000;
export const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
export const at = (day: string, time: string): Date => new Date(`${day}T${time}:00+01:00`);
export const dayIn = (d: Date): string => new Date(d.getTime() + LAGOS_MS).toISOString().slice(0, 10);
export const timeIn = (d: Date): string => new Date(d.getTime() + LAGOS_MS).toISOString().slice(11, 16);
/** 1 is Monday, 7 is Sunday. */
export const weekday = (day: string): number => ((new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7) + 1;
export const mondayOf = (day: string): string => addDays(day, 1 - weekday(day));

export interface Visitor {
  userId: string;
  weeklyTimes: WeeklyTimes;
}
export interface Busy {
  staffId: string | null;
  startsAt: Date;
  minutes: number;
}
export interface OffDay {
  day: string | Date;
  userId: string | null;
  zoneId: string | null;
}

export const isOff = (day: string, userId: string, zoneId: string, off: OffDay[]): boolean =>
  off.some((o) => dayOf(o.day) === day && (!o.userId || o.userId === userId) && (!o.zoneId || o.zoneId === zoneId));

export const clashes = (start: Date, minutes: number, b: Busy): boolean =>
  start.getTime() < b.startsAt.getTime() + b.minutes * 60_000 && b.startsAt.getTime() < start.getTime() + minutes * 60_000;

const onRota = (v: Visitor, day: string, time: string) => !!v.weeklyTimes?.[weekday(day)]?.includes(time);

/** Who could go then: it's one of their times, they aren't off and have no other visit. */
export function freeThen<V extends Visitor>(people: V[], start: Date, minutes: number, zoneId: string, busy: Busy[], off: OffDay[]): V[] {
  const [day, time] = [dayIn(start), timeIn(start)];
  return people.filter(
    (p) => onRota(p, day, time) && !isOff(day, p.userId, zoneId, off) && !busy.some((b) => b.staffId === p.userId && clashes(start, minutes, b)),
  );
}

export interface OpenDay {
  day: string;
  times: string[];
}

/** Every time someone is free, by day. */
export function openTimes(people: Visitor[], zoneId: string, minutes: number, busy: Busy[], off: OffDay[], now: Date): OpenDay[] {
  const out: OpenDay[] = [];
  const first = dayIn(now);
  for (let i = 0; i <= DAYS_AHEAD; i++) {
    const day = addDays(first, i);
    const all = [...new Set(people.flatMap((p) => p.weeklyTimes?.[weekday(day)] ?? []))].sort();
    const times = all.filter((t) => {
      const start = at(day, t);
      return start.getTime() >= now.getTime() + NOTICE_MS && freeThen(people, start, minutes, zoneId, busy, off).length > 0;
    });
    if (times.length) out.push({ day, times });
  }
  return out;
}

/** Whoever has the fewest visits that week; the longest-serving when it's a tie. */
export function lightest<V extends Visitor>(free: V[], start: Date, busy: Busy[]): V | null {
  const week = mondayOf(dayIn(start));
  const count = (v: V) => busy.filter((b) => b.staffId === v.userId && mondayOf(dayIn(b.startsAt)) === week).length;
  return free.reduce<V | null>((best, v) => (!best || count(v) < count(best) ? v : best), null);
}

export interface Asked {
  startsAt: Date | null;
  staffSince: Date | null;
  gotItAt: Date | null;
}

/** They still haven't said they've seen it, and it's time their lead knew. */
export function notConfirmed(v: Asked, now: Date): boolean {
  if (v.gotItAt || !v.staffSince || !v.startsAt) return false;
  return now.getTime() - v.staffSince.getTime() >= GOT_IT_MS || v.startsAt.getTime() - now.getTime() <= GOT_IT_BEFORE_MS;
}

interface Listed {
  spaceOverview?: { numberOfBedrooms?: string | number | null } | null;
  area?: { bathroomNumber?: number | null } | null;
  amenities?: { hasWifi?: boolean; hasElectricity?: boolean; hasWater?: boolean; hasAirConditioning?: boolean } | null;
}

/** What to look at in this home: always the basics, then what the listing promises. A live home is only looked at for what it's like there. */
export function checksFor(p: Listed, kind: SiteVisit['kind'] = 'check'): { key: string; label: string }[] {
  if (kind === 'again') return [{ key: 'address', label: 'Address matches the pin' }, ...(p.amenities?.hasWater ? [{ key: 'water', label: 'Running water, as listed' }] : []), ...LIVING_CHECKS];
  const n = (x: number | null | undefined, one: string) => (x ? `${x} ${one}${x === 1 ? '' : 's'}` : '');
  const rooms = [n(Number(p.spaceOverview?.numberOfBedrooms) || 0, 'bedroom'), n(p.area?.bathroomNumber, 'bathroom')].filter(Boolean).join(', ');
  const a = p.amenities;
  return [
    { key: 'address', label: 'Address matches the pin' },
    { key: 'rooms', label: rooms ? `Rooms as listed: ${rooms}` : 'Rooms as listed' },
    { key: 'photos', label: 'Photos are of this home' },
    ...(a?.hasWater ? [{ key: 'water', label: 'Running water, as listed' }] : []),
    ...(a?.hasElectricity ? [{ key: 'power', label: 'Power, as listed' }] : []),
    ...(a?.hasWifi ? [{ key: 'internet', label: 'Internet works, as listed' }] : []),
    ...(a?.hasAirConditioning ? [{ key: 'ac', label: 'Air conditioning works, as listed' }] : []),
    { key: 'safe', label: 'Doors, locks and wiring are safe' },
    { key: 'empty', label: 'Empty, no one living there' },
    ...LIVING_CHECKS,
  ];
}

/** What the landlord should have ready. */
export function haveReady(p: Listed, minutes: number): string[] {
  const on = [p.amenities?.hasElectricity !== false && 'power', p.amenities?.hasWater !== false && 'water'].filter(Boolean).join(' and ');
  return [
    'Keys to every room in the listing',
    ...(on ? [`${on[0].toUpperCase()}${on.slice(1)} on, so we can check ${on === 'power' ? 'the meter' : on === 'water' ? 'the taps' : 'the meter and the taps'}`] : []),
    minutes > CHECK_MINUTES ? 'About an hour to walk round and fill in the listing' : `About ${minutes} minutes to walk round`,
  ];
}
