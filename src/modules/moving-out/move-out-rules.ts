// modules/moving-out/move-out-rules.ts: the timing rules for moving out, with no database in them.
import type { MoveOut } from '@entities/moving-out/move-out.entity';
import { addWorkingDays } from '@/common/utils/working-days';
import { addDays, endOfDay, todayInLagos } from '@/modules/booking/tenancy';

/** The home has to be checked within this many days of the last day, or the whole caution fee goes back. */
export const CHECK_DAYS = 3;
/** The tenant can disagree for this long. */
const DISAGREE_MS = 72 * 3_600_000;
/** The landlord and the agent can add to a dispute for this long. */
const REPLY_DAYS = 3;
const DECIDE_WORKING_DAYS = 5;
const REFUND_WORKING_DAYS = 5;

export const checkBy = (lastDay: string): Date => endOfDay(addDays(lastDay, CHECK_DAYS));
/** A day earlier, so the landlord still has time to decide about any damage. */
export const agentCheckBy = (lastDay: string): Date => endOfDay(addDays(lastDay, CHECK_DAYS - 1));
export const disagreeBy = (sentAt: Date): Date => new Date(sentAt.getTime() + DISAGREE_MS);
export const replyBy = (disputedAt: Date): Date => endOfDay(addDays(todayInLagos(disputedAt), REPLY_DAYS));
export const decideBy = (disputedAt: Date): Date => endOfDay(todayInLagos(addWorkingDays(disputedAt, DECIDE_WORKING_DAYS)));
export const refundArrivesBy = (sentAt: Date): Date => addWorkingDays(sentAt, REFUND_WORKING_DAYS);

/**
 * staying: nobody is moving out.
 * notice: they are, and the last day is still to come.
 * check_due: the landlord has to check the home. with_agent: the agent does.
 * agent_found: the agent found damage and the landlord decides what to keep.
 */
export type MoveOutStage = 'staying' | 'notice' | 'check_due' | 'with_agent' | 'agent_found' | 'sent' | 'disputed' | 'closed';

type Where = Pick<MoveOut, 'status' | 'lastDay' | 'agentUserId' | 'agentReportedAt'>;

export function moveOutStage(m: Where | null, now: Date): MoveOutStage {
  if (!m) return 'staying';
  if (m.status !== 'open') return m.status;
  if (m.agentReportedAt) return 'agent_found';
  if (m.agentUserId) return 'with_agent';
  return todayInLagos(now) >= m.lastDay ? 'check_due' : 'notice';
}

/** The home can be checked from their last day on. */
export const canCheck = (m: Pick<MoveOut, 'lastDay'>, now: Date): boolean => todayInLagos(now) >= m.lastDay;

export type MoveOutDue = 'remind' | 'no_check' | 'no_answer' | null;

/** What the timer has to do about one move, if anything. */
export function whatIsDue(m: Pick<MoveOut, 'status' | 'lastDay' | 'reminded' | 'disagreeBy'>, now: Date): MoveOutDue {
  if (m.status === 'sent') return m.disagreeBy && now > m.disagreeBy ? 'no_answer' : null;
  if (m.status !== 'open') return null;
  if (now > checkBy(m.lastDay)) return 'no_check';
  return reminderDue(m.lastDay, now) > m.reminded ? 'remind' : null;
}

/** 1 on their last day, 2 the day before time runs out. */
export function reminderDue(lastDay: string, now: Date): number {
  const today = todayInLagos(now);
  if (today >= addDays(lastDay, CHECK_DAYS - 1)) return 2;
  return today >= lastDay ? 1 : 0;
}
