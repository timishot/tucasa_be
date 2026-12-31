// modules/viewings/viewings.service.ts
import { BadRequestException, ConflictException, ForbiddenException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Cron } from '@nestjs/schedule';
import { InjectRepository } from '@nestjs/typeorm';
import { Between, In, IsNull, LessThan, Not, Repository } from 'typeorm';
import { randomUUID } from 'crypto';
import { Users } from '@database/entities';
import { Booking, BookingStatus } from '@entities/booking/booking.entity';
import { Landlord } from '@entities/landlord/landlord.entity';
import { FlagStatus, HostPayout, PropertyFlag, Viewing, ViewingStatus } from '@entities/viewing/viewing.entity';
import { ChargeReport } from '@entities/viewing/charge-report.entity';
import { Role } from '@/common/enums/role.enum';
import { personName } from '@/common/utils/format';
import { AgentsService } from '@/modules/agents/agents.service';
import { IdentityCheckService } from '@/modules/identity-check/identity-check.service';
import { theHome, whenInLagos } from '@/modules/notifications/notification-words';
import { TenantNewsService } from '@/modules/notifications/tenant-news.service';
import { PaystackService } from '@/modules/providers/paystack/paystack.service';
import { HOLD_MINUTES, TENANT_ANSWER_HOURS, canBook, canSayHostMissed, checkinWindow, newCheckinCode, splitFee } from './viewing-rules';
import { MissedVisitsService } from './missed-visits.service';
import { contact, hostContact, visitAddress, HOLDS_A_TIME, JUST_CHANGED, olderThan, visitView } from './viewing-words';
import { BookViewingDto, CheckInDto, MissedVisitDto, PickTimeDto, SuggestTimeDto, TenantAnswerDto } from '@/common/dto/viewing.dto';
import { ViewingHostsService } from './viewing-hosts.service';
import { ViewingMoneyService } from './viewing-money.service';
import { ViewingFlagsService } from './viewing-flags.service';
import { ViewingTimesService } from './viewing-times.service';

/** Paystack references for viewings start with this, so the webhook can route them. */
export const VIEWING_REF_PREFIX = 'TV_';

/** An unpaid time the tenant swapped for another one; not worth showing them. */
const PICKED_ANOTHER_TIME = 'Picked another time';

const NO_SUGGESTION = { suggestedStartsAt: null, suggestionNote: null, suggestedAt: null };

/** The page the tenant and the host see depends on this one. */
const HOST_DIDNT_COME = "The host didn't come";

/** Cancelled before any money arrived. A confirmed one was paid, even while its refund is being retried. */
const neverPaid = (v: Viewing) => v.status === ViewingStatus.CANCELLED && v.feeKobo > 0 && !v.paidAt && !v.confirmedAt;

/** Wrong check-in codes before the host has to mark the visit done without one. */
const MOST_WRONG_CODES = 5;

@Injectable()
export class ViewingsService {
  private readonly logger = new Logger(ViewingsService.name);

  constructor(
    @InjectRepository(Viewing) private readonly viewings: Repository<Viewing>,
    @InjectRepository(PropertyFlag) private readonly flags: Repository<PropertyFlag>,
    @InjectRepository(Booking) private readonly bookings: Repository<Booking>,
    @InjectRepository(Landlord) private readonly landlords: Repository<Landlord>,
    private readonly agents: AgentsService,
    private readonly paystack: PaystackService,
    private readonly config: ConfigService,
    private readonly identity: IdentityCheckService,
    private readonly news: TenantNewsService,
    private readonly missed: MissedVisitsService,
    private readonly hosts: ViewingHostsService,
    private readonly money: ViewingMoneyService,
    private readonly flagged: ViewingFlagsService,
    private readonly times: ViewingTimesService,
  ) {}

  // ─── Booking and paying ──────────────────────────────────

