import { BadRequestException, ConflictException, ForbiddenException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, In, Repository } from 'typeorm';
import { Role, Users } from '@database/entities';
import { Booking, BookingStatus } from '@entities/booking/booking.entity';
import { AllocationType, Payment, PaymentAllocation, PaymentStatus } from '@entities/payments';
import { Property } from '@entities/property/property.entity';
import { Renewal } from '@entities/renewal/renewal.entity';
import type { AskPriceDto, NotRenewingDto, OfferYearDto } from '@/common/dto/renewal.dto';
import { AgentsService } from '@/modules/agents/agents.service';
import { HomePeopleService, homeView, roleAt, type HomePeople } from '@/modules/agents/home-people.service';
import { daysBetween, nextStay, stayOf, todayInLagos } from '@/modules/booking/tenancy';
import { cautionHeldKobo } from '@/modules/payments/caution-held';
import { PaymentsService } from '@/modules/payments/payments.service';
import { PricingService } from '@/modules/pricing/pricing.service';
import { RenewalNoticesService, type RenewalEvent } from './renewal-notices.service';
import { ANSWER_PRICE_MS, OPS_DAYS, canPay, opensOn, payBy, reminderDue, renewalStage, unsettled, type RenewalStage } from './renewal-rules';

const rentOf = (b: Booking) => b.agreedRent ?? Math.round(Number(b.property?.price) || 0);

/**
 * Another year in the same home. The landlord offers one or says no, the
 * tenant pays, asks once for a different price, or leaves. TuCasa reminds
 * both sides and steps in when nothing is settled a month before the end.
 */
@Injectable()
export class RenewalsService {
  private readonly logger = new Logger(RenewalsService.name);

  constructor(
    @InjectRepository(Renewal) private readonly renewals: Repository<Renewal>,
    @InjectRepository(Booking) private readonly bookings: Repository<Booking>,
    private readonly ds: DataSource,
    private readonly people: HomePeopleService,
    private readonly agents: AgentsService,
    private readonly payments: PaymentsService,
    private readonly pricing: PricingService,
    private readonly notices: RenewalNoticesService,
  ) {}

  // ─── Reading ─────────────────────────────────────────────

  /** Where every home the signed-in person lives in, owns or looks after stands. */
  async mine(user: Users) {
    const now = new Date();
    const rows = await this.homesOf(user);
    const byBooking = await this.renewalsOf(rows);
    return rows.map((b) => this.summary(b, byBooking.get(b.id) ?? null, now));
  }

  /** The year is nearly over and nothing is settled, so TuCasa has to call. */
  async forOps(zones: string[] | null = null, now = new Date()) {
    const rows = (await this.endingWithin(OPS_DAYS, now)).filter((b) => !zones || zones.includes(b.property.zoneId ?? ''));
    const byBooking = await this.renewalsOf(rows);
    const waiting = rows
      .map((b) => ({ b, view: this.summary(b, byBooking.get(b.id) ?? null, now) }))
      .filter(({ view }) => unsettled(view.stage))
      .sort((x, y) => x.view.yearEnds.localeCompare(y.view.yearEnds));
    return Promise.all(
      waiting.map(async ({ b, view }) => {
        const p = await this.people.at(b.propertyId, b.user);
        return { ...view, tenantName: p.tenant.name, landlordName: p.landlord.name };
      }),
    );
  }

