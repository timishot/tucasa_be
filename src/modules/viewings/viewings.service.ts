// modules/viewings/viewings.service.ts
import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Cron } from '@nestjs/schedule';
import { InjectRepository } from '@nestjs/typeorm';
import { FindOptionsWhere, In, IsNull, MoreThanOrEqual, Not, Raw, Repository } from 'typeorm';
import { randomUUID } from 'crypto';
import { Users } from '@database/entities';
import { Booking, BookingStatus } from '@entities/booking/booking.entity';
import { Landlord } from '@entities/landlord/landlord.entity';
import { Property, PropertyStatus } from '@entities/property/property.entity';
import { Payment, PaymentStatus } from '@entities/payments';
import {
  FlagReason,
  FlagStatus,
  HostPayout,
  PropertyFlag,
  Viewing,
  ViewingSettings,
  ViewingStatus,
} from '@entities/viewing/viewing.entity';
import { Role } from '@/common/enums/role.enum';
import { addWorkingDays } from '@/common/utils/working-days';
import { AgentsService } from '@/modules/agents/agents.service';
import { MailService } from '@/modules/mail/mail.service';
import { PaystackService } from '@/modules/providers/paystack/paystack.service';
import {
  CREDIT_DAYS,
  MAX_FEE_KOBO,
  FLAG_DAYS,
  HOLD_MINUTES,
  TENANT_ANSWER_HOURS,
  canBook,
  checkinWindow,
  isFeeChoice,
  newCheckinCode,
  nextFeeChange,
  openSlots,
  shouldFlag,
  splitFee,
  tenantCancelRefunds,
  viewingCredit,
} from './viewing-rules';
import {
  AdminFlagDecisionDto,
  BookViewingDto,
  CheckInDto,
  ReportChargeDto,
  TenantAnswerDto,
  UpdateViewingScheduleDto,
  UpdateViewingFeeDto,
} from '@/common/dto/viewing.dto';

const DAY = 86_400_000;
/** Paystack references for viewings start with this, so the webhook can route them. */
export const VIEWING_REF_PREFIX = 'TV_';

const LISTING_LABEL: Record<string, string> = {
  house: 'House',
  apartment: 'Flat',
  duplex: 'Duplex',
  terrace: 'Terrace',
  bungalow: 'Bungalow',
  studio: 'Studio',
  self_contain: 'Self-contained',
  mini_flat: 'Mini flat',
};

/** An unpaid time the tenant swapped for another one; not worth showing them. */
const PICKED_ANOTHER_TIME = 'Picked another time';

/** Cancelled before any money arrived. */
const neverPaid = (v: Viewing) => v.status === ViewingStatus.CANCELLED && v.feeKobo > 0 && !v.paidAt;

/** Properties have no title; show "Flat, Onike, Yaba". (propertyType is private/entire, not the kind of home.) */
const homeLabel = (p: Property) =>
  [p.listingType ? LISTING_LABEL[p.listingType] ?? p.listingType : null, (p.street || p.address)?.split(',')[0], p.lga]
    .filter(Boolean)
    .join(', ') || 'Home';

type Host = { userId: string; isAgent: boolean; email: string; name: string | null };

@Injectable()
export class ViewingsService {
  private readonly logger = new Logger(ViewingsService.name);

  constructor(
    @InjectRepository(Viewing) private readonly viewings: Repository<Viewing>,
    @InjectRepository(ViewingSettings) private readonly settingsRepo: Repository<ViewingSettings>,
    @InjectRepository(PropertyFlag) private readonly flags: Repository<PropertyFlag>,
    @InjectRepository(Booking) private readonly bookings: Repository<Booking>,
    @InjectRepository(Property) private readonly properties: Repository<Property>,
    @InjectRepository(Landlord) private readonly landlords: Repository<Landlord>,
    @InjectRepository(Payment) private readonly payments: Repository<Payment>,
    private readonly agents: AgentsService,
    private readonly paystack: PaystackService,
    private readonly mail: MailService,
    private readonly config: ConfigService,
  ) {}

  // ─── Who shows the home ──────────────────────────────────

  /** The agent looking after the home, else the landlord. */
  async hostFor(propertyId: string): Promise<Host> {
    const agent = await this.agents.agentLookingAfter(propertyId);
    if (agent) return { userId: agent.userId, isAgent: true, email: agent.email, name: agent.name };
    const property = await this.properties.findOne({
      where: { id: propertyId },
      relations: ['landlord', 'landlord.user'],
    });
    if (!property) throw new NotFoundException('Home not found');
    const u = property.landlord.user;
    return { userId: u.id, isAgent: false, email: u.email, name: u.name ?? null };
  }