  async book(user: Users, dto: BookViewingDto) {
    const booking = await this.times.approvedBooking(user.id, dto.bookingId);
    await this.identity.assertReady(user.id, 'book an inspection');
    const startsAt = new Date(dto.startsAt);
    if (!canBook(startsAt, new Date())) throw new BadRequestException('Pick a time at least 12 hours away');
    const live = await this.viewings.findOne({
      where: {
        bookingId: booking.id,
        status: In(HOLDS_A_TIME),
      },
    });
    if (live && live.status !== ViewingStatus.AWAITING_PAYMENT)
      throw new BadRequestException('You already have an inspection booked for this home');

    const host = await this.hosts.hostFor(booking.propertyId);
    if (await this.missed.isPaused(host.userId))
      throw new BadRequestException(`You can't book an inspection with ${host.name ?? 'this host'} right now`);
    const fee = (await this.times.settings(booking.propertyId)).feeKobo;
    const viewing = await this.times.takeTime(booking, startsAt, null, (m) =>
      m.save(Viewing, {
        propertyId: booking.propertyId,
        bookingId: booking.id,
        tenantId: user.id,
        hostUserId: host.userId,
        startsAt,
        feeKobo: fee,
        hostShareKobo: splitFee(fee).hostKobo,
        checkinCode: newCheckinCode(),
        tenantNote: dto.note?.trim() || null,
        status: fee === 0 ? ViewingStatus.REQUESTED : ViewingStatus.AWAITING_PAYMENT,
        paymentReference: fee === 0 ? null : `${VIEWING_REF_PREFIX}${randomUUID().replace(/-/g, '').slice(0, 20).toUpperCase()}`,
      }),
    );
    // Kept, not deleted: its Paystack page may still be open, and a payment
    // made there has to be found and refunded.
    if (live) await this.releaseHold(live.id, PICKED_ANOTHER_TIME);
    if (fee === 0) {
      void this.news.newInspectionRequest(viewing.id);
      return { viewingId: viewing.id, authorizationUrl: null };
    }

    const frontendUrl = this.config.get<string>('FRONTEND_URL') || 'http://localhost:3000';
    try {
      const init = await this.paystack.initialize({
        email: user.email,
        amountKobo: fee,
        currency: 'NGN',
        reference: viewing.paymentReference!,
        callbackUrl: `${frontendUrl}/tenant/viewings/${viewing.id}`,
        metadata: { kind: 'viewing', viewingId: viewing.id, tenantId: user.id },
      });
      return { viewingId: viewing.id, authorizationUrl: init.authorizationUrl };
    } catch (err) {
      await this.viewings.delete({ id: viewing.id });
      throw new BadRequestException('Could not start the payment. Try again.');
    }
  }

  /** From the Paystack webhook or the tenant's return page. Safe to call twice. */
  async confirmPayment(reference: string) {
    const viewing = await this.viewings.findOne({ where: { paymentReference: reference } });
    if (!viewing) throw new NotFoundException('Inspection payment not found');
    const lateCheck = neverPaid(viewing) && !viewing.paystackTransactionId;
    if (viewing.status !== ViewingStatus.AWAITING_PAYMENT && !lateCheck) return visitView(viewing);
    const result = await this.paystack.verify(reference);
    if (result.status !== 'success' || result.amountKobo !== viewing.feeKobo) {
      this.logger.warn(`Viewing payment ${reference} not successful: ${result.status}`);
      return visitView(viewing);
    }
    const paid = { paidAt: result.paidAt ?? new Date(), paystackTransactionId: result.transactionId };
    // Only if the time is still held; it may have been let go while we asked Paystack.
    const { affected } = await this.viewings.update(
      { id: viewing.id, status: ViewingStatus.AWAITING_PAYMENT },
      { status: ViewingStatus.REQUESTED, ...paid },
    );
    if (!affected) return this.money.refundLatePayment(viewing.id, result.transactionId);
    Object.assign(viewing, { status: ViewingStatus.REQUESTED, ...paid });
    await this.flagged.checkFlag(viewing.propertyId);
    void this.news.newInspectionRequest(viewing.id);
    return visitView(viewing);
  }

