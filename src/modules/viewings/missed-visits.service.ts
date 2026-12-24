// modules/viewings/missed-visits.service.ts
import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, In, IsNull, LessThan, MoreThan, MoreThanOrEqual, Not, Repository } from 'typeorm';
import { Users } from '@database/entities';
import { MissDecision, MissedVisit, VisitPause } from '@entities/viewing/missed-visit.entity';
import { Viewing } from '@entities/viewing/viewing.entity';
import { HostAnswerDto } from '@/common/dto/viewing.dto';
import { nairaFromKobo, personName } from '@/common/utils/format';
import { MailService } from '@/modules/mail/mail.service';
import { theHome, whenInLagos } from '@/modules/notifications/notification-words';
import { HOST_ANSWER_HOURS, MISSES_TO_PAUSE, MISS_DAYS } from './viewing-rules';
import { contact, homeLabel, hostContact } from './viewing-words';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const WITH_VISIT = ['viewing', 'viewing.property', 'viewing.tenant'];
const FOR_STAFF = [...WITH_VISIT, 'viewing.property.landlord', 'host'];

const RULE = `After ${MISSES_TO_PAUSE} missed visits in ${MISS_DAYS} days, tenants can't book visits with you until TuCasa lifts it.`;

/**
 * Visits the landlord or agent didn't come to. The tenant already has their
 * money back; this decides whether it counts, and pauses bookings after three.
 */
@Injectable()
export class MissedVisitsService {
  private readonly logger = new Logger(MissedVisitsService.name);

  constructor(
    @InjectRepository(MissedVisit) private readonly misses: Repository<MissedVisit>,
    @InjectRepository(VisitPause) private readonly pauses: Repository<VisitPause>,
    private readonly ds: DataSource,
    private readonly mail: MailService,
  ) {}

  /** The tenant says nobody came. The host has a day to answer before it counts. */
  async record(v: Viewing, tenantNote?: string) {
    const answerBy = new Date(Date.now() + HOST_ANSWER_HOURS * HOUR);
    await this.misses.insert({ viewingId: v.id, hostUserId: v.hostUserId, tenantNote: tenantNote?.trim() || null, answerBy });
    void this.tell(v.hostUserId, "A tenant says you didn't come to a visit", [
      `The visit to ${theHome(v.property)} was on ${whenInLagos(v.startsAt)}. No check-in code was entered${v.feeKobo ? `, so the tenant gets their ${nairaFromKobo(v.feeKobo)} back` : ''}.`,
      `If you were there, open your inspections and tell us by ${whenInLagos(answerBy)}. If we don't hear from you, it counts as a missed visit.`,
      RULE,
    ]);
  }

  /** Staff already heard both sides, so it counts at once. */
  async recordDecided(v: Viewing, staffId: string) {
    const now = new Date();
    await this.misses.insert({
      viewingId: v.id,
      hostUserId: v.hostUserId,
      answerBy: now,
      answer: 'tenant_missing',
      answeredAt: now,
      decision: MissDecision.KEPT,
      decidedAt: now,
      decidedBy: staffId,
      countedAt: now,
    });
    await this.tellKept(v);
    await this.pauseIfDue(v.hostUserId);
  }

  isPaused(hostUserId: string) {
    return this.pauses.existsBy({ hostUserId, liftedAt: IsNull() });
  }

  // ─── The host ────────────────────────────────────────────

  /** Their missed visits in the last 90 days, and whether tenants can book them. */
  async standing(hostUserId: string) {
    const [pause, counted, recent] = await Promise.all([
      this.pauses.findOneBy({ hostUserId, liftedAt: IsNull() }),
      this.counted(hostUserId),
      this.misses.find({ where: { hostUserId, viewing: { startsAt: this.since() } }, relations: WITH_VISIT, order: { answerBy: 'ASC' } }),
    ]);
    return {
      pausedSince: pause?.createdAt ?? null,
      firstMissedAt: counted[0]?.viewing.startsAt ?? null,
      count: counted.length,
      visits: recent.map((m) => ({
        viewingId: m.viewingId,
        ...this.visit(m),
        tenantName: personName(m.viewing.tenant),
        answerBy: m.answerBy,
        answer: m.answer,
        decision: m.decision,
        decidedAt: m.decidedAt,
      })),
    };
  }

