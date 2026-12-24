import { ConflictException, Injectable } from '@nestjs/common';
import { DataSource, EntityManager, In, MoreThanOrEqual, Not } from 'typeorm';
import { SiteVisit, TAKES_TIME } from '@entities/site-visit/site-visit.entity';
import type { StaffMember } from '@entities/staff/staff-member.entity';
import { addDays, todayInLagos } from '@/modules/booking/tenancy';
import { StaffService } from '@/modules/staff/staff.service';
import { covers, roleName } from '@/modules/staff/staff-powers';
import { personName } from '@/common/utils/format';
import { at, clashes, dayIn, freeThen, isOff, lightest, NOTICE_MS, openTimes, timeIn, weekday, type Busy, type OpenDay } from './visit-rules';

export interface PersonThen {
  userId: string;
  name: string | null;
  role: string;
  zoneNames: string;
  /** By day: whether they're off, how many visits they have, and which of their own times are still free. */
  days: Record<string, { off: boolean; visits: number; free: string[]; taken: string[] }>;
}

/** Who is free to visit homes, and when. */
@Injectable()
export class VisitRotaService {
  constructor(
    private readonly ds: DataSource,
    private readonly staff: StaffService,
  ) {}

  /** One booking at a time, so two people never get the same slot. */
  async one<T>(work: (m: EntityManager) => Promise<T>): Promise<T> {
    return this.ds.transaction(async (m) => {
      await m.query(`SELECT pg_advisory_xact_lock(hashtext('site-visits'))`);
      return work(m);
    });
  }

  async busy(m: EntityManager = this.ds.manager, leaveOut?: string): Promise<(Busy & { id: string })[]> {
    const from = new Date(Date.now() - 8 * 86_400_000);
    return (await m.find(SiteVisit, {
      where: { status: In(TAKES_TIME), startsAt: MoreThanOrEqual(from), ...(leaveOut && { id: Not(leaveOut) }) },
      select: { id: true, staffId: true, startsAt: true, minutes: true },
    })) as (Busy & { id: string })[];
  }

  /** The times someone in the zone is free. */
  async openDays(zoneId: string, minutes: number, forVisit?: string): Promise<OpenDay[]> {
    const [people, busy, off] = await Promise.all([this.staff.visitorsIn(zoneId), this.busy(undefined, forVisit), this.staff.comingDaysOff()]);
    return openTimes(people, zoneId, minutes, busy, off, new Date());
  }

  /** Who goes then: the person who already has it if they can, or else whoever has the fewest visits that week. */
  async pick(m: EntityManager, zoneId: string, start: Date, minutes: number, o: { visitId?: string; keep?: string | null; not?: string | null } = {}): Promise<StaffMember | null> {
    const [people, busy, off] = await Promise.all([this.staff.visitorsIn(zoneId), this.busy(m, o.visitId), this.staff.comingDaysOff()]);
    const free = freeThen(people, start, minutes, zoneId, busy, off).filter((p) => p.userId !== o.not);
    return free.find((p) => p.userId === o.keep) ?? lightest(free, start, busy);
  }

  /** A lead can send someone at a time that isn't one of theirs, but not when they're off or somewhere else. */
  async mustBeFree(m: EntityManager, staffId: string, zoneId: string, start: Date, minutes: number, visitId?: string): Promise<StaffMember> {
    const person = await this.staff.person(staffId);
    if (!person?.active || !['ops', 'super_admin'].includes(person.role) || !covers(person, zoneId)) throw new ConflictException('That person does not cover this zone');
    if (start.getTime() < Date.now()) throw new ConflictException('That time has passed. Pick another one.');
    const [busy, off] = await Promise.all([this.busy(m, visitId), this.staff.comingDaysOff()]);
    const name = personName(person.user);
    if (isOff(dayIn(start), staffId, zoneId, off)) throw new ConflictException(`${name} is off that day`);
    if (busy.some((b) => b.staffId === staffId && clashes(start, minutes, b))) throw new ConflictException(`${name} has another visit then`);
    return person;
  }

  tooSoon(start: Date): boolean {
    return start.getTime() < Date.now() + NOTICE_MS;
  }

  /** Everyone who could go, day by day, for a lead choosing who does. */
  async people(zoneId: string, minutes: number, o: { visitId?: string; also?: string[]; days?: number } = {}): Promise<{ days: string[]; people: PersonThen[] }> {
    const [people, busy, off] = await Promise.all([this.staff.visitorsIn(zoneId), this.busy(undefined, o.visitId), this.staff.comingDaysOff()]);
    const first = todayInLagos();
    const next = Array.from({ length: o.days ?? 14 }, (_, i) => addDays(first, i));
    const days = [...new Set([...next.filter((d) => people.some((p) => p.weeklyTimes?.[weekday(d)]?.length)), ...(o.also ?? []).filter((d) => d >= first)])].sort();
    return {
      days,
      people: await Promise.all(
        people.map(async (p) => ({
          userId: p.userId,
          name: personName(p.user),
          role: roleName(p),
          zoneNames: await this.staff.zoneNames(p),
          days: Object.fromEntries(
            days.map((day) => {
              const theirs = busy.filter((b) => b.staffId === p.userId && dayIn(b.startsAt) === day);
              const times = p.weeklyTimes?.[weekday(day)] ?? [];
              const away = isOff(day, p.userId, zoneId, off);
              const free = away ? [] : times.filter((t) => at(day, t).getTime() > Date.now() && !theirs.some((b) => clashes(at(day, t), minutes, b)));
              return [day, { off: away, visits: theirs.length, free, taken: theirs.map((b) => timeIn(b.startsAt)) }];
            }),
          ),
        })),
      ),
    };
  }
}
