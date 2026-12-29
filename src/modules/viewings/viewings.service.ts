// modules/viewings/viewings.service.ts
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Cron } from '@nestjs/schedule';
import { InjectRepository } from '@nestjs/typeorm';
import { Between, EntityManager, FindOptionsWhere, In, IsNull, LessThan, MoreThan, MoreThanOrEqual, Not, Raw, Repository } from 'typeorm';
import { randomUUID } from 'crypto';
import { Users } from '@database/entities';
import { Booking, BookingStatus } from '@entities/booking/booking.entity';
import { Landlord } from '@entities/landlord/landlord.entity';
import { Property, PropertyStatus } from '@entities/property/property.entity';
import { Payment, PaymentStatus, Refund } from '@entities/payments';
import {
  FlagAnswer,
  FlagReason,
  FlagStatus,
  HostPayout,
  PropertyFlag,
  Viewing,
  ViewingSettings,
  ViewingStatus,
} from '@entities/viewing/viewing.entity';
import { ChargeReport, ReportStatus } from '@entities/viewing/charge-report.entity';
import { Role } from '@/common/enums/role.enum';
import { personName } from '@/common/utils/format';
import { addWorkingDays } from '@/common/utils/working-days';
import { AgentsService } from '@/modules/agents/agents.service';
import { IdentityCheckService } from '@/modules/identity-check/identity-check.service';
import { MailService } from '@/modules/mail/mail.service';
import { tellLeads } from '@/modules/staff/tell-staff';
import { theHome, whenInLagos } from '@/modules/notifications/notification-words';
import { TenantNewsService } from '@/modules/notifications/tenant-news.service';
import { PaystackService } from '@/modules/providers/paystack/paystack.service';
import {
  CREDIT_DAYS,
  MAX_FEE_KOBO,
  FLAG_DAYS,
  LOOK_AGAIN_DAYS,
  LAGOS_OFFSET_MS,
  HOLD_MINUTES,
  TENANT_ANSWER_HOURS,
  canBook,
  canSayHostMissed,
  checkinWindow,
  closestTo,
  daysFrom,
  feeChoices,
  isFeeChoice,
  newCheckinCode,
  nextFeeChange,
  awayDays,
  openSlots,
  shouldFlag,
  splitFee,
  tenantCancelRefunds,
  viewingCredit,
} from './viewing-rules';
import { highestFeeFor } from '@/modules/staff/area-fee';
import { takenDownHomes } from './taken-down';
import { MissedVisitsService } from './missed-visits.service';
import { contact, homeLabel, hostContact, visitAddress } from './viewing-words';
import {
  AdminFlagDecisionDto,
  BlockDaysDto,
  BookViewingDto,
  CheckInDto,
  MissedVisitDto,
  PickTimeDto,
  SuggestTimeDto,
  TenantAnswerDto,
  UpdateViewingScheduleDto,
  UpdateViewingFeeDto,
  WHY_BLOCKED,
} from '@/common/dto/viewing.dto';

const DAY = 86_400_000;
/** Paystack references for viewings start with this, so the webhook can route them. */
export const VIEWING_REF_PREFIX = 'TV_';

/** An unpaid time the tenant swapped for another one; not worth showing them. */
const PICKED_ANOTHER_TIME = 'Picked another time';

/** Times that are taken, or may be once someone pays. */
const HOLDS_A_TIME = [ViewingStatus.AWAITING_PAYMENT, ViewingStatus.REQUESTED, ViewingStatus.CONFIRMED];

const NO_SUGGESTION = { suggestedStartsAt: null, suggestionNote: null, suggestedAt: null };

const JUST_CHANGED = 'This inspection has just changed. Refresh the page and try again.';

/** The page the tenant and the host see depends on this one. */
const HOST_DIDNT_COME = "The host didn't come";

/** Cancelled before any money arrived. A confirmed one was paid, even while its refund is being retried. */
const neverPaid = (v: Viewing) => v.status === ViewingStatus.CANCELLED && v.feeKobo > 0 && !v.paidAt && !v.confirmedAt;

/** Wrong check-in codes before the host has to mark the visit done without one. */
const MOST_WRONG_CODES = 5;