  async answer(user: Users, viewingId: string, dto: HostAnswerDto) {
    const m = await this.misses.findOneBy({ viewingId, hostUserId: user.id });
    if (!m) throw new NotFoundException('Missed visit not found');
    if (m.answer) throw new BadRequestException("You've already answered this one");
    const now = new Date();
    if (m.countedAt || m.answerBy < now) throw new BadRequestException('The time to answer has passed, so it counts as a missed visit');
    const missed = dto.answer === 'couldnt_come';
    const { affected } = await this.misses.update(
      { id: m.id, answer: IsNull(), countedAt: IsNull() },
      { answer: dto.answer, answerNote: dto.note?.trim() || null, answeredAt: now, countedAt: missed ? now : null },
    );
    if (!affected) throw new ConflictException('This has just changed. Refresh the page and try again.');
    if (missed) await this.pauseIfDue(user.id);
    return this.standing(user.id);
  }

  // ─── Staff ───────────────────────────────────────────────

  /** Visits where the host says they were there, oldest answer first. */
  async disputes(zones: string[] | null = null) {
    const rows = await this.misses.find({
      // Visits the host marked as missed by the tenant have their own list.
      where: { answer: In(['forgot_code', 'tenant_missing']), viewing: { disputedAt: IsNull(), ...(zones && { property: { zoneId: In(zones) } }) } },
      relations: FOR_STAFF,
      order: { answeredAt: 'ASC' },
    });
    return rows.map((m) => this.forStaff(m));
  }

  async dispute(id: string) {
    const m = await this.misses.findOne({ where: { id }, relations: FOR_STAFF });
    if (!m) throw new NotFoundException('Missed visit not found');
    const [counted, paused, visits] = await Promise.all([
      this.counted(m.hostUserId),
      this.isPaused(m.hostUserId),
      this.ds.getRepository(Viewing).countBy({ hostUserId: m.hostUserId, confirmedAt: Not(IsNull()), startsAt: this.since() }),
    ]);
    return { ...this.forStaff(m), record: { missed: counted.length, visits, paused } };
  }

  /** Keep it as missed, or take it off the host's record. The tenant's refund stands either way. */
  async decide(admin: Users, id: string, keep: boolean) {
    const m = await this.misses.findOne({ where: { id }, relations: WITH_VISIT });
    if (!m) throw new NotFoundException('Missed visit not found');
    if (!m.answer || m.answer === 'couldnt_come') throw new BadRequestException("The host hasn't said they were there");
    const now = new Date();
    const { affected } = await this.misses.update(
      { id, decision: IsNull() },
      { decision: keep ? MissDecision.KEPT : MissDecision.REMOVED, decidedAt: now, decidedBy: admin.id, countedAt: keep ? now : null },
    );
    if (!affected) throw new BadRequestException('This one is already decided');
    if (keep) {
      await this.tellKept(m.viewing);
      await this.pauseIfDue(m.hostUserId);
    } else {
      void this.tell(m.hostUserId, 'We removed a missed visit', [`We looked at both sides, and ${this.about(m.viewing)} doesn't count as missed.`]);
    }
    return { ok: true };
  }

  /** Everyone tenants can't book right now, and the visits that led to it. */
  async paused(hostUserId?: string, zones: string[] | null = null) {
    const rows = await this.pauses.find({ where: { liftedAt: IsNull(), ...(hostUserId && { hostUserId }) }, relations: ['host'], order: { createdAt: 'ASC' } });
    const all = await Promise.all(
      rows.map(async (p) => {
        const missed = await this.counted(p.hostUserId, ['viewing.property.landlord']);
        return {
          id: p.id,
          hostUserId: p.hostUserId,
          since: p.createdAt,
          host: hostContact(p.host, missed[0]?.viewing.property),
          zoneIds: [...new Set(missed.map((m) => m.viewing.property?.zoneId).filter((z): z is string => !!z))],
          visits: missed.map((m) => ({ viewingId: m.viewingId, ...this.visit(m), answer: m.answer, decision: m.decision })),
        };
      }),
    );
    return zones ? all.filter((p) => !p.zoneIds.length || p.zoneIds.some((z) => zones.includes(z))) : all;
  }