  /** Lets an unpaid time go, unless the payment has just arrived. */
  private async releaseHold(id: string, reason: string) {
    const { affected } = await this.viewings.update(
      { id, status: ViewingStatus.AWAITING_PAYMENT },
      { status: ViewingStatus.CANCELLED, cancelledAt: new Date(), cancelReason: reason },
    );
    return !!affected;
  }

  // ─── The host ────────────────────────────────────────────

  /** Only if nobody changed it meanwhile: the host and the tenant can both answer at the gate. */
  private async change(v: Viewing, to: Partial<Pick<Viewing, 'status' | 'checkedInAt' | 'checkedInWithCode' | 'tenantAnswerBy' | 'cancelledAt' | 'cancelReason' | 'paidAt'>>) {
    const { affected } = await this.viewings.update({ id: v.id, status: v.status }, to);
    if (!affected) throw new ConflictException(JUST_CHANGED);
    Object.assign(v, to);
  }

  private async hostViewing(user: Users, id: string) {
    const v = await this.viewings.findOne({ where: { id }, relations: ['tenant', 'property'] });
    if (!v) throw new NotFoundException('Inspection not found');
    if (user.role !== Role.ADMIN && v.hostUserId !== user.id) throw new ForbiddenException('You are not showing this home');
    return v;
  }

  async confirm(user: Users, id: string) {
    const v = await this.hostViewing(user, id);
    await this.identity.assertAgent(user);
    if (v.status !== ViewingStatus.REQUESTED) throw new BadRequestException('Only new requests can be confirmed');
    if (v.suggestedStartsAt) throw new BadRequestException('You suggested another time. Wait for the tenant to answer.');
    if (!canBook(v.startsAt, new Date())) throw new BadRequestException('This request closed 12 hours before the visit');
    const clash = await this.viewings.findOne({
      where: { hostUserId: v.hostUserId, startsAt: v.startsAt, status: ViewingStatus.CONFIRMED, propertyId: Not(v.propertyId) },
    });
    if (clash) throw new ConflictException('You already have an inspection at another home then. Suggest another time.');
    const confirmed = { status: ViewingStatus.CONFIRMED, confirmedAt: new Date() };
    const { affected } = await this.viewings.update({ id, status: ViewingStatus.REQUESTED, suggestedStartsAt: IsNull() }, confirmed);
    if (!affected) throw new ConflictException(JUST_CHANGED);
    Object.assign(v, confirmed);
    void this.news.inspectionConfirmed(v.id);
    void this.hosts.notify(v.tenant.email, 'Your inspection is confirmed', [
      `Your inspection is on ${whenInLagos(v.startsAt)}. Give your 4-digit code at the gate. Don't pay anyone at the inspection.`,
    ]);
    return this.hostView(v);
  }

  /** Other times the host could show this home before the tenant's approval ends. */
  async timesToSuggest(user: Users, id: string) {
    const v = await this.hostViewing(user, id);
    const booking = await this.bookings.findOneByOrFail({ id: v.bookingId });
    return { slots: await this.times.freeSlots(this.viewings.manager, booking, v) };
  }

  /** The host can't do the time asked for. The tenant accepts, picks another, or cancels with a full refund. */
  async suggestTime(user: Users, id: string, dto: SuggestTimeDto) {
    const v = await this.hostViewing(user, id);
    await this.identity.assertAgent(user);
    if (v.status !== ViewingStatus.REQUESTED) throw new BadRequestException("You can only suggest another time before you've confirmed");
    const startsAt = new Date(dto.startsAt);
    const { slots } = await this.timesToSuggest(user, id);
    if (!slots.some((t) => t.getTime() === startsAt.getTime())) throw new ConflictException('That time is no longer free. Pick another one.');
    const suggestion = { suggestedStartsAt: startsAt, suggestionNote: dto.note?.trim() || null, suggestedAt: new Date() };
    const { affected } = await this.viewings.update({ id, status: ViewingStatus.REQUESTED }, suggestion);
    if (!affected) throw new ConflictException(JUST_CHANGED);
    void this.news.newTimeSuggested(id);
    void this.hosts.notify(v.tenant.email, 'A new time for your inspection', [
      `${personName(user) ?? 'The host'} can't do ${whenInLagos(v.startsAt)} for ${theHome(v.property)}, and suggests ${whenInLagos(startsAt)} instead.`,
      'Open the inspection in your bookings to accept it or pick another time. You don\'t pay again.',
    ]);
    return this.hostView({ ...v, ...suggestion });
  }

