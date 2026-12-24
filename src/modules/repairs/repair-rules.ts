// modules/repairs/repair-rules.ts: the timing and wording rules for repairs, with no database in them.
import { Repair, RepairStatus } from '@entities/repair/repair.entity';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

/** An urgent repair with no reply for this long goes to Ops. */
export const URGENT_REPLY_MS = 24 * HOUR;
const REMIND_URGENT_MS = [12 * HOUR];
const REMIND_MS = [3 * DAY, 7 * DAY];
/** How long a tenant has to say whether it's fixed before it closes. */
export const CONFIRM_MS = 7 * DAY;
/** How long a fixed repair can be reopened after it closes. */
export const REOPEN_MS = 30 * DAY;

type Timing = Pick<Repair, 'urgent' | 'status' | 'waitingSince' | 'reminders' | 'replyDate' | 'opsSince' | 'fixedAt'>;

/** Lagos is one hour ahead of UTC all year. */
const LAGOS_MS = HOUR;

/** The last moment of a day in Nigeria: "2027-03-11", or the day `at` falls on there. */
export function endOfLagosDay(at: string | Date): Date {
  const day = typeof at === 'string' ? at : new Date(at.getTime() + LAGOS_MS).toISOString().slice(0, 10);
  return new Date(Date.parse(`${day}T23:59:59.999Z`) - LAGOS_MS);
}

export const replyBy = (r: Timing): Date | null =>
  r.urgent && r.waitingSince ? new Date(r.waitingSince.getTime() + URGENT_REPLY_MS) : null;

/** When the person who answers is next reminded, if they are. */
export function nextReminder(r: Timing): Date | null {
  if (r.status !== RepairStatus.OPEN || !r.waitingSince || r.opsSince) return null;
  const wait = (r.urgent ? REMIND_URGENT_MS : REMIND_MS)[r.reminders];
  return wait ? new Date(r.waitingSince.getTime() + wait) : null;
}

export type Due = 'close' | 'no_reply' | 'date_passed' | 'remind';

/** What the timer has to do on a repair now, if anything. */
export function whatIsDue(r: Timing, now: Date): Due | null {
  if (r.status === RepairStatus.FIXED) return r.fixedAt && now.getTime() >= r.fixedAt.getTime() + CONFIRM_MS ? 'close' : null;
  if (r.status !== RepairStatus.OPEN || r.opsSince) return null;
  const by = replyBy(r);
  if (by && now >= by) return 'no_reply';
  // A visit counts as kept until the end of its day, like a fix.
  if (r.urgent && r.replyDate && now > endOfLagosDay(r.replyDate)) return 'date_passed';
  const next = nextReminder(r);
  return next && now >= next ? 'remind' : null;
}

/** "No water in the kitchen": the start of what they wrote, short enough for a list. */
export function repairTitle(details: string): string {
  const first = details.trim().split(/(?<=[.!?])\s|\n/)[0].replace(/[.!?\s]+$/, '') || details.trim();
  const short = first.length <= 60 ? first : `${first.slice(0, 60).replace(/\s+\S*$/, '')}…`;
  return short.charAt(0).toUpperCase() + short.slice(1);
}

export type RepairStage = 'waiting' | 'calling' | 'fixing' | 'visiting' | 'refused' | 'confirm' | 'closed';

/** Where it stands, from whoever's side. "calling": TuCasa is calling the person who answers. */
export function repairStage(r: Pick<Repair, 'status' | 'replyKind' | 'opsReason'>): RepairStage {
  if (r.status === RepairStatus.CLOSED) return 'closed';
  if (r.status === RepairStatus.FIXED) return 'confirm';
  if (r.opsReason === 'refused') return 'refused';
  if (r.opsReason) return 'calling';
  if (r.replyKind === 'fix') return 'fixing';
  if (r.replyKind === 'visit') return 'visiting';
  return 'waiting';
}