  /** Tenants can book again. Only visits missed from now on count towards another pause. */
  async lift(admin: Users, id: string) {
    const p = await this.pauses.findOneBy({ id });
    if (!p) throw new NotFoundException('Pause not found');
    const { affected } = await this.pauses.update({ id, liftedAt: IsNull() }, { liftedAt: new Date(), liftedBy: admin.id });
    if (!affected) throw new BadRequestException('Tenants can already book them again');
    void this.tell(p.hostUserId, 'Tenants can book visits with you again', ['We lifted the pause on your visits. Please keep to the times you confirm, or cancel early so the tenant knows.']);
    return { ok: true };
  }

  // ─── Counting ────────────────────────────────────────────

  /** Hosts who never answered in their 24 hours: it counts. */
  async settleUnanswered(now = new Date()) {
    const late = await this.misses.findBy({ answer: IsNull(), countedAt: IsNull(), answerBy: LessThan(now) });
    let settled = 0;
    for (const m of late) {
      const { affected } = await this.misses.update({ id: m.id, answer: IsNull(), countedAt: IsNull() }, { countedAt: now });
      if (!affected) continue;
      settled++;
      await this.pauseIfDue(m.hostUserId);
    }
    return settled;
  }

  private since() {
    return MoreThanOrEqual(new Date(Date.now() - MISS_DAYS * DAY));
  }

  /** Certain misses in the last 90 days, leaving out any from before a lifted pause. */
  private async counted(hostUserId: string, more: string[] = []) {
    const lifted = await this.pauses.findOne({ where: { hostUserId, liftedAt: Not(IsNull()) }, order: { liftedAt: 'DESC' } });
    return this.misses.find({
      where: { hostUserId, countedAt: MoreThan(lifted?.liftedAt ?? new Date(0)), viewing: { startsAt: this.since() } },
      relations: [...WITH_VISIT, ...more],
      order: { viewing: { startsAt: 'ASC' } },
    });
  }

  private async pauseIfDue(hostUserId: string) {
    const missed = await this.counted(hostUserId);
    if (missed.length < MISSES_TO_PAUSE || (await this.isPaused(hostUserId))) return;
    // Two misses can be settled at the same moment; only one pause is saved.
    const { raw } = await this.pauses.createQueryBuilder().insert().values({ hostUserId }).orIgnore().execute();
    if (!raw?.length) return;
    this.logger.log(`Paused visits with ${hostUserId}`);
    void this.tell(hostUserId, "Tenants can't book visits with you right now", [
      `You missed ${missed.length} visits since ${whenInLagos(missed[0].viewing.startsAt).split(',')[0]}. Visits already booked still go ahead, you can still say yes to requests, and tenants can still pay.`,
      'TuCasa will look at it within 2 days.',
    ]);
  }

  // ─── How they read ───────────────────────────────────────

  private about(v: Viewing) {
    return `the visit to ${theHome(v.property)} on ${whenInLagos(v.startsAt)}`;
  }

  private async tellKept(v: Viewing) {
    const { length } = await this.counted(v.hostUserId);
    void this.tell(v.hostUserId, 'We kept a visit as missed', [
      `We looked at both sides, and ${this.about(v)} counts as missed. You have ${length} missed ${length === 1 ? 'visit' : 'visits'} in ${MISS_DAYS} days.`,
      RULE,
    ]);
  }

  private visit({ viewing: v }: MissedVisit) {
    return { startsAt: v.startsAt, home: homeLabel(v.property), feeKobo: v.feeKobo, refundedAt: v.refundedAt };
  }

  private forStaff(m: MissedVisit) {
    return {
      id: m.id,
      ...this.visit(m),
      saidAt: m.createdAt,
      tenant: contact(m.viewing.tenant),
      tenantNote: m.tenantNote,
      host: hostContact(m.host, m.viewing.property),
      answer: m.answer,
      answerNote: m.answerNote,
      answeredAt: m.answeredAt,
      decision: m.decision,
      decidedAt: m.decidedAt,
    };
  }

  private async tell(userId: string, subject: string, lines: string[]) {
    try {
      const user = await this.ds.getRepository(Users).findOneBy({ id: userId });
      if (user?.email) await this.mail.sendAgentNotice(user.email, subject, lines);
    } catch (err) {
      this.logger.warn(`Email "${subject}" to ${userId} failed: ${(err as Error).message}`);
    }
  }
}