  private async landlordOwns(userId: string, propertyId: string) {
    const landlord = await this.landlords.findOne({ where: { userId } });
    if (!landlord) return false;
    return !!(await this.properties.findOne({ where: { id: propertyId, landlordId: landlord.id }, select: { id: true } }));
  }

  private async assertHost(user: Users, propertyId: string) {
    if (user.role === Role.ADMIN) return;
    const host = await this.hostFor(propertyId);
    if (host.userId !== user.id) {
      throw new ForbiddenException(
        host.isAgent ? `${host.name ?? 'The agent'} shows this home` : 'Only the person showing this home can do that',
      );
    }
  }

  // ─── Fee and times ───────────────────────────────────────

  async settings(propertyId: string): Promise<ViewingSettings> {
    return (
      (await this.settingsRepo.findOne({ where: { propertyId } })) ??
      this.settingsRepo.create({ propertyId, feeKobo: 0, weeklyHours: [], blockedDates: [] })
    );
  }

  async settingsView(user: Users, propertyId: string) {
    const canSee =
      user.role === Role.ADMIN ||
      (await this.landlordOwns(user.id, propertyId)) ||
      (await this.hostFor(propertyId)).userId === user.id;
    if (!canSee) throw new ForbiddenException('Not your home');
    const s = await this.settings(propertyId);
    const host = await this.hostFor(propertyId);
    // The latest flag, if it's still open or was decided in the last 30 days,
    // so the host's property page can say what's happening.
    const flag = await this.flags.findOne({ where: { propertyId }, order: { createdAt: 'DESC' } });
    const recent =
      flag &&
      (flag.status === FlagStatus.OPEN ||
        flag.status === FlagStatus.UNDER_REVIEW ||
        (flag.decidedAt && Date.now() - flag.decidedAt.getTime() < 30 * 864e5));
    return {
      ...s,
      nextFeeChangeAt: nextFeeChange(s.feeChangedAt, new Date()),
      host: { name: host.name, isAgent: host.isAgent, isYou: host.userId === user.id },
      flag: recent
        ? { status: flag.status, reason: flag.reason, decideBy: flag.decideBy, decidedAt: flag.decidedAt, createdAt: flag.createdAt }
        : null,
    };
  }

  /** The landlord picks the fee (an assigned agent can't), once a week. */
  async setFee(user: Users, propertyId: string, dto: UpdateViewingFeeDto) {
    if (user.role !== Role.ADMIN && !(await this.landlordOwns(user.id, propertyId)))
      throw new ForbiddenException('Only the landlord sets the viewing fee');
    if (!isFeeChoice(dto.feeKobo)) throw new BadRequestException('Pick Free, ₦2,000, ₦3,000 or ₦5,000');
    const s = await this.settings(propertyId);
    if (s.feeKobo === dto.feeKobo) return s;
    const next = nextFeeChange(s.feeChangedAt, new Date());
    if (next && user.role !== Role.ADMIN)
      throw new BadRequestException(`You can change the fee again on ${next.toDateString()}`);
    s.feeKobo = dto.feeKobo;
    s.feeChangedAt = new Date();
    return this.settingsRepo.save(s);
  }

  /** Whoever shows the home sets the times. */
  async setSchedule(user: Users, propertyId: string, dto: UpdateViewingScheduleDto) {
    await this.assertHost(user, propertyId);
    const s = await this.settings(propertyId);
    Object.assign(s, {
      weeklyHours: dto.weeklyHours,
      everyMinutes: dto.everyMinutes,
      perSlot: dto.perSlot,
      noticeHours: Math.max(12, dto.noticeHours),
      daysAhead: dto.daysAhead,
      blockedDates: dto.blockedDates ?? [],
    });
    return this.settingsRepo.save(s);
  }

  /** The approved request a tenant books a viewing under. */
  private async approvedBooking(tenantId: string, bookingId: string) {
    const booking = await this.bookings.findOne({ where: { id: bookingId } });
    if (!booking || booking.userId !== tenantId) throw new NotFoundException('Request not found');
    if (booking.status !== BookingStatus.CONFIRMED)
      throw new BadRequestException('You can book a viewing once your request to rent has been approved');
    if (booking.paymentWindowExpiresAt && booking.paymentWindowExpiresAt < new Date())
      throw new BadRequestException('Your approval has ended');
    return booking;
  }