  async open(user: Users, bookingId: string) {
    const { booking, people, viewer } = await this.load(user, bookingId);
    const r = await this.renewals.findOne({ where: { bookingId } });
    const now = new Date();
    const summary = this.summary(booking, r, now);
    const [cautionKobo, feeRate, paid] = await Promise.all([
      cautionHeldKobo(this.ds.manager, bookingId),
      this.pricing.serviceFeeRate(booking.propertyId),
      summary.stage === 'renewed' ? this.paidView(r!) : null,
    ]);
    const host = viewer !== 'tenant';
    const staff = viewer === 'staff';
    const person = (x: HomePeople['tenant']) => ({ id: x.id, name: x.name, firstName: x.firstName, phone: staff ? x.phone : null });
    return {
      ...summary,
      viewer,
      movedInOn: await this.movedInOn(booking),
      nextYear: nextStay(booking),
      opensOn: opensOn(summary.yearEnds),
      // When an offer sent today would have to be paid by.
      offerPayBy: payBy(summary.yearEnds, new Date()),
      rentNow: rentOf(booking),
      cautionKobo,
      tenant: person(people.tenant),
      landlord: person(people.landlord),
      // The tenant never sees what the agent takes.
      agent: people.agent && { ...person(people.agent), pct: host ? people.agent.pct : null },
      reason: r?.reason ?? null,
      offeredAt: r?.offeredAt ?? null,
      serviceFeePct: Math.round(feeRate * 10_000) / 100,
      serviceFee: r?.rent ? Math.round(r.rent * feeRate) : null,
      asked: r?.askedAt
        ? {
            rent: r.askedRent,
            against: r.askedAgainst,
            note: r.askedNote,
            at: r.askedAt,
            answerBy: new Date(r.askedAt.getTime() + ANSWER_PRICE_MS),
            answer: r.askedAnswer,
          }
        : null,
      notRenewing: r?.status === 'not_renewed' ? { why: r.notRenewingWhy, note: r.notRenewingNote, at: r.notRenewingAt } : null,
      paid: paid && { ...paid, agentShareKobo: host ? paid.agentShareKobo : null, landlordKobo: host ? paid.landlordKobo : null },
    };
  }

  // ─── The landlord ────────────────────────────────────────

  async offer(user: Users, bookingId: string, dto: OfferYearDto) {
    const { booking } = await this.asLandlord(user, bookingId);
    if (dto.rent !== rentOf(booking) && !dto.reason) throw new BadRequestException('Say why the rent is changing');
    await this.change(booking, 'offered', (r, stage, now, ends) => {
      if (stage === 'price_asked') throw new ConflictException('Answer the price they asked for first');
      if (!['waiting', 'offered', 'lapsed'].includes(stage)) throw new ConflictException(this.tooLate(stage, ends));
      Object.assign(r, { status: 'offered', rent: dto.rent, reason: dto.reason || null, offeredAt: now, payBy: payBy(ends, now), agreedAt: null });
    });
    return this.open(user, bookingId);
  }

  async dontRenew(user: Users, bookingId: string, dto: NotRenewingDto) {
    const { booking } = await this.asLandlord(user, bookingId);
    await this.change(booking, 'not_renewed', (r, stage, now, ends) => {
      if (!unsettled(stage)) throw new ConflictException(this.tooLate(stage, ends));
      Object.assign(r, { status: 'not_renewed', notRenewingWhy: dto.why, notRenewingNote: dto.note || null, notRenewingAt: now });
    });
    return this.open(user, bookingId);
  }

  async answerPrice(user: Users, bookingId: string, accept: boolean) {
    const { booking } = await this.asLandlord(user, bookingId);
    await this.change(booking, accept ? 'price_accepted' : 'price_kept', (r, stage, now, ends) => {
      if (stage !== 'price_asked') throw new ConflictException('There is no price to answer');
      if (accept) Object.assign(r, { rent: r.askedRent, agreedAt: null });
      // A slow answer never eats into their time to pay.
      Object.assign(r, { status: 'offered', askedAnswer: accept ? 'accepted' : 'kept', payBy: payBy(ends, now) });
    });
    return this.open(user, bookingId);
  }

  // ─── The tenant ──────────────────────────────────────────

  async askPrice(user: Users, bookingId: string, dto: AskPriceDto) {
    const { booking } = await this.asTenant(user, bookingId);
    await this.change(booking, 'price_asked', (r, stage, now) => {
      if (stage !== 'offered') throw new ConflictException('There is no offer to answer right now');
      if (r.askedAt) throw new ConflictException('You can only ask for a different price once');
      if (dto.rent >= r.rent!) throw new BadRequestException('Ask for less than their price, or accept it');
      Object.assign(r, { status: 'price_asked', askedRent: dto.rent, askedAgainst: r.rent, askedNote: dto.note, askedAt: now });
    });
    return this.open(user, bookingId);
  }