  /** The host types the tenant's code at the gate. */
  async checkIn(user: Users, id: string, dto: CheckInDto) {
    const v = await this.hostViewing(user, id);
    if (v.status !== ViewingStatus.CONFIRMED) throw new BadRequestException('Only confirmed inspections can be checked in');
    const window = checkinWindow(v.startsAt, new Date());
    if (window === 'not_yet') throw new BadRequestException('Check in opens 30 minutes before the visit');
    if (window === 'closed') throw new BadRequestException('Check in closed at the end of the visit day');
    // Counted before it's compared, so many guesses at once can't share one try.
    const { affected } = await this.viewings.increment({ id, status: ViewingStatus.CONFIRMED, wrongCodes: LessThan(MOST_WRONG_CODES) }, 'wrongCodes', 1);
    if (!affected) throw new BadRequestException({ code: 'TOO_MANY_CODES', message: "That's too many wrong codes. Mark the inspection as done without the code, and the tenant confirms it." });
    const withCode = await this.viewings.findOne({ where: { id }, select: { id: true, checkinCode: true } });
    if (withCode?.checkinCode !== dto.code) throw new BadRequestException({ code: 'WRONG_CODE', message: "That code doesn't match. Ask the tenant to read it again." });
    await this.change(v, { status: ViewingStatus.DONE, checkedInAt: new Date(), checkedInWithCode: true });
    await this.money.earn(v);
    return this.hostView(v);
  }

  /** No code (dead phone): the tenant confirms within 24h; silence counts as done. */
  async doneWithoutCode(user: Users, id: string) {
    const v = await this.hostViewing(user, id);
    if (v.status !== ViewingStatus.CONFIRMED) throw new BadRequestException('Only confirmed inspections can be marked done');
    if (checkinWindow(v.startsAt, new Date()) === 'not_yet') throw new BadRequestException('The visit has not started');
    await this.change(v, {
      status: ViewingStatus.AWAITING_TENANT,
      checkedInAt: new Date(),
      tenantAnswerBy: new Date(Date.now() + TENANT_ANSWER_HOURS * 3_600_000),
    });
    void this.news.didYouSeeIt(v.id);
    void this.hosts.notify(v.tenant.email, 'Did you see the home?', [
      'The host marked your inspection as done without your code. Tell us within 24 hours if you did not see the home, and we will refund your fee.',
    ]);
    return this.hostView(v);
  }

  /** The tenant didn't come; they can dispute it within 24h. */
  async noShow(user: Users, id: string) {
    const v = await this.hostViewing(user, id);
    if (v.status !== ViewingStatus.CONFIRMED) throw new BadRequestException('Only confirmed inspections can be marked');
    if (new Date() < v.startsAt) throw new BadRequestException('The visit has not started');
    await this.change(v, { status: ViewingStatus.NO_SHOW, tenantAnswerBy: new Date(Date.now() + TENANT_ANSWER_HOURS * 3_600_000) });
    await this.money.earn(v);
    void this.news.markedAsMissed(v.id);
    return this.hostView(v);
  }

  /** The host can't make it: the tenant always gets the fee back. */
  async hostCancel(user: Users, id: string, reason?: string) {
    const v = await this.hostViewing(user, id);
    if (![ViewingStatus.REQUESTED, ViewingStatus.CONFIRMED].includes(v.status))
      throw new BadRequestException('This inspection can no longer be cancelled');
    v.cancelledBy = 'host';
    await this.money.cancelAndRefund(v, reason || 'Cancelled by the host', true);
    void this.news.inspectionCancelledByHost(v.id);
    return this.hostView(v);
  }