  /** Times the tenant can pick for this request. */
  async openTimes(user: Users, bookingId: string) {
    const booking = await this.approvedBooking(user.id, bookingId);
    const s = await this.settings(booking.propertyId);
    const booked = await this.viewings.find({
      where: {
        propertyId: booking.propertyId,
        startsAt: MoreThanOrEqual(new Date()),
        status: In([ViewingStatus.AWAITING_PAYMENT, ViewingStatus.REQUESTED, ViewingStatus.CONFIRMED]),
      },
      select: { id: true, startsAt: true },
    });
    const counts = new Map<number, number>();
    for (const v of booked) counts.set(v.startsAt.getTime(), (counts.get(v.startsAt.getTime()) ?? 0) + 1);
    const host = await this.hostFor(booking.propertyId);
    return {
      feeKobo: s.feeKobo,
      approvedUntil: booking.paymentWindowExpiresAt,
      host: { name: host.name, isAgent: host.isAgent },
      slots: openSlots(s, new Date(), booking.paymentWindowExpiresAt, counts),
    };
  }

  // ─── Booking and paying ──────────────────────────────────

  async book(user: Users, dto: BookViewingDto) {
    const booking = await this.approvedBooking(user.id, dto.bookingId);
    const startsAt = new Date(dto.startsAt);
    if (!canBook(startsAt, new Date())) throw new BadRequestException('Pick a time at least 12 hours away');
    const times = await this.openTimes(user, dto.bookingId);
    if (!times.slots.some((t) => t.getTime() === startsAt.getTime()))
      throw new BadRequestException('That time is no longer free. Pick another one.');
    const live = await this.viewings.findOne({
      where: {
        bookingId: booking.id,
        status: In([ViewingStatus.AWAITING_PAYMENT, ViewingStatus.REQUESTED, ViewingStatus.CONFIRMED]),
      },
    });
    if (live && live.status !== ViewingStatus.AWAITING_PAYMENT)
      throw new BadRequestException('You already have a viewing booked for this home');
    // Kept, not deleted: its Paystack page may still be open, and a payment
    // made there has to be found and refunded.
    if (live) await this.releaseHold(live.id, PICKED_ANOTHER_TIME);

    const host = await this.hostFor(booking.propertyId);
    const fee = times.feeKobo;
    const viewing = await this.viewings.save(
      this.viewings.create({
        propertyId: booking.propertyId,
        bookingId: booking.id,
        tenantId: user.id,
        hostUserId: host.userId,
        startsAt,
        feeKobo: fee,
        hostShareKobo: splitFee(fee).hostKobo,
        checkinCode: newCheckinCode(),
        status: fee === 0 ? ViewingStatus.REQUESTED : ViewingStatus.AWAITING_PAYMENT,
        paymentReference: fee === 0 ? null : `${VIEWING_REF_PREFIX}${randomUUID().replace(/-/g, '').slice(0, 20).toUpperCase()}`,
      }),
    );
    if (fee === 0) return { viewingId: viewing.id, authorizationUrl: null };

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
      await this.viewings.remove(viewing);
      throw new BadRequestException('Could not start the payment. Try again.');
    }
  }

  /** From the Paystack webhook or the tenant's return page. Safe to call twice. */
  async confirmPayment(reference: string) {
    const viewing = await this.viewings.findOne({ where: { paymentReference: reference } });
    if (!viewing) throw new NotFoundException('Viewing payment not found');
    const lateCheck = neverPaid(viewing) && !viewing.paystackTransactionId;
    if (viewing.status !== ViewingStatus.AWAITING_PAYMENT && !lateCheck) return this.view(viewing);
    const result = await this.paystack.verify(reference);
    if (result.status !== 'success' || result.amountKobo !== viewing.feeKobo) {
      this.logger.warn(`Viewing payment ${reference} not successful: ${result.status}`);
      return this.view(viewing);
    }
    const paid = { paidAt: result.paidAt ?? new Date(), paystackTransactionId: result.transactionId };
    // Only if the time is still held; it may have been let go while we asked Paystack.
    const { affected } = await this.viewings.update(
      { id: viewing.id, status: ViewingStatus.AWAITING_PAYMENT },
      { status: ViewingStatus.REQUESTED, ...paid },
    );
    if (!affected) return this.refundLatePayment(viewing.id, result.transactionId);
    Object.assign(viewing, { status: ViewingStatus.REQUESTED, ...paid });
    await this.checkFlag(viewing.propertyId);
    const host = await this.hostFor(viewing.propertyId);
    void this.notify(host.email, 'New viewing request', [
      `A tenant booked a viewing for ${viewing.startsAt.toUTCString()}. Confirm it before 12 hours to the visit, or it closes and the tenant gets their fee back.`,
    ]);
    return this.view(viewing);
  }

  /** Lets an unpaid time go, unless the payment has just arrived. */
  private async releaseHold(id: string, reason: string) {
    const { affected } = await this.viewings.update(
      { id, status: ViewingStatus.AWAITING_PAYMENT },
      { status: ViewingStatus.CANCELLED, cancelledAt: new Date(), cancelReason: reason },
    );
    return !!affected;
  }

  /**
   * The tenant paid for a time that was already let go: send it straight back.
   * Noting the transaction first means only one caller refunds, and if
   * Paystack refuses, the sweep finds it (transaction but no paidAt) and
   * tries again.
   */
  private async refundLatePayment(id: string, transactionId: string) {
    const { affected } = await this.viewings.update(
      { id, status: ViewingStatus.CANCELLED, paidAt: IsNull(), paystackTransactionId: IsNull() },
      { paystackTransactionId: transactionId },
    );
    if (affected) await this.sendRefund(id, transactionId);
    return this.view(await this.viewings.findOneOrFail({ where: { id } }));
  }

  /** A refund that fails leaves the "transaction but no paidAt" mark for the sweep. */
  private async sendRefund(id: string, transactionId: string) {
    try {
      await this.paystack.refund(transactionId);
    } catch (err) {
      this.logger.error(`Viewing ${id} not refunded yet, the sweep will try again: ${err.message}`);
      return;
    }
    const now = new Date();
    await this.viewings.update({ id }, { paidAt: now, refundedAt: now, hostPayout: HostPayout.REFUNDED });
    this.logger.log(`Refunded viewing ${id}`);
  }

  // ─── The host ────────────────────────────────────────────

  private async hostViewing(user: Users, id: string) {
    const v = await this.viewings.findOne({ where: { id }, relations: ['tenant', 'property'] });
    if (!v) throw new NotFoundException('Viewing not found');
    if (user.role !== Role.ADMIN && v.hostUserId !== user.id) throw new ForbiddenException('You are not showing this home');
    return v;
  }

  async confirm(user: Users, id: string) {
    const v = await this.hostViewing(user, id);
    if (v.status !== ViewingStatus.REQUESTED) throw new BadRequestException('Only new requests can be confirmed');
    if (!canBook(v.startsAt, new Date())) throw new BadRequestException('This request closed 12 hours before the visit');
    v.status = ViewingStatus.CONFIRMED;
    v.confirmedAt = new Date();
    await this.viewings.save(v);
    void this.notify(v.tenant.email, 'Your viewing is confirmed', [
      `Your viewing is on ${v.startsAt.toUTCString()}. Give your 4-digit code at the gate. Don't pay anyone at the viewing.`,
    ]);
    return this.view(v);
  }

  /** The host types the tenant's code at the gate. */
  async checkIn(user: Users, id: string, dto: CheckInDto) {
    const v = await this.hostViewing(user, id);
    if (v.status !== ViewingStatus.CONFIRMED) throw new BadRequestException('Only confirmed viewings can be checked in');
    const window = checkinWindow(v.startsAt, new Date());
    if (window === 'not_yet') throw new BadRequestException('Check in opens 30 minutes before the visit');
    if (window === 'closed') throw new BadRequestException('Check in closed at the end of the visit day');
    const withCode = await this.viewings.findOne({ where: { id }, select: { id: true, checkinCode: true } });
    if (withCode?.checkinCode !== dto.code) throw new BadRequestException("That code doesn't match. Ask the tenant to read it again.");
    v.status = ViewingStatus.DONE;
    v.checkedInAt = new Date();
    v.checkedInWithCode = true;
    await this.earn(v);
    return this.view(v);
  }

  /** No code (dead phone): the tenant confirms within 24h; silence counts as done. */
  async doneWithoutCode(user: Users, id: string) {
    const v = await this.hostViewing(user, id);
    if (v.status !== ViewingStatus.CONFIRMED) throw new BadRequestException('Only confirmed viewings can be marked done');
    if (checkinWindow(v.startsAt, new Date()) === 'not_yet') throw new BadRequestException('The visit has not started');
    v.status = ViewingStatus.AWAITING_TENANT;
    v.checkedInAt = new Date();
    v.tenantAnswerBy = new Date(Date.now() + TENANT_ANSWER_HOURS * 3_600_000);
    await this.viewings.save(v);
    void this.notify(v.tenant.email, 'Did you see the home?', [
      'The host marked your viewing as done without your code. Tell us within 24 hours if you did not see the home, and we will refund your fee.',
    ]);
    return this.view(v);
  }

  /** The tenant didn't come; they can dispute it within 24h. */
  async noShow(user: Users, id: string) {
    const v = await this.hostViewing(user, id);
    if (v.status !== ViewingStatus.CONFIRMED) throw new BadRequestException('Only confirmed viewings can be marked');
    if (new Date() < v.startsAt) throw new BadRequestException('The visit has not started');
    v.status = ViewingStatus.NO_SHOW;
    v.tenantAnswerBy = new Date(Date.now() + TENANT_ANSWER_HOURS * 3_600_000);
    await this.earn(v);
    return this.view(v);
  }

  /** The host can't make it: the tenant always gets the fee back. */
  async hostCancel(user: Users, id: string, reason?: string) {
    const v = await this.hostViewing(user, id);
    if (![ViewingStatus.REQUESTED, ViewingStatus.CONFIRMED].includes(v.status))
      throw new BadRequestException('This viewing can no longer be cancelled');
    await this.cancelAndRefund(v, reason || 'Cancelled by the host', true);
    return this.view(v);
  }

  /** The tenant's ID photo, so a host without the code can check who it is. */
  async tenantIdentity(user: Users, id: string) {
    const v = await this.hostViewing(user, id);
    if (checkinWindow(v.startsAt, new Date()) !== 'open') throw new BadRequestException('Available during the visit only');
    return { name: v.tenant.name, photo: v.tenant.image || null };
  }

  // ─── The tenant ──────────────────────────────────────────

  private async tenantViewing(user: Users, id: string) {
    const v = await this.viewings.findOne({ where: { id }, relations: ['property'] });
    if (!v || v.tenantId !== user.id) throw new NotFoundException('Viewing not found');
    return v;
  }

  async tenantCancel(user: Users, id: string) {
    const v = await this.tenantViewing(user, id);
    if (![ViewingStatus.AWAITING_PAYMENT, ViewingStatus.REQUESTED, ViewingStatus.CONFIRMED].includes(v.status))
      throw new BadRequestException('This viewing can no longer be cancelled');
    await this.cancelAndRefund(v, 'Cancelled by the tenant', tenantCancelRefunds(v.startsAt, new Date()));
    return this.view(v);
  }

  /** "Did you see the home?" after done-without-code, or disputing a no-show. */
  async tenantAnswer(user: Users, id: string, dto: TenantAnswerDto) {
    const v = await this.tenantViewing(user, id);
    if (![ViewingStatus.AWAITING_TENANT, ViewingStatus.NO_SHOW].includes(v.status) || !v.tenantAnswerBy || v.tenantAnswerBy < new Date())
      throw new BadRequestException('There is nothing to answer for this viewing');
    if (dto.sawHome) {
      v.status = ViewingStatus.DONE;
      v.tenantAnswerBy = null;
      await this.earn(v);
    } else if (v.status === ViewingStatus.AWAITING_TENANT) {
      await this.cancelAndRefund(v, "Tenant says they didn't see the home", true);
    } else {
      // Disputed no-show: an admin decides; payout waits.
      v.hostPayout = HostPayout.HELD;
      v.cancelReason = 'Tenant disputes the no-show';
      await this.viewings.save(v);
    }
    return this.view(v);
  }

  /** Asked to pay at the gate: flags the home and holds its payouts. */
  async reportCharge(user: Users, id: string, dto: ReportChargeDto) {
    const v = await this.tenantViewing(user, id);
    v.extraChargeReport = dto.note;
    await this.viewings.save(v);
    await this.raiseFlag(v.propertyId, FlagReason.EXTRA_CHARGE, v.id);
    return this.view(v);
  }

  /** After a viewing: withdraws the request and ends the approval. */
  async notForMe(user: Users, id: string) {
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
        },
      );
      if (!affected) throw new BadRequestException('This request has just changed. Refresh the page and try again.');
      await this.cancelForBooking(booking.id, 'tenant');
    }
    const host = await this.hostFor(v.propertyId);
    void this.notify(host.email, 'A tenant decided not to go ahead', [
      'After the viewing, the tenant said the home is not for them. Their request is closed.',
    ]);
    return { ok: true };
  }

  // ─── Lists ───────────────────────────────────────────────

  async mine(user: Users) {
    const rows = await this.viewings
      .createQueryBuilder('v')
      .addSelect('v.checkinCode')
      .leftJoinAndSelect('v.property', 'p')
      .where('v.tenantId = :id', { id: user.id })
      .orderBy('v.startsAt', 'DESC')
      .getMany();
    return rows
      .filter((v) => !(neverPaid(v) && v.cancelReason === PICKED_ANOTHER_TIME))
      .map((v) => this.view(v, { withCode: true }));
  }

  async hosting(user: Users) {
    const rows = await this.viewings.find({
      where: { hostUserId: user.id, status: Not(ViewingStatus.AWAITING_PAYMENT) },
      relations: ['tenant', 'property'],
      order: { startsAt: 'ASC' },
    });
    return rows.filter((v) => !neverPaid(v)).map((v) => this.view(v));
  }

  /** Landlord view of viewings on their homes (read-only when an agent shows them). */
  async forLandlord(user: Users) {
    const landlord = await this.landlords.findOne({ where: { userId: user.id } });
    if (!landlord) return [];
    const found = await this.viewings
      .createQueryBuilder('v')
      .innerJoinAndSelect('v.property', 'p', 'p.landlordId = :lid', { lid: landlord.id })
      .leftJoinAndSelect('v.tenant', 't')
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
    return rows.map((v) => ({
      ...this.view(v),
      hostName: v.hostUserId === user.id ? null : (hosts.get(v.propertyId) ?? 'Your agent'),
    }));
  }

  private view(v: Viewing, opts: { withCode?: boolean } = {}) {
    const { checkinCode, tenant, property, booking, ...rest } = v;
    return {
      ...rest,
      checkin: checkinWindow(v.startsAt, new Date()),
      ...(opts.withCode && { checkinCode }),
      tenant: tenant ? { id: tenant.id, name: tenant.name, image: tenant.image || null } : undefined,
      property: property ? { id: property.id, label: homeLabel(property), status: property.status } : undefined,
    };
  }

  // ─── Money ───────────────────────────────────────────────

  /** The visit happened: the host's 90% is earned, or held if the home is flagged. */
  private async earn(v: Viewing) {
    if (v.feeKobo > 0) v.hostPayout = (await this.openFlag(v.propertyId)) ? HostPayout.HELD : HostPayout.DUE;
    await this.viewings.save(v);
  }

  private async cancelAndRefund(v: Viewing, reason: string, refund: boolean) {
    v.status = ViewingStatus.CANCELLED;
    v.cancelledAt = new Date();
    v.cancelReason = reason;
    if (refund && v.paidAt && !v.refundedAt) {
      if (v.paystackTransactionId) {
        try {
          await this.paystack.refund(v.paystackTransactionId);
        } catch (err) {
          this.logger.error(`Refund failed for viewing ${v.id}: ${err.message}`);
          throw new BadRequestException('The refund could not be started. Try again or contact support.');
        }
      }
      v.refundedAt = new Date();
      v.hostPayout = HostPayout.REFUNDED;
    }
    await this.viewings.save(v);
  }

  /**
   * The request ended before anyone paid rent, so its open viewings close.
   * If the landlord's side ended it the tenant gets the whole fee back; if
   * the tenant did, the usual rule applies: only 12 hours or more before,
   * and not if the fee already came off a service fee they paid.
   */
  async cancelForBooking(bookingId: string, endedBy: 'landlord' | 'tenant') {
    const now = new Date();
    if (endedBy === 'landlord') await this.closeAll({ bookingId }, 'The landlord decided not to go ahead', () => true);
    else await this.closeAll({ bookingId }, 'Cancelled by the tenant', (v) => !v.creditUsedByPaymentId && tenantCancelRefunds(v.startsAt, now));
  }

  /**
   * Closes open viewings, then refunds the ones that are owed. One refund
   * failing doesn't stop the others; the sweep tries it again.
   */
  private async closeAll(
    where: FindOptionsWhere<Viewing>,
    reason: string,
    refundDue: (v: Viewing) => boolean,
  ) {
    const open = { status: In([ViewingStatus.REQUESTED, ViewingStatus.CONFIRMED, ViewingStatus.AWAITING_PAYMENT]) };
    // Twice, so a viewing that was being paid for or confirmed at this moment is caught.
    for (let pass = 0; pass < 2; pass++) {
      for (const v of await this.viewings.find({ where: { ...where, ...open } })) {
        const owed = refundDue(v) && !!v.paidAt && !v.refundedAt && !!v.paystackTransactionId;
        const { affected } = await this.viewings.update(
          { id: v.id, status: v.status },
          {
            status: ViewingStatus.CANCELLED,
            cancelledAt: new Date(),
            cancelReason: reason,
            ...(owed && { paidAt: null }),
          },
        );
        if (affected && owed) await this.sendRefund(v.id, v.paystackTransactionId!);
      }
    }
  }

  /** Someone paid rent: everyone else's upcoming viewings close and are refunded. */
  async onRented(propertyId: string, winningBookingId: string) {
    await this.closeAll({ propertyId, bookingId: Not(winningBookingId) }, 'The home was rented', () => true);
  }

  /**
   * What comes off this tenant's service fee: viewing fees they paid in the
   * 30 days before, up to ₦5,000 and half the fee. Not yet used elsewhere.
   */
  async creditFor(tenantId: string, serviceFeeKobo: number) {
    const paid = await this.viewings.find({
      where: {
        tenantId,
        paidAt: MoreThanOrEqual(new Date(Date.now() - CREDIT_DAYS * DAY)),
      },
      select: { id: true, feeKobo: true, refundedAt: true, creditUsedByPaymentId: true },
    });
    const usable = paid.filter((v) => !v.refundedAt && !v.creditUsedByPaymentId && v.feeKobo > 0);
    return { creditKobo: viewingCredit(usable.map((v) => v.feeKobo), serviceFeeKobo), viewingIds: usable.map((v) => v.id) };
  }

  /** For the payment screen: what the tenant paid for viewings that can still come off. */
  async creditSummary(tenantId: string) {
    const { viewingIds } = await this.creditFor(tenantId, Number.MAX_SAFE_INTEGER);
    const rows = viewingIds.length ? await this.viewings.find({ where: { id: In(viewingIds) } }) : [];
    return { paidKobo: rows.reduce((a, v) => a + v.feeKobo, 0), maxKobo: MAX_FEE_KOBO, days: CREDIT_DAYS };
  }

  async markCreditUsed(viewingIds: string[], paymentId: string) {
    if (viewingIds.length) await this.viewings.update({ id: In(viewingIds) }, { creditUsedByPaymentId: paymentId });
  }

  // ─── Flags ───────────────────────────────────────────────

  private openFlag(propertyId: string) {
    return this.flags.findOne({ where: { propertyId, status: In([FlagStatus.OPEN, FlagStatus.UNDER_REVIEW]) } });
  }

  private async checkFlag(propertyId: string) {
    const since = new Date(Date.now() - FLAG_DAYS * DAY);
    const paidCount = await this.viewings.count({ where: { propertyId, paidAt: MoreThanOrEqual(since) } });
    const rented = await this.payments
      .createQueryBuilder('p')
      .innerJoin(Booking, 'b', 'b.id = p.bookingId')
      .where('b.propertyId = :propertyId', { propertyId })
      .andWhere('p.status = :s', { s: PaymentStatus.SUCCESS })
      .andWhere('p.paidAt >= :since', { since })
      .getCount();
    if (shouldFlag(paidCount, rented > 0)) await this.raiseFlag(propertyId, FlagReason.MANY_VIEWINGS, null);
  }

  /** Holds payouts and tells the landlord and agent; the home stays live. */
  private async raiseFlag(propertyId: string, reason: FlagReason, viewingId: string | null) {
    if (await this.openFlag(propertyId)) return;
    await this.flags.save(this.flags.create({ propertyId, reason, viewingId }));
    await this.viewings.update({ propertyId, hostPayout: HostPayout.DUE }, { hostPayout: HostPayout.HELD });
    const property = await this.properties.findOne({ where: { id: propertyId }, relations: ['landlord', 'landlord.user'] });
    const agent = await this.agents.agentLookingAfter(propertyId);
    const why =
      reason === FlagReason.EXTRA_CHARGE
        ? 'A tenant reported being asked for money at a viewing.'
        : 'This home has had 8 or more paid viewings in 30 days without being rented.';
    const lines = [why, 'Viewing payouts for this home are on hold while TuCasa looks into it. The home stays live.'];
    if (property?.landlord?.user?.email) void this.notify(property.landlord.user.email, 'Your home has been flagged', lines);
    if (agent?.email) void this.notify(agent.email, 'A home you look after has been flagged', lines);
  }

  async adminFlags(status?: FlagStatus) {
    const rows = await this.flags.find({
      where: status ? { status } : {},
      relations: ['property'],
      order: { createdAt: 'DESC' },
    });
    const out: any[] = [];
    for (const f of rows) {
      const held = await this.viewings.find({ where: { propertyId: f.propertyId, hostPayout: HostPayout.HELD } });
      out.push({
        ...f,
        property: { id: f.property.id, label: homeLabel(f.property), status: f.property.status },
        heldKobo: held.reduce((a, v) => a + v.hostShareKobo, 0),
        heldCount: held.length,
      });
    }
    return out;
  }

  /** Take down for review, put back live (send payouts), or keep down (refund tenants). */
  async adminDecide(admin: Users, flagId: string, dto: AdminFlagDecisionDto) {
    const flag = await this.flags.findOne({ where: { id: flagId }, relations: ['property'] });
    if (!flag) throw new NotFoundException('Flag not found');
    const property = flag.property;
    flag.adminNote = dto.note ?? flag.adminNote;
    if (dto.action === 'take_down') {
      if (flag.status !== FlagStatus.OPEN) throw new BadRequestException('Only open flags can be taken down');
      flag.status = FlagStatus.UNDER_REVIEW;
      flag.decideBy = addWorkingDays(new Date(), 5);
      property.status = PropertyStatus.INACTIVE;
    } else if (dto.action === 'restore') {
      flag.status = FlagStatus.CLEARED;
      property.status = PropertyStatus.PUBLISHED;
      await this.viewings.update({ propertyId: property.id, hostPayout: HostPayout.HELD }, { hostPayout: HostPayout.DUE });
    } else {
      flag.status = FlagStatus.UPHELD;
      property.status = PropertyStatus.INACTIVE;
      const held = await this.viewings.find({ where: { propertyId: property.id, hostPayout: HostPayout.HELD } });
      for (const v of held) {
        if (v.paystackTransactionId) await this.paystack.refund(v.paystackTransactionId);
        v.refundedAt = new Date();
        v.hostPayout = HostPayout.REFUNDED;
        await this.viewings.save(v);
      }
    }
    if (dto.action !== 'take_down') {
      flag.decidedAt = new Date();
      flag.decidedBy = admin.id;
    }
    await this.properties.save(property);
    return this.flags.save(flag);
  }

  // ─── Background: close stale things ──────────────────────

  /**
   * Unpaid times are let go after 30 minutes; requests not confirmed 12h
   * before close with a refund; unanswered "did you see it" counts as done
   * after 24h. Run on a schedule.
   */
  @Cron('*/15 * * * *', { name: 'viewings-sweep' })
  async sweep(now = new Date()) {
    const released = await this.releaseOldHolds();
    await this.retryRefunds();
    const stale = await this.viewings.find({ where: { status: ViewingStatus.REQUESTED } });
    for (const v of stale.filter((x) => !canBook(x.startsAt, now)))
      await this.cancelAndRefund(v, 'Not confirmed in time', true);
    const waiting = await this.viewings.find({ where: { status: In([ViewingStatus.AWAITING_TENANT]) } });
    for (const v of waiting.filter((x) => x.tenantAnswerBy && x.tenantAnswerBy < now)) {
      v.status = ViewingStatus.DONE;
      v.tenantAnswerBy = null;
      await this.earn(v);
    }
    return { released, closed: stale.length, settled: waiting.length };
  }

  /** The database works out the age, so the server's time zone can't skew it. */
  private olderThan(minutes: number) {
    return Raw((column) => `${column} < now() - make_interval(mins => :minutes)`, { minutes });
  }

  private async releaseOldHolds() {
    const holds = await this.viewings.find({
      where: { status: ViewingStatus.AWAITING_PAYMENT, createdAt: this.olderThan(HOLD_MINUTES) },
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

  /** Refunds Paystack turned down or never answered. */
  private async retryRefunds() {
    const owed = await this.viewings.find({
      where: {
        status: ViewingStatus.CANCELLED,
        paidAt: IsNull(),
        paystackTransactionId: Not(IsNull()),
        updatedAt: this.olderThan(10),
      },
    });
    for (const v of owed) await this.sendRefund(v.id, v.paystackTransactionId!);
  }

  private async notify(to: string | undefined, subject: string, lines: string[]) {
    if (!to) return;
    try {
      await this.mail.sendAgentNotice(to, subject, lines);
    } catch (err) {
      this.logger.warn(`Email "${subject}" to ${to} failed: ${err.message}`);
    }
  }
}