  /** Opens Paystack for the new year. */
  async pay(user: Users, bookingId: string) {
    const { booking } = await this.asTenant(user, bookingId);
    const r = await this.renewals.findOne({ where: { bookingId } });
    const stage = renewalStage(r, stayOf(booking).to, new Date());
    if (!r || !canPay(stage)) throw new ConflictException(stage === 'renewed' ? "You've already paid for this year" : 'This offer has ended. Ask the landlord for a new one.');
    await this.renewals.update(r.id, { agreedAt: new Date() });
    return this.payments.initializeRenewal(r, booking, user);
  }

  // ─── The timer ───────────────────────────────────────────

  /** Every morning: reminds both sides 90, 60 and 30 days before the end. */
  @Cron('0 9 * * *', { name: 'renewal-reminders', timeZone: 'Africa/Lagos' })
  async remind(now = new Date()): Promise<number> {
    const rows = await this.endingWithin(90, now);
    const byBooking = await this.renewalsOf(rows);
    let sent = 0;
    for (const b of rows) {
      const ends = stayOf(b).to;
      const before = byBooking.get(b.id) ?? null;
      const stage = renewalStage(before, ends, now);
      const daysLeft = daysBetween(todayInLagos(now), ends);
      const due = unsettled(stage) ? reminderDue(before?.reminded ?? null, daysLeft) : null;
      if (!due) continue;
      try {
        await this.ensure(b.id);
        // Only one server gets to send it.
        const claimed = await this.renewals
          .createQueryBuilder()
          .update()
          .set({ reminded: due })
          .where('"bookingId" = :id AND ("reminded" IS NULL OR "reminded" > :due)', { id: b.id, due })
          .returning('id')
          .execute();
        if (!claimed.raw.length) continue;
        await this.notices.reminder(claimed.raw[0].id, stage, daysLeft);
        sent += 1;
      } catch (err) {
        this.logger.error(`Renewal reminder for ${b.id} not sent: ${(err as Error).message}`);
      }
    }
    return sent;
  }

  // ─── Helpers ─────────────────────────────────────────────

  /** Changes a renewal with nobody else changing it at the same time, then tells people. */
  private async change(booking: Booking, what: RenewalEvent, edit: (r: Renewal, stage: RenewalStage, now: Date, ends: string) => void) {
    await this.ensure(booking.id);
    const id = await this.ds.transaction(async (tx) => {
      const r = await tx.findOneOrFail(Renewal, { where: { bookingId: booking.id }, lock: { mode: 'pessimistic_write' } });
      const now = new Date();
      const ends = stayOf(booking).to;
      edit(r, renewalStage(r, ends, now), now, ends);
      await tx.save(r);
      return r.id;
    });
    // Emails can be slow, and nobody has to wait for them.
    void this.notices.happened(id, what);
  }

  private ensure(bookingId: string) {
    return this.renewals.createQueryBuilder().insert().values({ bookingId }).orIgnore().execute();
  }

  private tooLate(stage: RenewalStage, ends: string): string {
    if (stage === 'early') return `You can choose from ${opensOn(ends)}, 90 days before the year ends`;
    if (stage === 'renewed') return "They've already paid for another year";
    if (stage === 'leaving') return "They've told us they're moving out";
    if (stage === 'not_renewed') return "You've already said you won't renew";
    return 'This year has already ended';
  }

  private async load(user: Users, bookingId: string) {
    const booking = await this.bookings.findOne({ where: { id: bookingId }, relations: ['property', 'user'] });
    const people = booking && (await this.people.at(booking.propertyId, booking.user));
    const viewer = people && roleAt(user, people);
    // An expired request was never paid for; an expired stay was.
    const lived = booking?.status === BookingStatus.COMPLETED || (booking?.status === BookingStatus.EXPIRED && !!booking.completedAt);
    if (!viewer || !lived) throw new NotFoundException('Booking not found');
    return { booking, people, viewer };
  }

  private async asLandlord(user: Users, bookingId: string) {
    const found = await this.load(user, bookingId);
    if (found.viewer === 'agent') throw new ForbiddenException('Only the landlord decides this');
    if (found.viewer !== 'landlord') throw new NotFoundException('Booking not found');
    this.mustLiveThere(found.booking);
    return found;
  }