  /** The tenant's name and account photo, so a host without the code can check who it is. */
  async tenantIdentity(user: Users, id: string) {
    const v = await this.hostViewing(user, id);
    if (checkinWindow(v.startsAt, new Date()) !== 'open') throw new BadRequestException('Available during the visit only');
    const checked = await this.identity.checkedAmong([v.tenantId]);
    return { name: v.tenant.name, photo: v.tenant.image || null, idChecked: checked.has(v.tenantId) };
  }

  // ─── The tenant ──────────────────────────────────────────

  private async tenantViewing(user: Users, id: string) {
    const v = await this.viewings.findOne({ where: { id }, relations: ['property'] });
    if (!v || v.tenantId !== user.id) throw new NotFoundException('Inspection not found');
    return v;
  }

  async tenantCancel(user: Users, id: string) {
    const v = await this.tenantViewing(user, id);
    if (!HOLDS_A_TIME.includes(v.status)) throw new BadRequestException('This inspection can no longer be cancelled');
    v.cancelledBy = 'tenant';
    await this.money.cancelAndRefund(v, 'Cancelled by the tenant', this.money.cancelsFree(v));
    return visitView(v);
  }

  /** Taking the host's suggestion books it: the host has already said yes to it. */
  async acceptTime(user: Users, id: string, dto: PickTimeDto) {
    const v = await this.moveTo(user, id, dto, { status: ViewingStatus.CONFIRMED, confirmedAt: new Date() });
    void this.tellHost(v, 'Your new inspection time was accepted', `The tenant accepted ${whenInLagos(v.startsAt)} to see ${theHome(v.property)}. It's in your upcoming inspections.`);
    return visitView(v);
  }

  /** Another of the host's times instead. The host confirms it like any other request. */
  async pickAnotherTime(user: Users, id: string, dto: PickTimeDto) {
    const v = await this.moveTo(user, id, dto, {});
    void this.tellHost(v, 'A tenant picked another time', `The tenant asked for ${whenInLagos(v.startsAt)} to see ${theHome(v.property)} instead. Confirm it at least 12 hours before, or it closes and they get their fee back.`);
    return visitView(v);
  }

  private async moveTo(user: Users, id: string, dto: PickTimeDto, change: Partial<Pick<Viewing, 'status' | 'confirmedAt'>>) {
    const v = await this.tenantViewing(user, id);
    if (v.status !== ViewingStatus.REQUESTED || !v.suggestedStartsAt) throw new BadRequestException(JUST_CHANGED);
    const startsAt = new Date(dto.startsAt);
    if (change.status === ViewingStatus.CONFIRMED && startsAt.getTime() !== v.suggestedStartsAt.getTime()) throw new BadRequestException(JUST_CHANGED);
    if (!canBook(startsAt, new Date())) throw new BadRequestException('Pick a time at least 12 hours away');
    const booking = await this.times.approvedBooking(user.id, v.bookingId);
    const moved = { startsAt, ...NO_SUGGESTION, ...change };
    await this.times.takeTime(booking, startsAt, v, async (m) => {
      const { affected } = await m.update(Viewing, { id, status: ViewingStatus.REQUESTED, suggestedStartsAt: v.suggestedStartsAt! }, moved);
      if (!affected) throw new BadRequestException(JUST_CHANGED);
    });
    return Object.assign(v, moved);
  }

  private async tellHost(v: Viewing, subject: string, line: string) {
    const host = await this.viewings.manager.findOneBy(Users, { id: v.hostUserId });
    await this.hosts.notify(host?.email, subject, [line]);
  }

  /** "Did you see the home?" after the host marked it done without the code. */
  async tenantAnswer(user: Users, id: string, dto: TenantAnswerDto) {
    const v = await this.tenantViewing(user, id);
    if (v.status !== ViewingStatus.AWAITING_TENANT || !v.tenantAnswerBy || v.tenantAnswerBy < new Date())
      throw new BadRequestException('There is nothing to answer for this inspection');
    if (dto.sawHome) {
      await this.change(v, { status: ViewingStatus.DONE, tenantAnswerBy: null });
      await this.money.earn(v);
    } else {
      await this.closeAsMissedByHost(v);
    }
    return visitView(v);
  }