/** Messages one flag can hold. */
const MOST_ANSWERS = 20;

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
    private readonly identity: IdentityCheckService,
    private readonly news: TenantNewsService,
    private readonly missed: MissedVisitsService,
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

  async settings(propertyId: string, repo = this.settingsRepo): Promise<ViewingSettings> {
    return (
      (await repo.findOne({ where: { propertyId } })) ??
      repo.create({ propertyId, feeKobo: 0, weeklyHours: [], blockedDates: [], blockedWhy: {} })
    );
  }

  async settingsView(user: Users, propertyId: string) {
    const canSee =
      user.role === Role.ADMIN ||
      (await this.landlordOwns(user.id, propertyId)) ||
      (await this.isListing(user.id, propertyId)) ||
      (await this.hostFor(propertyId)).userId === user.id;
    if (!canSee) throw new ForbiddenException('Not your home');
    const s = await this.settings(propertyId);
    const host = await this.hostFor(propertyId);
    // The latest flag, if it's still open or was decided in the last 30 days,
    // so the host's property page can say what's happening.
    const flag = await this.latestFlag(propertyId);
    return {
      ...s,
      feeChoicesKobo: feeChoices(await highestFeeFor(this.settingsRepo.manager, propertyId)).map((n) => n * 100),
      nextFeeChangeAt: nextFeeChange(s.feeChangedAt, new Date()),
      host: { id: host.userId, name: host.name, isAgent: host.isAgent, isYou: host.userId === user.id },
      flag: flag ? await this.flagForHost(flag, user.id) : null,
    };
  }

  /** The home's flag while it's open, or for 30 days after the decision. One that found nothing doesn't hide one that keeps the home down. */
  private async latestFlag(propertyId: string) {
    const flags = await this.flags.find({ where: { propertyId }, order: { createdAt: 'DESC' } });
    const shown = flags.filter((f) => f.status === FlagStatus.OPEN || f.status === FlagStatus.UNDER_REVIEW || (f.decidedAt && Date.now() - f.decidedAt.getTime() < 30 * DAY));
    return shown.find((f) => f.status !== FlagStatus.CLEARED) ?? shown[0] ?? null;
  }

  /** What the landlord and agent may know about it: never who reported them, or the staff's notes. */
  private async flagForHost(flag: PropertyFlag, userId: string) {
    const { propertyId } = flag;
    const [held, paidCount, reports] = await Promise.all([
      this.viewings.find({ where: { propertyId, hostPayout: HostPayout.HELD }, select: { id: true, hostShareKobo: true } }),
      this.viewings.count({ where: { propertyId, paidAt: MoreThanOrEqual(new Date(Date.now() - FLAG_DAYS * DAY)) } }),
      this.flags.manager.count(ChargeReport, { where: { propertyId, createdAt: MoreThanOrEqual(new Date(flag.createdAt.getTime() - DAY)) } }),
    ]);
    return {
      status: flag.status,
      reason: flag.reason,
      decideBy: flag.decideBy,
      decidedAt: flag.decidedAt,
      createdAt: flag.createdAt,
      reports,
      paidCount,
      heldKobo: held.reduce((sum, v) => sum + v.hostShareKobo, 0),
      settledKobo: flag.settledKobo,
      settledCount: flag.settledCount,
      askedAgainAt: flag.askedAgainAt,
      lookedAgainAt: flag.lookedAgainAt,
      askAgainBy: flag.status === FlagStatus.UPHELD && !flag.askedAgainAt && flag.decidedAt ? new Date(flag.decidedAt.getTime() + LOOK_AGAIN_DAYS * DAY) : null,
      answers: flag.answers.map((a) => ({ name: a.name, isYou: a.userId === userId, text: a.text, at: a.at })),
    };
  }

  /** The landlord or agent tells us what happened. On a home we kept down, that asks us to look again, once. */
  async answerFlag(user: Users, propertyId: string, text: string) {
    const host = await this.hostFor(propertyId);
    const shows = host.userId === user.id;
    if (!shows && !(await this.landlordOwns(user.id, propertyId))) throw new ForbiddenException('Not your home');
    const flag = await this.latestFlag(propertyId);
    if (!flag || flag.status === FlagStatus.CLEARED) throw new BadRequestException("We've finished looking into this home");
    if (flag.status === FlagStatus.UPHELD) {
      if (flag.askedAgainAt) throw new BadRequestException("You've already asked us to look again");
      if (Date.now() - flag.decidedAt!.getTime() > LOOK_AGAIN_DAYS * DAY) throw new BadRequestException(`You can ask us to look again within ${LOOK_AGAIN_DAYS} days`);
    }
    if (flag.answers.length >= MOST_ANSWERS) throw new BadRequestException("You've sent us a lot already. We'll call you to talk it through.");
    const answer: FlagAnswer = { userId: user.id, name: user.name || user.email, isAgent: shows && host.isAgent, text: text.trim(), at: new Date().toISOString() };
    // Added in the database, so two people writing at once both count.
    await this.flags
      .createQueryBuilder()
      .update()
      .set({ answers: () => `"answers" || :answer::jsonb`, ...(flag.status === FlagStatus.UPHELD && { askedAgainAt: new Date() }) })
      .where('id = :id', { id: flag.id })
      .setParameter('answer', JSON.stringify([answer]))
      .execute();
    return this.settingsView(user, propertyId);
  }

  /** An agent filling in a new home for its landlord, before anyone has seen it. */
  private isListing(userId: string, propertyId: string): Promise<boolean> {
    return this.settingsRepo.manager.existsBy(Property, { id: propertyId, listedById: userId, status: PropertyStatus.DRAFT, forLandlordSince: IsNull() });
  }

  /** The landlord picks the fee, once a week. An agent only picks it while listing the home. */
  async setFee(user: Users, propertyId: string, dto: UpdateViewingFeeDto) {
    if (user.role !== Role.ADMIN && !(await this.landlordOwns(user.id, propertyId)) && !(await this.isListing(user.id, propertyId)))
      throw new ForbiddenException('Only the landlord sets the inspection fee');
    if (!isFeeChoice(dto.feeKobo, await highestFeeFor(this.settingsRepo.manager, propertyId))) throw new BadRequestException('Pick one of the fees on the list');
    const s = await this.settings(propertyId);
    if (s.feeKobo === dto.feeKobo) return s;
    const seen = !(await this.settingsRepo.manager.existsBy(Property, { id: propertyId, status: PropertyStatus.DRAFT }));
    const next = nextFeeChange(s.feeChangedAt, new Date());
    if (next && seen && user.role !== Role.ADMIN)
      throw new BadRequestException(`You can change the fee again on ${next.toDateString()}`);
    s.feeKobo = dto.feeKobo;
    // Choosing it while the home is a draft doesn't start the week.
    if (seen) s.feeChangedAt = new Date();
    return this.settingsRepo.save(s);
  }

  /** Whoever shows the home sets the times. */
  async setSchedule(user: Users, propertyId: string, dto: UpdateViewingScheduleDto) {
    await this.assertHost(user, propertyId);
    if (dto.weeklyHours.some((h) => h.to <= h.from)) throw new BadRequestException('An end time is before its start time');
    const weekly = {
      weeklyHours: dto.weeklyHours,
      everyMinutes: dto.everyMinutes,
      perSlot: dto.perSlot,
      noticeHours: Math.max(12, dto.noticeHours),
      daysAhead: dto.daysAhead,
    };
    const s = await this.settings(propertyId);
    const why: Record<string, string> = { ...s.blockedWhy, ...dto.blockedWhy };
    const blockedDates = dto.blockedDates ?? [];
    Object.assign(s, weekly, {
      blockedDates,
      blockedWhy: Object.fromEntries(
        Object.entries(why).filter(([day, reason]) => blockedDates.includes(day) && (WHY_BLOCKED as readonly string[]).includes(reason)),
      ),
    });
    const saved = await this.settingsRepo.save(s);
    if (dto.everyHome) {
      for (const id of (await this.homesShownBy(user)).filter((x) => x !== propertyId))
        await this.settingsRepo.save(Object.assign(await this.settings(id), weekly));
    }
    for (const id of new Set(dto.cancel ?? [])) await this.hostCancel(user, id, 'The host changed when the home can be seen');
    return saved;
  }

  /** Every home this person shows tenants round. */
  private async homesShownBy(user: Users): Promise<string[]> {
    const landlord = await this.landlords.findOne({ where: { userId: user.id } });
    const own = landlord ? await this.properties.find({ where: { landlordId: landlord.id }, select: { id: true } }) : [];
    const ids = [...new Set([...own.map((p) => p.id), ...(await this.agents.homesOf(user.id))])];
    const hosts = await Promise.all(ids.map((id) => this.hostFor(id)));
    return ids.filter((_, i) => hosts[i].userId === user.id);
  }

  /** Blocks days at a home. Anyone booked on them is asked to pick a new time. */
  async blockDays(user: Users, propertyId: string, dto: BlockDaysDto) {
    await this.assertHost(user, propertyId);
    const today = new Date(Date.now() + LAGOS_OFFSET_MS).toISOString().slice(0, 10);
    const days = daysFrom(dto.from, dto.to).filter((d) => d >= today);
    if (!days.length) throw new BadRequestException('Pick days from today on');
    const s = await this.settings(propertyId);
    s.blockedDates = [...new Set([...s.blockedDates, ...days])].sort();
    if (dto.why) s.blockedWhy = { ...s.blockedWhy, ...Object.fromEntries(days.map((d) => [d, dto.why!])) };
    await this.settingsRepo.save(s);
    return { blocked: days.length, ...(await this.moveOff(user, propertyId, days)) };
  }

  async unblockDays(user: Users, propertyId: string, dto: BlockDaysDto) {
    await this.assertHost(user, propertyId);
    const days = new Set(daysFrom(dto.from, dto.to));
    const s = await this.settings(propertyId);
    s.blockedDates = s.blockedDates.filter((d) => !days.has(d));
    s.blockedWhy = Object.fromEntries(Object.entries(s.blockedWhy ?? {}).filter(([d]) => !days.has(d)));
    await this.settingsRepo.save(s);
    return { unblocked: days.size };
  }

  /** Suggests the closest free time for every inspection on these days, or cancels with a full refund when there is none. */
  private async moveOff(user: Users, propertyId: string, days: string[]) {
    const on = await this.viewings.find({
      where: { propertyId, startsAt: MoreThanOrEqual(new Date()), status: In([ViewingStatus.REQUESTED, ViewingStatus.CONFIRMED]) },
      relations: ['tenant', 'property'],
    });
    let asked = 0;
    let cancelled = 0;
    // Offer each tenant their own time while there are enough.
    const offered = new Set<number>();
    for (const v of on.filter((x) => days.includes(new Date(x.startsAt.getTime() + LAGOS_OFFSET_MS).toISOString().slice(0, 10)))) {
      const booking = await this.bookings.findOneBy({ id: v.bookingId });
      const free = booking ? await this.freeSlots(this.viewings.manager, booking, v) : [];
      const time = closestTo(v.startsAt, free.filter((t) => !offered.has(new Date(t).getTime()))) ?? closestTo(v.startsAt, free);
      if (!time) {
        await this.hostCancel(user, v.id, "The home can't be seen that day");
        cancelled++;
        continue;
      }
      const { affected } = await this.viewings.update(
        { id: v.id, status: v.status },
        { status: ViewingStatus.REQUESTED, confirmedAt: null, suggestedStartsAt: time, suggestionNote: null, suggestedAt: new Date() },
      );
      if (!affected) continue;
      offered.add(new Date(time).getTime());
      asked++;
      void this.news.newTimeSuggested(v.id);
      void this.notify(v.tenant.email, 'Pick a new time for your inspection', [
        `You can't see ${theHome(v.property)} on ${whenInLagos(v.startsAt)} any more. The closest free time is ${whenInLagos(time)}.`,
        "Open the inspection in your bookings to accept it or pick another time. You don't pay again.",
      ]);
    }
    return { asked, cancelled };
  }

  /** The approved request a tenant books a viewing under. */
  private async approvedBooking(tenantId: string, bookingId: string) {
    const booking = await this.bookings.findOne({ where: { id: bookingId } });
    if (!booking || booking.userId !== tenantId) throw new NotFoundException('Request not found');
    if (booking.status !== BookingStatus.CONFIRMED)
      throw new BadRequestException(
        booking.status === BookingStatus.EXPIRED
          ? { code: 'APPROVAL_ENDED', message: 'Your approval has ended' }
          : { code: 'NOT_APPROVED', message: 'You can book an inspection once your request to rent has been approved' },
      );
    if (booking.paymentWindowExpiresAt && booking.paymentWindowExpiresAt < new Date())
      throw new BadRequestException({ code: 'APPROVAL_ENDED', message: 'Your approval has ended' });
    const home = await this.properties.findOne({ where: { id: booking.propertyId }, relations: ['landlord', 'landlord.user'] });
    if (home?.landlord?.user?.banned || (await takenDownHomes(this.viewings.manager, [booking.propertyId])).size)
      throw new BadRequestException({ code: 'HOME_TAKEN_DOWN', message: "You can't book an inspection for this home right now. We're looking into it." });
    return booking;
  }

  /** Times the tenant can pick for this request. */
  async openTimes(user: Users, bookingId: string) {
    const booking = await this.approvedBooking(user.id, bookingId);
    const s = await this.settings(booking.propertyId);
    const host = await this.hostFor(booking.propertyId);
    // The host can't do the time they paid for, so they're picking another.
    const moving = await this.viewings.findOne({
      where: { bookingId, status: ViewingStatus.REQUESTED, suggestedStartsAt: Not(IsNull()) },
    });
    // A visit already booked can still move.
    const paused = !moving && (await this.missed.isPaused(host.userId));
    return {
      paused,
      feeKobo: moving?.feeKobo ?? s.feeKobo,
      approvedUntil: booking.paymentWindowExpiresAt,
      host: { name: host.name, isAgent: host.isAgent },
      ...(paused ? { slots: [], taken: [] } : await this.timesFor(this.viewings.manager, booking, moving)),
      away: paused ? [] : awayDays(s, new Date(), booking.paymentWindowExpiresAt),
      moving: moving && { viewingId: moving.id, startsAt: moving.startsAt },
    };
  }

  /**
   * Times still free for a request. When a booked inspection is moving, also
   * leaves out the time it's leaving and any the host is busy at another home.
   */
  private async freeSlots(m: EntityManager, booking: Booking, moving?: Viewing | null): Promise<Date[]> {
    return (await this.timesFor(m, booking, moving)).slots;
  }

  /** The host's times for a request: the free ones, and the ones someone else has. */
  private async timesFor(m: EntityManager, booking: Booking, moving?: Viewing | null): Promise<{ slots: Date[]; taken: Date[] }> {
    const { propertyId, paymentWindowExpiresAt: until } = booking;
    const s = await this.settings(propertyId, m.getRepository(ViewingSettings));
    const ahead = { startsAt: MoreThanOrEqual(new Date()) };
    const holds = await m.find(Viewing, {
      where: { propertyId, ...ahead, status: In(HOLDS_A_TIME) },
      select: { id: true, startsAt: true, bookingId: true, status: true },
    });
    // They can pick their own unpaid time again, such as after a card was declined.
    const booked = holds.filter((v) => v.bookingId !== booking.id || v.status !== ViewingStatus.AWAITING_PAYMENT);
    const counts = new Map<number, number>();
    for (const v of booked) counts.set(v.startsAt.getTime(), (counts.get(v.startsAt.getTime()) ?? 0) + 1);
    const now = new Date();
    const all = openSlots(s, now, until, new Map());
    const free = new Set(openSlots(s, now, until, counts).map((t) => t.getTime()));
    const split = () => ({ slots: all.filter((t) => free.has(t.getTime())), taken: all.filter((t) => !free.has(t.getTime())) });
    if (!moving) return split();
    const elsewhere = await m.find(Viewing, {
      where: { propertyId: Not(propertyId), hostUserId: moving.hostUserId, ...ahead, status: ViewingStatus.CONFIRMED },
      select: { id: true, startsAt: true },
    });
    for (const v of [moving, ...elsewhere]) free.delete(v.startsAt.getTime());
    return split();
  }

  /** Runs `take` while nobody else can take a time at this home, if `startsAt` is still free. */
  private takeTime<T>(booking: Booking, startsAt: Date, moving: Viewing | null, take: (m: EntityManager) => Promise<T>): Promise<T> {
    return this.viewings.manager.transaction(async (m) => {
      await m.query('SELECT pg_advisory_xact_lock(hashtext($1))', [booking.propertyId]);
      const free = await this.freeSlots(m, booking, moving);
      if (!free.some((t) => t.getTime() === startsAt.getTime()))
        throw new ConflictException('That time is no longer free. Pick another one.');
      return take(m);
    });
  }

  // ─── Booking and paying ──────────────────────────────────

  async book(user: Users, dto: BookViewingDto) {
    const booking = await this.approvedBooking(user.id, dto.bookingId);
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

    const host = await this.hostFor(booking.propertyId);
    if (await this.missed.isPaused(host.userId))
      throw new BadRequestException(`You can't book an inspection with ${host.name ?? 'this host'} right now`);
    const fee = (await this.settings(booking.propertyId)).feeKobo;
    const viewing = await this.takeTime(booking, startsAt, null, (m) =>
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
    void this.news.newInspectionRequest(viewing.id);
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
  private async sendRefund(id: string, transactionId: string, tell = true) {
    try {
      await this.paystack.refund(transactionId);
    } catch (err) {
      this.logger.error(`Viewing ${id} not refunded yet, the sweep will try again: ${err.message}`);
      return;
    }
    const now = new Date();
    await this.viewings.update({ id }, { paidAt: now, refundedAt: now, hostPayout: HostPayout.REFUNDED });
    this.logger.log(`Refunded viewing ${id}`);
    if (tell) void this.news.inspectionFeeBack(id);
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
    void this.notify(v.tenant.email, 'Your inspection is confirmed', [
      `Your inspection is on ${whenInLagos(v.startsAt)}. Give your 4-digit code at the gate. Don't pay anyone at the inspection.`,
    ]);
    return this.hostView(v);
  }

  /** Other times the host could show this home before the tenant's approval ends. */
  async timesToSuggest(user: Users, id: string) {
    const v = await this.hostViewing(user, id);
    const booking = await this.bookings.findOneByOrFail({ id: v.bookingId });
    return { slots: await this.freeSlots(this.viewings.manager, booking, v) };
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
    void this.notify(v.tenant.email, 'A new time for your inspection', [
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
    await this.earn(v);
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
    void this.notify(v.tenant.email, 'Did you see the home?', [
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
    await this.earn(v);
    void this.news.markedAsMissed(v.id);
    return this.hostView(v);
  }

  /** The host can't make it: the tenant always gets the fee back. */
  async hostCancel(user: Users, id: string, reason?: string) {
    const v = await this.hostViewing(user, id);
    if (![ViewingStatus.REQUESTED, ViewingStatus.CONFIRMED].includes(v.status))
      throw new BadRequestException('This inspection can no longer be cancelled');
    v.cancelledBy = 'host';
    await this.cancelAndRefund(v, reason || 'Cancelled by the host', true);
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
    await this.cancelAndRefund(v, 'Cancelled by the tenant', this.cancelsFree(v));
    return this.view(v);
  }

  /** 12 hours or more before, or whenever the host asked them to move. */
  private cancelsFree(v: Viewing, now = new Date()) {
    return !!v.suggestedStartsAt || tenantCancelRefunds(v.startsAt, now);
  }

  /** Taking the host's suggestion books it: the host has already said yes to it. */
  async acceptTime(user: Users, id: string, dto: PickTimeDto) {
    const v = await this.moveTo(user, id, dto, { status: ViewingStatus.CONFIRMED, confirmedAt: new Date() });
    void this.tellHost(v, 'Your new inspection time was accepted', `The tenant accepted ${whenInLagos(v.startsAt)} to see ${theHome(v.property)}. It's in your upcoming inspections.`);
    return this.view(v);
  }

  /** Another of the host's times instead. The host confirms it like any other request. */
  async pickAnotherTime(user: Users, id: string, dto: PickTimeDto) {
    const v = await this.moveTo(user, id, dto, {});
    void this.tellHost(v, 'A tenant picked another time', `The tenant asked for ${whenInLagos(v.startsAt)} to see ${theHome(v.property)} instead. Confirm it at least 12 hours before, or it closes and they get their fee back.`);
    return this.view(v);
  }

  private async moveTo(user: Users, id: string, dto: PickTimeDto, change: Partial<Pick<Viewing, 'status' | 'confirmedAt'>>) {
    const v = await this.tenantViewing(user, id);
    if (v.status !== ViewingStatus.REQUESTED || !v.suggestedStartsAt) throw new BadRequestException(JUST_CHANGED);
    const startsAt = new Date(dto.startsAt);
    if (change.status === ViewingStatus.CONFIRMED && startsAt.getTime() !== v.suggestedStartsAt.getTime()) throw new BadRequestException(JUST_CHANGED);
    if (!canBook(startsAt, new Date())) throw new BadRequestException('Pick a time at least 12 hours away');
    const booking = await this.approvedBooking(user.id, v.bookingId);
    const moved = { startsAt, ...NO_SUGGESTION, ...change };
    await this.takeTime(booking, startsAt, v, async (m) => {
      const { affected } = await m.update(Viewing, { id, status: ViewingStatus.REQUESTED, suggestedStartsAt: v.suggestedStartsAt! }, moved);
      if (!affected) throw new BadRequestException(JUST_CHANGED);
    });
    return Object.assign(v, moved);
  }

  private async tellHost(v: Viewing, subject: string, line: string) {
    const host = await this.viewings.manager.findOneBy(Users, { id: v.hostUserId });
    await this.notify(host?.email, subject, [line]);
  }

  /** "Did you see the home?" after the host marked it done without the code. */
  async tenantAnswer(user: Users, id: string, dto: TenantAnswerDto) {
    const v = await this.tenantViewing(user, id);
    if (v.status !== ViewingStatus.AWAITING_TENANT || !v.tenantAnswerBy || v.tenantAnswerBy < new Date())
      throw new BadRequestException('There is nothing to answer for this inspection');
    if (dto.sawHome) {
      await this.change(v, { status: ViewingStatus.DONE, tenantAnswerBy: null });
      await this.earn(v);
    } else {
      await this.closeAsMissedByHost(v);
    }
    return this.view(v);
  }

  /** Nobody came to show them round: the fee goes back straight away, and the host is asked. */
  async hostDidntCome(user: Users, id: string, note?: string) {
    const v = await this.tenantViewing(user, id);
    if (v.status !== ViewingStatus.CONFIRMED) throw new BadRequestException('Only a booked inspection can be marked as missed');
    if (!canSayHostMissed(v.startsAt, new Date())) throw new BadRequestException('You can tell us 30 minutes after the visit was due to start');
    await this.closeAsMissedByHost(v, note);
    return this.view(v);
  }

  private async closeAsMissedByHost(v: Viewing, note?: string) {
    // Not if the fee already came off a service fee they paid.
    const owed = !!v.paystackTransactionId && (await this.feeOwed(v));
    await this.change(v, { status: ViewingStatus.CANCELLED, cancelledAt: new Date(), cancelReason: HOST_DIDNT_COME, ...(owed && { paidAt: null }) });
    await this.missed.record(v, note);
    if (!owed) return;
    // If Paystack is down, the sweep tries again.
    await this.sendRefund(v.id, v.paystackTransactionId!);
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
    return this.view(v);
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
      await this.cancelForBooking(booking.id, 'tenant');
    }
    const host = await this.hostFor(v.propertyId);
    void this.notify(host.email, 'A tenant decided not to go ahead', [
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
          ...this.view(v, { withCode: true }),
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
      } = this.view(v);
      return { ...shown, onHold: checking.some((f) => f.propertyId === v.propertyId) };
    });
  }

  private async hostView(v: Viewing) {
    return (await this.forHost([v]))[0];
  }

  private view(v: Viewing, opts: { withCode?: boolean } = {}) {
    const { checkinCode, tenant, property, booking, ...rest } = v;
    return {
      ...rest,
      checkin: checkinWindow(v.startsAt, new Date()),
      ...(opts.withCode && { checkinCode }),
      ...(booking && { payBy: booking.status === BookingStatus.CONFIRMED ? booking.paymentWindowExpiresAt : null }),
      tenant: tenant ? { id: tenant.id, name: tenant.name, image: tenant.image || null } : undefined,
      property: property ? { id: property.id, label: homeLabel(property), status: property.status } : undefined,
    };
  }

  // ─── Money ───────────────────────────────────────────────

  /** The visit happened: the host's 90% is earned, or held if the home is flagged. */
  private async earn(v: Viewing) {
    // A fee already sent back (a confirmed extra-charge report) isn't earned.
    if (!(v.feeKobo > 0) || v.refundedAt) return;
    const hostPayout = (await this.openFlag(v.propertyId)) ? HostPayout.HELD : HostPayout.DUE;
    const { affected } = await this.viewings.update(
      { id: v.id, status: v.status, refundedAt: IsNull(), hostPayout: In([HostPayout.NONE, HostPayout.PENDING, HostPayout.HELD]) },
      { hostPayout },
    );
    if (affected) v.hostPayout = hostPayout;
  }

  /**
   * They paid the fee and haven't had it back, or had it taken off a rent
   * payment that stands. Every refund of a fee asks this first.
   */
  private async feeOwed(v: Viewing): Promise<boolean> {
    if (!v.paidAt || v.refundedAt) return false;
    if (!v.creditUsedByPaymentId) return true;
    const rent = await this.payments.findOne({ where: { id: v.creditUsedByPaymentId } });
    // The rent they paid went back less this fee, so they're still out by it, unless TuCasa kept its service fee.
    if (!rent || ![PaymentStatus.REVERSED, PaymentStatus.REQUIRES_REVIEW].includes(rent.status)) return false;
    return !(await this.payments.manager.exists(Refund, { where: { paymentId: rent.id, forCaution: false, serviceFeeKeptKobo: MoreThan(0) } }));
  }

  /** Closed first, so only one caller sends the fee back. If Paystack is down, the sweep tries again. */
  private async cancelAndRefund(v: Viewing, reason: string, refund: boolean) {
    const owed = refund && (await this.feeOwed(v));
    const now = new Date();
    const send = owed && !!v.paystackTransactionId;
    const to = {
      status: ViewingStatus.CANCELLED,
      cancelledAt: now,
      cancelReason: reason,
      cancelledBy: v.cancelledBy ?? null,
      ...(send ? { paidAt: null } : owed && { refundedAt: now, hostPayout: HostPayout.REFUNDED }),
    };
    const { affected } = await this.viewings.update({ id: v.id, status: v.status, creditUsedByPaymentId: v.creditUsedByPaymentId ?? IsNull() }, to);
    if (!affected) throw new ConflictException(JUST_CHANGED);
    Object.assign(v, to);
    if (!send) return;
    await this.sendRefund(v.id, v.paystackTransactionId!, false);
    const { paidAt, refundedAt, hostPayout } = await this.viewings.findOneOrFail({ where: { id: v.id } });
    Object.assign(v, { paidAt, refundedAt, hostPayout });
  }

  /**
   * The request ended before anyone paid rent, so its open viewings close.
   * If the landlord's side ended it the tenant gets the whole fee back; if
   * the tenant did, the usual rule applies: only 12 hours or more before,
   * and not if the fee already came off a service fee they paid.
   */
  async cancelForBooking(bookingId: string, endedBy: 'landlord' | 'tenant') {
    const now = new Date();
    if (endedBy === 'landlord') await this.closeAll({ bookingId }, 'The landlord decided not to go ahead', () => true, 'host');
    else await this.closeAll({ bookingId }, 'Cancelled by the tenant', (v) => this.cancelsFree(v, now), 'tenant');
  }

  /** They're suspended: nothing they booked or host goes ahead, and every tenant gets their fee back. */
  async cancelForPerson(userId: string) {
    await this.closeAll({ tenantId: userId }, 'The account was suspended', () => true);
    await this.closeAll({ hostUserId: userId }, 'TuCasa cancelled this inspection', () => true);
  }

  /**
   * Closes open viewings, then refunds the ones that are owed. One refund
   * failing doesn't stop the others; the sweep tries it again.
   */
  private async closeAll(
    where: FindOptionsWhere<Viewing>,
    reason: string,
    refundDue: (v: Viewing) => boolean,
    cancelledBy: 'tenant' | 'host' | null = null,
  ) {
    const open = { status: In([ViewingStatus.REQUESTED, ViewingStatus.CONFIRMED, ViewingStatus.AWAITING_PAYMENT]) };
    // Twice, so a viewing that was being paid for or confirmed at this moment is caught.
    for (let pass = 0; pass < 2; pass++) {
      for (const v of await this.viewings.find({ where: { ...where, ...open } })) {
        const owed = refundDue(v) && !!v.paystackTransactionId && (await this.feeOwed(v));
        const { affected } = await this.viewings.update(
          { id: v.id, status: v.status, creditUsedByPaymentId: v.creditUsedByPaymentId ?? IsNull() },
          {
            status: ViewingStatus.CANCELLED,
            cancelledAt: new Date(),
            cancelReason: reason,
            cancelledBy,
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
   * 30 days before, up to the highest inspection fee where the home is, and half the service fee.
   */
  async creditFor(tenantId: string, serviceFeeKobo: number, propertyId?: string) {
    const paid = await this.viewings.find({
      where: {
        tenantId,
        paidAt: MoreThanOrEqual(new Date(Date.now() - CREDIT_DAYS * DAY)),
      },
      select: { id: true, feeKobo: true, refundedAt: true, creditUsedByPaymentId: true },
    });
    const usable = paid.filter((v) => !v.refundedAt && !v.creditUsedByPaymentId && v.feeKobo > 0);
    const most = propertyId ? (await highestFeeFor(this.settingsRepo.manager, propertyId)) * 100 : MAX_FEE_KOBO;
    return { creditKobo: viewingCredit(usable.map((v) => v.feeKobo), serviceFeeKobo, most), viewingIds: usable.map((v) => v.id) };
  }

  /** For the payment screen: what the tenant paid for viewings that can still come off. */
  async creditSummary(tenantId: string, propertyId?: string) {
    const { viewingIds } = await this.creditFor(tenantId, Number.MAX_SAFE_INTEGER);
    const rows = viewingIds.length ? await this.viewings.find({ where: { id: In(viewingIds) } }) : [];
    return { paidKobo: rows.reduce((a, v) => a + v.feeKobo, 0), maxKobo: propertyId ? (await highestFeeFor(this.settingsRepo.manager, propertyId)) * 100 : MAX_FEE_KOBO, days: CREDIT_DAYS };
  }

  /** Notes which payment these fees come off. The newest one to ask has them; spendCredit checks again when it's paid. */
  async holdCredit(em: EntityManager, credit: { creditKobo: number; viewingIds: string[] }, paymentId: string) {
    if (!credit.creditKobo) return;
    const { affected } = await em.update(
      Viewing,
      { id: In(credit.viewingIds), paidAt: Not(IsNull()), refundedAt: IsNull(), creditUsedByPaymentId: IsNull() },
      { creditHeldByPaymentId: paymentId },
    );
    if (affected !== credit.viewingIds.length) throw new ConflictException('What you pay has just changed. Try again.');
  }

  /**
   * The rent went through, so the fees taken off it are used up. False if they
   * no longer cover what came off: one was refunded, or went on another home.
   */
  async spendCredit(em: EntityManager, payment: Pick<Payment, 'id' | 'creditKobo'>): Promise<boolean> {
    if (!payment.creditKobo) return true;
    const held = await em.find(Viewing, {
      where: { creditHeldByPaymentId: payment.id, paidAt: Not(IsNull()), refundedAt: IsNull(), creditUsedByPaymentId: IsNull() },
      lock: { mode: 'pessimistic_write' },
    });
    if (held.reduce((t, v) => t + v.feeKobo, 0) < payment.creditKobo) return false;
    await em.update(Viewing, { id: In(held.map((v) => v.id)) }, { creditUsedByPaymentId: payment.id });
    return true;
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
  async raiseFlag(propertyId: string, reason: FlagReason, viewingId: string | null) {
    if (await this.openFlag(propertyId)) return;
    const flag = await this.flags.save(this.flags.create({ propertyId, reason, viewingId }));
    await this.viewings.update({ propertyId, hostPayout: HostPayout.DUE }, { hostPayout: HostPayout.HELD });
    const why =
      reason === FlagReason.EXTRA_CHARGE
        ? 'A tenant reported being asked for money at an inspection.'
        : 'This home has had 8 or more paid inspections in 30 days without being rented.';
    void this.tellOwners(propertyId, 'A home on your account has been flagged', [
      why,
      'Inspection payouts for this home are on hold while TuCasa looks into it. The home stays live.',
    ]);
    void this.tellStaffOfFlag(propertyId, flag.id, why);
  }

  private async tellStaffOfFlag(propertyId: string, flagId: string, why: string) {
    const home = await this.properties.findOne({ where: { id: propertyId } }).catch(() => null);
    if (home) await tellLeads(this.flags.manager, this.mail, home.zoneId, `Flag raised: ${theHome(home)}`, [why, 'Give it to someone in your zone.'], `/flagged/${flagId}`, 'staff_flag');
  }

  /** Emails the landlord, and the agent if the home has one. */
  async tellOwners(propertyId: string, subject: string, lines: string[]) {
    const property = await this.properties.findOne({ where: { id: propertyId }, relations: ['landlord', 'landlord.user'] });
    const agent = await this.agents.agentLookingAfter(propertyId);
    await this.notify(property?.landlord?.user?.email, subject, lines);
    await this.notify(agent?.email, subject, lines);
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
  /** Staff take a home down themselves, whether or not it was already flagged. */
  async takeDown(admin: Users, propertyId: string, note: string): Promise<void> {
    const latest = await this.latestFlag(propertyId);
    if (latest?.status === FlagStatus.UNDER_REVIEW || latest?.status === FlagStatus.UPHELD) return;
    const open = latest?.status === FlagStatus.OPEN ? latest : await this.flags.save(this.flags.create({ propertyId, reason: FlagReason.NOT_AS_LISTED, status: FlagStatus.OPEN }));
    await this.adminDecide(admin, open.id, { action: 'take_down', note });
  }

  /** Nobody travels to a home we've taken down: visits still to come close, and paid ones are refunded. */
  private async closeBooked(propertyId: string) {
    const ahead = { propertyId, startsAt: MoreThanOrEqual(new Date()) };
    const expecting = await this.viewings.find({ where: { ...ahead, status: In([ViewingStatus.REQUESTED, ViewingStatus.CONFIRMED]) }, select: { id: true } });
    await this.closeAll(ahead, 'TuCasa took this home down', () => true);
    for (const v of expecting) void this.news.inspectionCancelledByTuCasa(v.id);
  }

  private async giveHeldFeesBack(flag: PropertyFlag) {
    const held = await this.viewings.find({ where: { propertyId: flag.propertyId, hostPayout: HostPayout.HELD } });
    for (const v of held) {
      const owed = await this.feeOwed(v);
      // Marked first, so the same fee can't go back twice.
      const { affected } = await this.viewings.update(
        { id: v.id, hostPayout: HostPayout.HELD, creditUsedByPaymentId: v.creditUsedByPaymentId ?? IsNull() },
        owed ? { hostPayout: HostPayout.REFUNDED, refundedAt: new Date() } : { hostPayout: HostPayout.NONE },
      );
      if (!affected || !owed) continue;
      if (v.paystackTransactionId)
        await this.paystack.refund(v.paystackTransactionId).catch(async (err) => {
          await this.viewings.update({ id: v.id }, { hostPayout: HostPayout.HELD, refundedAt: null });
          throw err;
        });
      void this.news.inspectionFeeBack(v.id);
      flag.settledCount += 1;
      flag.settledKobo += v.feeKobo;
    }
  }

  /** The home is being removed from TuCasa: upcoming inspections close and tenants get held fees back. */
  async closeForGood(admin: Users, propertyId: string, note: string): Promise<void> {
    await this.closeAll({ propertyId }, 'This home is no longer on TuCasa', () => true, 'host');
    const latest = await this.latestFlag(propertyId);
    const flag = latest && latest.status !== FlagStatus.CLEARED ? latest : this.flags.create({ propertyId, reason: FlagReason.NOT_AS_LISTED, settledCount: 0, settledKobo: 0 });
    await this.giveHeldFeesBack(flag);
    await this.flags.save(Object.assign(flag, { status: FlagStatus.UPHELD, adminNote: note, decidedBy: admin.id, decidedAt: new Date() }));
  }

  async adminDecide(admin: Users, flagId: string, dto: AdminFlagDecisionDto) {
    const flag = await this.flags.findOne({ where: { id: flagId }, relations: ['property'] });
    if (!flag) throw new NotFoundException('Flag not found');
    const property = flag.property;
    if (flag.status === FlagStatus.CLEARED) throw new BadRequestException('This one is already decided');
    if (flag.status === FlagStatus.UPHELD) return this.lookAgain(flag, dto);
    if (dto.action !== 'take_down' && (await this.flags.manager.existsBy(ChargeReport, { propertyId: property.id, status: ReportStatus.OPEN })))
      throw new BadRequestException('Decide on the reports from tenants first');
    // Someone living there keeps their home, whatever happens to the listing.
    const list = (status: PropertyStatus) => {
      if (property.status !== PropertyStatus.RENTED) property.status = status;
    };
    flag.adminNote = dto.note ?? flag.adminNote;
    if (dto.action === 'take_down') {
      if (flag.status !== FlagStatus.OPEN) throw new BadRequestException('Only open flags can be taken down');
      flag.status = FlagStatus.UNDER_REVIEW;
      flag.decideBy = addWorkingDays(new Date(), 5);
      list(PropertyStatus.INACTIVE);
      await this.closeBooked(property.id);
    } else if (dto.action === 'restore') {
      // Only a home we took down goes back up; a landlord may have hidden it themselves.
      if (flag.status === FlagStatus.UNDER_REVIEW) {
        list(PropertyStatus.PUBLISHED);
        // Staff put it back up, so an older decision to keep it down is over too.
        await this.flags.update({ propertyId: property.id, status: FlagStatus.UPHELD }, { status: FlagStatus.CLEARED });
      }
      flag.status = FlagStatus.CLEARED;
      // A missed visit staff are still looking into stays on hold.
      const settled = { propertyId: property.id, hostPayout: HostPayout.HELD };
      const free = await this.viewings.find({ where: [{ ...settled, disputedAt: IsNull() }, { ...settled, disputeClosedAt: Not(IsNull()) }], select: { id: true, hostShareKobo: true } });
      if (free.length) await this.viewings.update({ id: In(free.map((v) => v.id)) }, { hostPayout: HostPayout.DUE });
      flag.settledCount = free.length;
      flag.settledKobo = free.reduce((sum, v) => sum + v.hostShareKobo, 0);
    } else {
      flag.status = FlagStatus.UPHELD;
      list(PropertyStatus.INACTIVE);
      await this.giveHeldFeesBack(flag);
    }
    if (dto.action !== 'take_down') {
      flag.decidedAt = new Date();
      flag.decidedBy = admin.id;
    }
    await this.properties.save(property);
    const saved = await this.flags.save(flag);
    const home = homeLabel(property);
    const said = dto.message?.trim() ? [dto.message.trim()] : [];
    if (dto.action === 'take_down')
      void this.tellOwners(property.id, `We've taken ${home} down for review`, [
        "Tenants can't find or book it while we look into it, and its payouts stay on hold. Your other homes aren't affected.",
        'Inspections still to come are cancelled, and tenants get their fees back.',
        ...said,
        "Tell us your side on the home's page. We decide within 5 working days.",
      ]);
    else if (dto.action === 'restore')
      void this.tellOwners(property.id, `We've finished looking into ${home}`, ["We found nothing wrong. Any payouts that were on hold are on their way.", ...said]);
    else
      void this.tellOwners(property.id, `${home} stays down`, [
        'We confirmed that something was wrong with its inspections, so tenants got their inspection fees back.',
        ...said,
        `If you think we got this wrong, ask us to look again within ${LOOK_AGAIN_DAYS} days on the home's page.`,
      ]);
    return saved;
  }

  /** The second look its landlord or agent asked for: back live, or down for good. The refunds stand either way. */
  private async lookAgain(flag: PropertyFlag, dto: AdminFlagDecisionDto) {
    if (!flag.askedAgainAt || flag.lookedAgainAt || dto.action === 'take_down') throw new BadRequestException('This one is already decided');
    const { property } = flag;
    const home = homeLabel(property);
    flag.lookedAgainAt = new Date();
    flag.adminNote = dto.note ?? flag.adminNote;
    if (dto.action === 'restore') {
      flag.status = FlagStatus.CLEARED;
      flag.decidedAt = new Date();
      flag.settledKobo = flag.settledCount = 0;
    }
    const saved = await this.flags.save(flag);
    // Something else may still be keeping it down.
    const stillDown = dto.action === 'restore' && (await takenDownHomes(this.flags.manager, [property.id])).size > 0;
    if (dto.action === 'restore' && !stillDown && property.status === PropertyStatus.INACTIVE) await this.properties.update({ id: property.id }, { status: PropertyStatus.PUBLISHED });
    if (stillDown) void this.tellOwners(property.id, `We've looked at ${home} again`, ['We agree with you about this one, but the home stays down while we look into something else.']);
    else if (dto.action === 'restore') void this.tellOwners(property.id, `${home} is live again`, ["We looked again and agree with you. Tenants can find and book it."]);
    else void this.tellOwners(property.id, `${home} stays down`, ["We looked again and our decision hasn't changed."]);
    return saved;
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
      ...this.view(v),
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
      if (refund) await this.cancelAndRefund(v, "The visit didn't happen", true);
      else await this.earn(v);
    } catch (err) {
      await this.viewings.update({ id }, { disputeClosedAt: null });
      throw err;
    }
    if (refund) await this.missed.recordDecided(v, admin.id);
    void this.news.missedVisitDecided(id);
    return this.view(v);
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
    await this.retryRefunds();
    const stale = await this.viewings.find({ where: { status: ViewingStatus.REQUESTED } });
    // After the host suggests another time, that's the one that counts.
    for (const v of stale.filter((x) => !canBook(x.suggestedStartsAt ?? x.startsAt, now))) {
      try {
        await this.cancelAndRefund(v, v.suggestedStartsAt ? 'No new time agreed' : 'Not confirmed in time', true);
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
      await this.earn(v);
    }
    const missed = await this.missed.settleUnanswered(now);
    return { released, closed: stale.length, settled: waiting.length, missed };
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