  private async asTenant(user: Users, bookingId: string) {
    const found = await this.load(user, bookingId);
    if (found.viewer !== 'tenant') throw new NotFoundException('Booking not found');
    this.mustLiveThere(found.booking);
    return found;
  }

  private mustLiveThere(b: Booking) {
    if (b.status !== BookingStatus.COMPLETED) throw new ConflictException('This stay has ended');
  }

  private async homesOf(user: Users): Promise<Booking[]> {
    const relations = ['property'];
    if (user.role !== Role.LANDLORD && user.role !== Role.AGENT) return this.bookings.find({ where: { userId: user.id, status: BookingStatus.COMPLETED }, relations });
    const homes =
      user.role === Role.LANDLORD
        ? await this.ds.getRepository(Property).find({ where: { landlord: { userId: user.id } }, select: { id: true } })
        : await this.agents.myProperties(user.id);
    if (!homes.length) return [];
    return this.bookings.find({ where: { propertyId: In(homes.map((h) => h.id)), status: BookingStatus.COMPLETED }, relations });
  }

  /** Stays whose last day is today or up to `days` away. */
  private endingWithin(days: number, now: Date) {
    const today = todayInLagos(now);
    return this.bookings
      .createQueryBuilder('b')
      .innerJoinAndSelect('b.property', 'p')
      .innerJoinAndSelect('b.user', 'u')
      .where('b.status = :living', { living: BookingStatus.COMPLETED })
      .andWhere(`(b."moveInDate" + make_interval(months => COALESCE(b."stayMonths", NULLIF(p.period, 0), 12)))::date - 1 BETWEEN :today::date AND :today::date + :days::int`, { today, days })
      .getMany();
  }

  private async renewalsOf(rows: Booking[]) {
    const found = rows.length ? await this.renewals.find({ where: { bookingId: In(rows.map((b) => b.id)) } }) : [];
    return new Map(found.map((r) => [r.bookingId, r]));
  }

  private summary(b: Booking, r: Renewal | null, now: Date) {
    const { from, to } = stayOf(b);
    return {
      bookingId: b.id,
      home: homeView(b.property),
      stage: renewalStage(r, to, now),
      yearStarts: from,
      yearEnds: to,
      rent: r?.rent ?? null,
      payBy: r?.payBy ?? null,
      offeredAt: r?.offeredAt ?? null,
      askedAt: r?.askedAt ?? null,
      /** The tenant ticked the new page and went to pay. */
      startedPaying: !!r?.agreedAt,
      newBookingId: r?.newBookingId ?? null,
    };
  }

  /** The day they first moved in, however many years ago. */
  private async movedInOn(b: Booking): Promise<string> {
    let first = b;
    for (let i = 0; first.renewedFromId && i < 50; i++) {
      const before = await this.bookings.findOne({ where: { id: first.renewedFromId } });
      if (!before) break;
      first = before;
    }
    return stayOf({ ...first, property: b.property }).from;
  }

  private async paidView(r: Renewal) {
    const payment = await this.ds.getRepository(Payment).findOne({ where: { renewalId: r.id, status: PaymentStatus.SUCCESS } });
    if (!payment) return null;
    const shares = await this.ds.getRepository(PaymentAllocation).find({ where: { paymentId: payment.id } });
    const sum = (type: AllocationType) => shares.filter((a) => a.type === type).reduce((t, a) => t + Number(a.amountKobo), 0);
    const landlordKobo = sum(AllocationType.RENT);
    const agentShareKobo = sum(AllocationType.AGENT_COMMISSION);
    return {
      at: payment.paidAt,
      reference: payment.reference,
      totalKobo: Number(payment.amountKobo),
      serviceFeeKobo: sum(AllocationType.COMMISSION),
      rentKobo: landlordKobo + agentShareKobo,
      landlordKobo,
      agentShareKobo,
      comesOn: shares.find((a) => a.type === AllocationType.RENT)?.availableAt ?? null,
    };
  }
}