  /** Nobody came to show them round: the fee goes back straight away, and the host is asked. */
  async hostDidntCome(user: Users, id: string, note?: string) {
    const v = await this.tenantViewing(user, id);
    if (v.status !== ViewingStatus.CONFIRMED) throw new BadRequestException('Only a booked inspection can be marked as missed');
    if (!canSayHostMissed(v.startsAt, new Date())) throw new BadRequestException('You can tell us 30 minutes after the visit was due to start');
    await this.closeAsMissedByHost(v, note);
    return visitView(v);
  }

  private async closeAsMissedByHost(v: Viewing, note?: string) {
    // Not if the fee already came off a service fee they paid.
    const owed = !!v.paystackTransactionId && (await this.money.feeOwed(v));
    await this.change(v, { status: ViewingStatus.CANCELLED, cancelledAt: new Date(), cancelReason: HOST_DIDNT_COME, ...(owed && { paidAt: null }) });
    await this.missed.record(v, note);
    if (!owed) return;
    // If Paystack is down, the sweep tries again.
    await this.money.sendRefund(v.id, v.paystackTransactionId!);
    const { paidAt, refundedAt, hostPayout } = await this.viewings.findOneOrFail({ where: { id: v.id } });
    Object.assign(v, { paidAt, refundedAt, hostPayout });
  }

  /** The host says they didn't come. If they did, the payout waits while staff ask both sides. */
  async answerMissed(user: Users, id: string, dto: MissedVisitDto) {
    const v = await this.tenantViewing(user, id);
    if (v.status !== ViewingStatus.NO_SHOW || !v.tenantAnswerBy || v.tenantAnswerBy < new Date())
      throw new BadRequestException('There is nothing to answer for this inspection');
    v.tenantAnswerBy = null;
    if (dto.wasThere) {
      v.disputedAt = new Date();
      if (v.feeKobo > 0) v.hostPayout = HostPayout.HELD;
    }
    await this.viewings.save(v);
    return visitView(v);
  }

  /** After a viewing: withdraws the request and ends the approval. */
  async notForMe(user: Users, id: string, reason?: string) {
    const v = await this.tenantViewing(user, id);
    const booking = await this.bookings.findOne({ where: { id: v.bookingId } });
    if (booking && [BookingStatus.PENDING, BookingStatus.CONFIRMED].includes(booking.status)) {
      // Only if it hasn't just been paid for.
      const { affected } = await this.bookings.update(
        { id: booking.id, status: booking.status },
        {
          status: BookingStatus.CANCELLED,
          cancelledAt: new Date(),
          cancellationReason: 'Not for me (after viewing)',
          passReason: reason ?? null,
        },
      );
      if (!affected) throw new BadRequestException('This request has just changed. Refresh the page and try again.');
      await this.money.cancelForBooking(booking.id, 'tenant');
    }
    const host = await this.hosts.hostFor(v.propertyId);
    void this.hosts.notify(host.email, 'A tenant decided not to go ahead', [
      'After the inspection, the tenant said the home is not for them. Their request is closed.',
      ...(reason ? [`Why: ${reason}.`] : []),
    ]);
    return { ok: true };
  }

  // ─── Lists ───────────────────────────────────────────────

  async mine(user: Users) {
    const rows = await this.viewings
      .createQueryBuilder('v')
      .addSelect('v.checkinCode')
      .leftJoinAndSelect('v.property', 'p')
      .leftJoinAndSelect('v.booking', 'b')
      .where('v.tenantId = :id', { id: user.id })
      .orderBy('v.startsAt', 'DESC')
      .getMany();
    const { manager } = this.viewings;
    const hosts = await manager.find(Users, { where: { id: In(rows.map((v) => v.hostUserId)) } });
    const reports = await manager.find(ChargeReport, { where: { tenantId: user.id }, select: { id: true, viewingId: true, status: true } });
    return rows
      .filter((v) => !(neverPaid(v) && v.cancelReason === PICKED_ANOTHER_TIME))
      .map((v) => {
        const host = hosts.find((h) => h.id === v.hostUserId);
        return {
          ...visitView(v, { withCode: true }),
          host: { name: personName(host), isAgent: host?.role === Role.AGENT },
          // Where to go, once the host has said yes to the visit.
          address: v.status === ViewingStatus.CONFIRMED && v.property ? visitAddress(v.property) : null,
          // Only while they can still pay: not once they've passed on the home, paid, or run out of time.
          payBy: v.booking?.status === BookingStatus.CONFIRMED ? v.booking.paymentWindowExpiresAt : null,
          report: reports.find((r) => r.viewingId === v.id)?.status ?? null,
        };
      });
  }

  async hosting(user: Users) {
    const rows = await this.viewings.find({
      where: { hostUserId: user.id, status: Not(ViewingStatus.AWAITING_PAYMENT) },
      relations: ['tenant', 'property', 'booking'],
      order: { startsAt: 'ASC' },
    });
    return this.forHost(rows.filter((v) => !neverPaid(v)));
  }

  /** Landlord view of viewings on their homes (read-only when an agent shows them). */
  async forLandlord(user: Users) {
    const landlord = await this.landlords.findOne({ where: { userId: user.id } });
    if (!landlord) return [];
    const found = await this.viewings
      .createQueryBuilder('v')
      .innerJoinAndSelect('v.property', 'p', 'p.landlordId = :lid', { lid: landlord.id })
      .leftJoinAndSelect('v.tenant', 't')
      .leftJoinAndSelect('v.booking', 'b')
      .where('v.status != :s', { s: ViewingStatus.AWAITING_PAYMENT })
      .orderBy('v.startsAt', 'ASC')
      .getMany();
    const rows = found.filter((v) => !neverPaid(v));
    // Name who shows each home, so the landlord sees "Tunde shows this home".
    const hosts = new Map<string, string | null>();
    for (const pid of new Set(rows.map((v) => v.propertyId))) {
      const agent = await this.agents.agentLookingAfter(pid);
      hosts.set(pid, agent?.name ?? null);
    }
    return (await this.forHost(rows)).map((v) => ({
      ...v,
      hostName: v.hostUserId === user.id ? null : (hosts.get(v.propertyId) ?? 'Your agent'),
    }));
  }

  /**
   * What the landlord or agent sees of a visit. Nothing here says a fee went back, or whether
   * this one was paid out: either would show which tenant reported being asked for money.
   */
  private async forHost(rows: Viewing[]) {
    const checking = rows.length
      ? await this.flags.find({ where: { propertyId: In([...new Set(rows.map((v) => v.propertyId))]), status: In([FlagStatus.OPEN, FlagStatus.UNDER_REVIEW]) }, select: { id: true, propertyId: true } })
      : [];
    return rows.map((v) => {
      const {
        refundedAt: _r, hostPayout: _h, hostPaidAt: _p, updatedAt: _u, paymentReference: _f, paystackTransactionId: _t,
        creditHeldByPaymentId: _c, creditUsedByPaymentId: _d, ...shown
      } = visitView(v);
      return { ...shown, onHold: checking.some((f) => f.propertyId === v.propertyId) };
    });
  }

  private async hostView(v: Viewing) {
    return (await this.forHost([v]))[0];
  }

  // ─── Missed visits the tenant disputes ───────────────────

  async adminMissed(zones: string[] | null = null) {
    const rows = await this.viewings.find({
      where: { disputedAt: Not(IsNull()), ...(zones && { property: { zoneId: In(zones) } }) },
      relations: ['tenant', 'property', 'property.landlord'],
      order: { disputedAt: 'ASC' },
    });
    const hosts = await this.viewings.manager.find(Users, { where: { id: In(rows.map((v) => v.hostUserId)) } });
    return rows.map((v) => ({
      ...visitView(v),
      tenant: contact(v.tenant),
      host: hostContact(hosts.find((h) => h.id === v.hostUserId), v.property),
    }));
  }

  /**
   * Staff asked both sides. If the tenant was there, they get the fee back and
   * it's the host who missed the visit; if not, the host keeps the fee.
   */
  async settleMissed(admin: Users, id: string, refund: boolean) {
    const v = await this.viewings.findOne({ where: { id }, relations: ['property'] });
    if (!v?.disputedAt) throw new NotFoundException('Missed visit not found');
    if (v.disputeClosedAt) throw new BadRequestException('This one is already decided');
    // Marked first, so two people deciding at once can't refund twice.
    const { affected } = await this.viewings.update({ id, disputeClosedAt: IsNull() }, { disputeClosedAt: new Date() });
    if (!affected) throw new BadRequestException('This one is already decided');
    v.disputeClosedAt = new Date();
    try {
      if (refund) await this.money.cancelAndRefund(v, "The visit didn't happen", true);
      else await this.money.earn(v);
    } catch (err) {
      await this.viewings.update({ id }, { disputeClosedAt: null });
      throw err;
    }
    if (refund) await this.missed.recordDecided(v, admin.id);
    void this.news.missedVisitDecided(id);
    return visitView(v);
  }

  // ─── Background: close stale things ──────────────────────

  /**
   * Unpaid times are let go after 30 minutes; requests not confirmed 12h
   * before close with a refund; unanswered "did you see it" counts as done
   * after 24h, and an unanswered "you didn't come" counts as missed. Run on a
   * schedule.
   */
  @Cron('*/15 * * * *', { name: 'viewings-sweep' })
  async sweep(now = new Date()) {
    const released = await this.releaseOldHolds();
    await this.money.retryRefunds();
    const stale = await this.viewings.find({ where: { status: ViewingStatus.REQUESTED } });
    // After the host suggests another time, that's the one that counts.
    for (const v of stale.filter((x) => !canBook(x.suggestedStartsAt ?? x.startsAt, now))) {
      try {
        await this.money.cancelAndRefund(v, v.suggestedStartsAt ? 'No new time agreed' : 'Not confirmed in time', true);
      } catch {
        continue; // Someone answered it just now.
      }
      void this.news.inspectionNotConfirmed(v.id);
      void this.news.showingNotConfirmed(v.id);
    }
    // Check in opens half an hour before; each visit is told once.
    const soon = await this.viewings.find({ where: { status: ViewingStatus.CONFIRMED, startsAt: Between(now, new Date(now.getTime() + 30 * 60_000)) }, select: { id: true } });
    for (const v of soon) void this.news.showingSoon(v.id);
    const waiting = await this.viewings.find({ where: { status: In([ViewingStatus.AWAITING_TENANT]) } });
    for (const v of waiting.filter((x) => x.tenantAnswerBy && x.tenantAnswerBy < now)) {
      try {
        await this.change(v, { status: ViewingStatus.DONE, tenantAnswerBy: null });
      } catch {
        continue;
      }
      await this.money.earn(v);
    }
    const missed = await this.missed.settleUnanswered(now);
    return { released, closed: stale.length, settled: waiting.length, missed };
  }

  private async releaseOldHolds() {
    const holds = await this.viewings.find({
      where: { status: ViewingStatus.AWAITING_PAYMENT, createdAt: olderThan(HOLD_MINUTES) },
    });
    let released = 0;
    for (const v of holds) {
      try {
        // Ask Paystack first, in case the tenant paid and we never heard.
        if (v.paymentReference) await this.confirmPayment(v.paymentReference);
        if (await this.releaseHold(v.id, 'Not paid for in time')) released++;
      } catch (err) {
        this.logger.warn(`Could not check unpaid viewing ${v.id}, trying again later: ${err.message}`);
      }
    }
    return released;
  }

}
