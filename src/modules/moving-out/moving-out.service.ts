import { BadRequestException, ConflictException, ForbiddenException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, In, IsNull, Not, Repository } from 'typeorm';
import { Role, Users } from '@database/entities';
import { Booking, BookingStatus } from '@entities/booking/booking.entity';
import { MoveOut, type MoveOutOutcome } from '@entities/moving-out/move-out.entity';
import { Refund, RefundStatus } from '@entities/payments';
import { Property } from '@entities/property/property.entity';
import { Renewal } from '@entities/renewal/renewal.entity';
import type { DecideDto, HomeCheckDto, KeepDto, LeavingDto, ReplyDto, SayWhyDto } from '@/common/dto/move-out.dto';
import type { UploadedDocument } from '@/common/utils/file-type';
import { AgentsService } from '@/modules/agents/agents.service';
import { HomePeopleService, homeView, roleAt, type HomePeople, type HomeRole } from '@/modules/agents/home-people.service';
import { BookingsService } from '@/modules/booking/booking.service';
import { dayOf, daysBetween, stayOf, todayInLagos } from '@/modules/booking/tenancy';
import { PrivatePhotosService, type PrivatePhoto } from '@/modules/minio/private-photos.service';
import { cautionHeldKobo, stayBookingIds } from '@/modules/payments/caution-held';
import { CautionService } from '@/modules/refunds/caution.service';
import { MoveOutNoticesService, type MoveOutEvent } from './move-out-notices.service';
import { agentCheckBy, canCheck, checkBy, decideBy, disagreeBy, moveOutStage, refundArrivesBy, reminderDue, replyBy, whatIsDue, type MoveOutStage } from './move-out-rules';

export const MAX_MOVE_OUT_PHOTOS = 5;

const kobo = (naira: number) => naira * 100;
const orNull = (n: string | number | null) => (n === null ? null : Number(n));

interface Found {
  booking: Booking;
  people: HomePeople;
  viewer: HomeRole;
  /** Not saved yet when the landlord didn't renew and nobody has done anything. */
  move: MoveOut | null;
}

/**
 * A tenant leaving a home. They say when, the landlord or their agent checks
 * how it was left, and TuCasa gives back the caution fee it holds. If the two
 * sides don't agree, Support decides about the part in dispute.
 */
@Injectable()
export class MovingOutService {
  private readonly logger = new Logger(MovingOutService.name);

  constructor(
    @InjectRepository(MoveOut) private readonly moves: Repository<MoveOut>,
    @InjectRepository(Booking) private readonly bookings: Repository<Booking>,
    private readonly ds: DataSource,
    private readonly people: HomePeopleService,
    private readonly agents: AgentsService,
    private readonly stays: BookingsService,
    private readonly caution: CautionService,
    private readonly photos: PrivatePhotosService,
    private readonly notices: MoveOutNoticesService,
  ) {}

  // ─── Looking ─────────────────────────────────────────────

  /** Every move the user is part of: their own, or in homes they own or look after. */
  async list(user: Users) {
    const rows = await this.movesOf(user);
    const now = new Date();
    return Promise.all(
      rows.map(async (m) => {
        const { tenant, landlord } = await this.people.at(m.booking!.propertyId, m.booking!.user);
        return { ...this.summary(m, now), home: homeView(m.booking!.property), tenantName: tenant.name, landlordName: landlord.name };
      }),
    );
  }

  /** For staff: caution fees the two sides don't agree on. */
  async disputes(zones: string[] | null = null) {
    const rows = await this.moves.find({ where: { disputedAt: Not(IsNull()), ...(zones && { booking: { property: { zoneId: In(zones) } } }) }, relations: ['booking', 'booking.property', 'booking.user'], order: { disputedAt: 'ASC' } });
    const now = new Date();
    return Promise.all(
      rows.map(async (m) => {
        const { tenant, landlord } = await this.people.at(m.booking!.propertyId, m.booking!.user);
        return {
          ...this.summary(m, now),
          home: homeView(m.booking!.property),
          tenantName: tenant.name,
          landlordName: landlord.name,
          heldKobo: orNull(m.heldKobo),
          keepKobo: orNull(m.keepKobo),
          disputedAt: m.disputedAt,
          decideBy: decideBy(m.disputedAt!),
          decidedAt: m.decidedAt,
          decidedKeepKobo: orNull(m.decidedKeepKobo),
        };
      }),
    );
  }

  async open(user: Users, bookingId: string) {
    const { booking, people, viewer, move: m } = await this.load(user, bookingId);
    const now = new Date();
    const staff = viewer === 'staff';
    const host = viewer !== 'tenant';
    const stay = stayOf(booking);
    const [held, renewed, refunds] = await Promise.all([
      cautionHeldKobo(this.ds.manager, bookingId),
      this.bookings.exists({ where: { renewedFromId: bookingId, status: BookingStatus.COMPLETED } }),
      this.refundsOf(bookingId),
    ]);
    const person = (x: HomePeople['tenant']) => ({ id: x.id, name: x.name, firstName: x.firstName, phone: staff ? x.phone : null });
    const lastDay = m ? dayOf(m.lastDay) : stay.to;
    return {
      bookingId,
      viewer,
      home: homeView(booking.property),
      stage: moveOutStage(m, now),
      outcome: m?.outcome ?? null,
      closedAt: m?.closedAt ?? null,
      /** They paid for the next year, so nobody is leaving. */
      renewed,
      ended: booking.status !== BookingStatus.COMPLETED,
      yearStarts: stay.from,
      yearEnds: stay.to,
      lastDay,
      noticeAt: m?.noticeAt ?? null,
      why: m?.why ?? null,
      canCheck: canCheck({ lastDay }, now),
      checkBy: checkBy(lastDay),
      agentCheckBy: agentCheckBy(lastDay),
      /** What TuCasa held when it was checked, or holds now. */
      heldKobo: orNull(m?.heldKobo ?? null) ?? held,
      tenant: person(people.tenant),
      landlord: person(people.landlord),
      agent: people.agent && person(people.agent),
      agentChecks: !!m?.agentUserId,
      agentReport: host && m?.agentReportedAt ? { at: m.agentReportedAt, found: m.agentFound, costKobo: orNull(m.agentCostKobo), photos: await this.photos.links(m.photos) } : null,
      check: m?.checkedAt
        ? {
            at: m.checkedAt,
            byAgent: !!m.agentUserId,
            damage: m.damage,
            photos: m.damage ? await this.photos.links(m.photos) : [],
            keepKobo: Number(m.keepKobo ?? 0),
          }
        : null,
      disagreeBy: m?.disagreeBy ?? null,
      dispute: m?.disputedAt
        ? { at: m.disputedAt, text: m.disputeText, photos: await this.photos.links(m.disputePhotos), replyBy: replyBy(m.disputedAt), decideBy: decideBy(m.disputedAt) }
        : null,
      // Each side writes to Support, not to each other.
      landlordReply:
        m?.landlordReplyAt && (viewer === 'landlord' || staff)
          ? { at: m.landlordReplyAt, text: m.landlordReply, photos: await this.photos.links(m.landlordReplyPhotos) }
          : null,
      agentReply: m?.agentReplyAt && host ? { at: m.agentReplyAt, text: m.agentReply, photos: await this.photos.links(m.agentReplyPhotos) } : null,
      decision: m?.decidedAt ? { at: m.decidedAt, keepKobo: Number(m.decidedKeepKobo), why: m.decidedWhy } : null,
      refunds,
      history: staff ? await this.historyOf(people.tenant.id, m?.id ?? null) : null,
    };
  }

  // ─── The tenant ──────────────────────────────────────────

  async leave(user: Users, bookingId: string, dto: LeavingDto) {
    const { booking } = await this.asTenant(user, bookingId);
    if (booking.status !== BookingStatus.COMPLETED) throw new ConflictException('This stay has ended');
    const { from, to } = stayOf(booking);
    const today = todayInLagos();
    if (dto.lastDay < today || dto.lastDay < from) throw new BadRequestException('Pick today or a day after it');
    if (dto.lastDay > to) throw new BadRequestException('Pick a day before your year ends');
    const id = await this.ds.transaction(async (tx) => {
      const renewal = await this.renewalIn(tx, bookingId);
      if (renewal.status === 'renewed') throw new ConflictException("You've already paid for another year here");
      const m = await this.lockIn(tx, booking);
      if (m.noticeAt) throw new ConflictException("You've already told them you're moving out");
      if (m.status !== 'open') throw new ConflictException('Your home has already been checked');
      Object.assign(m, { noticeAt: new Date(), lastDay: dto.lastDay, why: dto.why || null });
      await tx.save(m);
      if (renewal.status !== 'not_renewed') await tx.update(Renewal, renewal.id, { status: 'leaving', leavingAt: new Date() });
      return m.id;
    });
    void this.notices.happened(id, 'notice');
    return this.open(user, bookingId);
  }

  /** Fine with what the landlord keeps. */
  async accept(user: Users, bookingId: string) {
    await this.asTenant(user, bookingId);
    await this.settle(bookingId, (m) => {
      if (moveOutStage(m, new Date()) !== 'sent') throw new ConflictException('There is nothing to accept');
      return 'accepted';
    });
    return this.open(user, bookingId);
  }

  async disagree(user: Users, bookingId: string, dto: SayWhyDto, files: UploadedDocument[] = []) {
    const { booking } = await this.asTenant(user, bookingId);
    const saved = await this.photos.keep(this.folder(booking), files);
    await this.change(booking, saved, 'disputed', async (tx, m, now) => {
      if (m.status !== 'sent') throw new ConflictException('There is nothing to disagree with');
      if (now > m.disagreeBy!) throw new ConflictException('The time to disagree has passed');
      Object.assign(m, { status: 'disputed', disputedAt: now, disputeText: dto.text, disputePhotos: saved });
      // Nobody disputes the rest, so it goes back now.
      return this.giveBackIn(tx, m, Number(m.heldKobo) - Number(m.keepKobo), user.id, 'The part of the caution fee nobody disputes');
    });
    return this.open(user, bookingId);
  }

  // ─── The landlord ────────────────────────────────────────

  async askAgent(user: Users, bookingId: string) {
    const { booking, people } = await this.asLandlord(user, bookingId);
    if (!people.agent) throw new ConflictException('This home has no agent');
    await this.change(booking, [], 'agent_asked', async (_tx, m, now) => {
      this.mustBeOpen(m);
      if (m.agentUserId) throw new ConflictException("You've already asked them");
      if (now > agentCheckBy(m.lastDay)) throw new ConflictException('It is too late to ask. Check the home yourself.');
      m.agentUserId = people.agent!.id;
    });
    return this.open(user, bookingId);
  }

  /** The landlord does it after all. */
  async doItMyself(user: Users, bookingId: string) {
    const { booking } = await this.asLandlord(user, bookingId);
    await this.change(booking, [], 'agent_not_needed', async (_tx, m) => {
      this.mustBeOpen(m);
      if (!m.agentUserId || m.agentReportedAt) throw new ConflictException('The agent has already checked it');
      m.agentUserId = null;
    });
    return this.open(user, bookingId);
  }

  /** The landlord's own check, or the agent's when they were asked. */
  async check(user: Users, bookingId: string, dto: HomeCheckDto, files: UploadedDocument[] = []) {
    const found = await this.load(user, bookingId);
    const { booking, viewer } = found;
    if (viewer !== 'landlord' && viewer !== 'agent') throw new NotFoundException('Booking not found');
    this.mustBeLeaving(found);
    const damaged = dto.found === 'damage';
    if (damaged && !files.length) throw new BadRequestException('Add at least one photo');
    const saved = damaged ? await this.photos.keep(this.folder(booking), files) : [];
    const byAgent = viewer === 'agent';
    await this.change(booking, saved, damaged ? (byAgent ? 'agent_found' : 'sent') : 'closed', async (tx, m, now) => {
      this.mustBeOpen(m);
      if (byAgent !== !!m.agentUserId) throw new ForbiddenException(byAgent ? 'The landlord checks this home' : "You've asked your agent to check it");
      if (byAgent && m.agentUserId !== user.id) throw new ForbiddenException('Another agent was asked to check this home');
      if (m.agentReportedAt) throw new ConflictException('The home has already been checked');
      if (!canCheck(m, now)) throw new ConflictException("You can check it from the tenant's last day");
      const held = await cautionHeldKobo(tx, bookingId);
      if (byAgent && damaged) {
        Object.assign(m, { agentReportedAt: now, agentFound: dto.damage, agentCostKobo: String(kobo(dto.amount!)), photos: saved });
        return;
      }
      return this.checkedIn(tx, m, user.id, held, damaged ? { damage: dto.damage!, keepKobo: kobo(dto.amount!), photos: saved } : null, 'fine');
    });
    return this.open(user, bookingId);
  }

  /** After the agent found damage: what the landlord keeps, or nothing. */
  async keep(user: Users, bookingId: string, dto: KeepDto) {
    const { booking } = await this.asLandlord(user, bookingId);
    await this.change(booking, [], dto.amount ? 'sent' : 'closed', async (tx, m) => {
      this.mustBeOpen(m);
      if (!m.agentReportedAt) throw new ConflictException("The agent hasn't checked it yet");
      const held = await cautionHeldKobo(tx, bookingId);
      return this.checkedIn(tx, m, user.id, held, dto.amount ? { damage: m.agentFound!, keepKobo: kobo(dto.amount), photos: m.photos } : null, 'given_back');
    });
    return this.open(user, bookingId);
  }

  /** What the landlord, or the agent who looked, wants Support to know. */
  async reply(user: Users, bookingId: string, dto: ReplyDto, files: UploadedDocument[] = []) {
    const { booking, viewer } = await this.load(user, bookingId);
    if (viewer !== 'landlord' && viewer !== 'agent') throw new NotFoundException('Booking not found');
    if (!dto.text && !files.length) throw new BadRequestException('Write something or add a photo');
    const saved = await this.photos.keep(this.folder(booking), files);
    await this.change(booking, saved, 'replied', async (_tx, m, now) => {
      if (m.status !== 'disputed') throw new ConflictException('Support has already decided');
      if (now > replyBy(m.disputedAt!)) throw new ConflictException('The time to add something has passed');
      const text = dto.text || null;
      if (viewer === 'landlord') {
        if (m.landlordReplyAt) throw new ConflictException("You've already replied");
        Object.assign(m, { landlordReplyAt: now, landlordReply: text, landlordReplyPhotos: saved });
      } else {
        if (m.agentUserId !== user.id) throw new ForbiddenException("You didn't check this home");
        if (m.agentReplyAt) throw new ConflictException("You've already replied");
        Object.assign(m, { agentReplyAt: now, agentReply: text, agentReplyPhotos: saved });
      }
    });
    return this.open(user, bookingId);
  }

  /** They've left and the home was checked: it goes back on TuCasa before the year is over. */
  async listAgain(user: Users, bookingId: string) {
    const { booking, move } = await this.asLandlord(user, bookingId);
    if (!move || move.status === 'open') throw new ConflictException('Check the home first');
    if (todayInLagos() <= dayOf(move.lastDay)) throw new ConflictException("You can list it again after the tenant's last day");
    await this.stays.endStay(booking, `The tenant moved out on ${dayOf(move.lastDay)}.`);
    return this.open(user, bookingId);
  }

  // ─── Support ─────────────────────────────────────────────

  async decide(admin: Users, bookingId: string, dto: DecideDto) {
    await this.settle(bookingId, (m) => {
      if (m.status !== 'disputed') throw new ConflictException('This has already been decided');
      if (kobo(dto.landlordKeeps) > Number(m.keepKobo)) throw new BadRequestException('The landlord can only keep up to what they asked for');
      Object.assign(m, { decidedAt: new Date(), decidedById: admin.id, decidedKeepKobo: String(kobo(dto.landlordKeeps)), decidedWhy: dto.why });
      return 'decided';
    });
    return this.open(admin, bookingId);
  }

  // ─── The timer ───────────────────────────────────────────

  /** Reminds whoever has to check, and settles moves nobody answered in time. */
  @Cron('*/10 * * * *', { name: 'moving-out-sweep' })
  async sweep(now = new Date()): Promise<void> {
    await this.startForgotten(now);
    const rows = await this.moves.find({ where: { status: In(['open', 'sent']) } });
    for (const m of rows) {
      const due = whatIsDue(m, now);
      if (!due) continue;
      try {
        if (due === 'remind') await this.remind(m, now);
        else await this.settle(m.bookingId, (fresh) => (whatIsDue(fresh, now) === due ? due : null));
      } catch (err) {
        this.logger.error(`Moving out ${m.id}: "${due}" not done: ${(err as Error).message}`);
      }
    }
  }

  /** Years that ended with nobody renewing or saying they were leaving. */
  private async startForgotten(now: Date) {
    const today = todayInLagos(now);
    const rows = await this.bookings
      .createQueryBuilder('b')
      .innerJoinAndSelect('b.property', 'p')
      .where('b.status IN (:...lived)', { lived: [BookingStatus.COMPLETED, BookingStatus.EXPIRED] })
      .andWhere(`(b."moveInDate" + make_interval(months => COALESCE(b."stayMonths", NULLIF(p.period, 0), 12)))::date - 1 BETWEEN :today::date - 30 AND :today::date - 1`, { today })
      .andWhere(`NOT EXISTS (SELECT 1 FROM move_outs m WHERE m."bookingId" = b.id)`)
      .andWhere(`NOT EXISTS (SELECT 1 FROM bookings n WHERE n."renewedFromId" = b.id AND n.status IN (:...lived))`)
      .getMany();
    for (const b of rows) {
      if (!(await cautionHeldKobo(this.ds.manager, b.id))) continue;
      const { to } = stayOf(b);
      // If we noticed late, the landlord still gets the full time to check.
      await this.ensure(this.ds.manager, b, daysBetween(to, today) > 1 ? today : to);
    }
  }

  private async remind(m: MoveOut, now: Date) {
    const step = reminderDue(m.lastDay, now);
    // Only one server gets to send it.
    const claimed = await this.moves.createQueryBuilder().update().set({ reminded: step }).where('id = :id AND reminded < :step', { id: m.id, step }).execute();
    if (claimed.affected && (await cautionHeldKobo(this.ds.manager, m.bookingId))) await this.notices.happened(m.id, 'remind');
  }

  // ─── Money ───────────────────────────────────────────────

  /** Records the check. Nothing to keep ends it there; otherwise the tenant gets time to disagree. */
  private async checkedIn(tx: EntityManager, m: MoveOut, by: string, held: number, keep: { damage: string; keepKobo: number; photos: PrivatePhoto[] } | null, nothing: MoveOutOutcome) {
    if (keep && !held) throw new ConflictException('TuCasa holds no caution fee for this home');
    if (keep && keep.keepKobo > held) throw new BadRequestException('You can only keep up to the caution fee');
    const now = new Date();
    Object.assign(m, { checkedAt: now, checkedById: by, heldKobo: String(held), keepKobo: String(keep?.keepKobo ?? 0) });
    if (!keep) return this.closeIn(tx, m, nothing, by);
    Object.assign(m, { status: 'sent', damage: keep.damage, photos: keep.photos, disagreeBy: disagreeBy(now) });
    return [];
  }

  /** Ends a move and pays both sides. The callback says how it ended, or null to leave it. */
  private async settle(bookingId: string, how: (m: MoveOut) => MoveOutOutcome | null) {
    const booking = await this.bookings.findOneOrFail({ where: { id: bookingId }, relations: ['property', 'user'] });
    await this.change(booking, [], 'closed', async (tx, m) => {
      const outcome = how(m);
      if (!outcome) return null;
      if (m.heldKobo === null) m.heldKobo = String(await cautionHeldKobo(tx, bookingId));
      return this.closeIn(tx, m, outcome === 'no_check' && !Number(m.heldKobo) ? 'nothing_held' : outcome, m.decidedById ?? booking.userId);
    });
  }

  private async closeIn(tx: EntityManager, m: MoveOut, outcome: MoveOutOutcome, by: string): Promise<string[]> {
    const asked = Number(m.keepKobo ?? 0);
    const held = Number(m.heldKobo ?? 0);
    const kept = outcome === 'decided' ? Number(m.decidedKeepKobo) : outcome === 'accepted' || outcome === 'no_answer' ? asked : 0;
    // In a dispute the rest has already gone back.
    const back = (outcome === 'decided' ? asked : held) - kept;
    Object.assign(m, { status: 'closed', outcome, closedAt: new Date() });
    if (kept) {
      const { landlordId } = await tx.findOneOrFail(Property, { where: { id: (await tx.findOneOrFail(Booking, { where: { id: m.bookingId } })).propertyId } });
      await this.caution.keepIn(tx, m.bookingId, kept, landlordId);
    }
    return this.giveBackIn(tx, m, back, by, outcome === 'decided' ? 'Support decided about the caution fee' : 'Caution fee back after moving out');
  }

  private giveBackIn(tx: EntityManager, m: MoveOut, amountKobo: number, by: string, reason: string) {
    return amountKobo > 0 ? this.caution.giveBackIn(tx, m.bookingId, amountKobo, by, reason) : Promise.resolve([]);
  }

  private async refundsOf(bookingId: string) {
    const rows = await this.ds.getRepository(Refund).find({ where: { bookingId: In(await stayBookingIds(this.ds.manager, bookingId)), forCaution: true, takenFrom: IsNull() }, order: { createdAt: 'ASC' } });
    return rows.map((r) => ({
      amountKobo: Number(r.amountKobo),
      sentAt: r.createdAt,
      arrivesBy: refundArrivesBy(r.createdAt),
      state: r.status === RefundStatus.SUCCESS ? 'sent' : r.status === RefundStatus.PROCESSING ? 'on_its_way' : 'being_sorted',
    }));
  }

  // ─── Changing a move ─────────────────────────────────────

  /**
   * Changes a move with nobody else changing it at the same time, then sends
   * the refunds and tells people. `edit` returns refunds to send, or null if
   * there turned out to be nothing to do.
   */
  private async change(booking: Booking, newPhotos: PrivatePhoto[], what: MoveOutEvent, edit: (tx: EntityManager, m: MoveOut, now: Date) => Promise<string[] | null | void>) {
    let id: string;
    let refunds: string[] | null | void;
    try {
      [id, refunds] = await this.ds.transaction(async (tx) => {
        const m = await this.lockIn(tx, booking);
        const result = await edit(tx, m, new Date());
        if (result !== null) await tx.save(m);
        return [m.id, result] as const;
      });
    } catch (err) {
      await this.photos.remove(newPhotos).catch(() => undefined);
      throw err;
    }
    if (refunds === null) return;
    for (const refund of refunds ?? []) await this.caution.send(refund);
    // Emails can be slow, and nobody has to wait for them.
    void this.notices.happened(id, what);
  }

  private async lockIn(tx: EntityManager, booking: Booking): Promise<MoveOut> {
    await this.ensure(tx, booking);
    const m = await tx.findOneOrFail(MoveOut, { where: { bookingId: booking.id }, lock: { mode: 'pessimistic_write' } });
    m.lastDay = dayOf(m.lastDay);
    return m;
  }

  private async ensure(em: EntityManager, booking: Booking, lastDay = stayOf(booking).to) {
    await em.createQueryBuilder().insert().into(MoveOut).values({ bookingId: booking.id, lastDay }).orIgnore().execute();
  }

  private async renewalIn(tx: EntityManager, bookingId: string): Promise<Renewal> {
    await tx.createQueryBuilder().insert().into(Renewal).values({ bookingId }).orIgnore().execute();
    return tx.findOneOrFail(Renewal, { where: { bookingId }, lock: { mode: 'pessimistic_write' } });
  }

  private mustBeOpen(m: MoveOut) {
    if (m.status !== 'open') throw new ConflictException('The home has already been checked');
  }

  private mustBeLeaving({ move }: Found) {
    if (!move) throw new ConflictException('Nobody is moving out of this home');
  }

  private folder = (b: Booking) => `moving-out/${b.id}`;

  // ─── Who and where ───────────────────────────────────────

  private async load(user: Users, bookingId: string): Promise<Found> {
    const booking = await this.bookings.findOne({ where: { id: bookingId }, relations: ['property', 'user'] });
    const lived = booking && (booking.status === BookingStatus.COMPLETED || (booking.status === BookingStatus.EXPIRED && !!booking.completedAt));
    if (!lived) throw new NotFoundException('Booking not found');
    const people = await this.people.at(booking.propertyId, booking.user);
    const viewer = roleAt(user, people);
    if (!viewer) throw new NotFoundException('Booking not found');
    return { booking, people, viewer, move: await this.moveOf(booking) };
  }

  /** The saved move, or what it will be when the landlord isn't renewing. */
  private async moveOf(booking: Booking): Promise<MoveOut | null> {
    const saved = await this.moves.findOne({ where: { bookingId: booking.id } });
    if (saved) return Object.assign(saved, { lastDay: dayOf(saved.lastDay) });
    const leaving = await this.ds.getRepository(Renewal).exists({ where: { bookingId: booking.id, status: 'not_renewed' } });
    return leaving ? this.moves.create({ bookingId: booking.id, status: 'open', lastDay: stayOf(booking).to, agentUserId: null, agentReportedAt: null }) : null;
  }

  private async asTenant(user: Users, bookingId: string) {
    const found = await this.load(user, bookingId);
    if (found.viewer !== 'tenant') throw new NotFoundException('Booking not found');
    return found;
  }

  private async asLandlord(user: Users, bookingId: string) {
    const found = await this.load(user, bookingId);
    if (found.viewer === 'agent') throw new ForbiddenException('Only the landlord decides this');
    if (found.viewer !== 'landlord') throw new NotFoundException('Booking not found');
    this.mustBeLeaving(found);
    return found;
  }

  private async movesOf(user: Users): Promise<MoveOut[]> {
    const relations = ['booking', 'booking.property', 'booking.user'];
    const order = { createdAt: 'DESC' } as const;
    if (user.role !== Role.LANDLORD && user.role !== Role.AGENT) return this.moves.find({ where: { booking: { userId: user.id } }, relations, order });
    const homes =
      user.role === Role.LANDLORD
        ? await this.ds.getRepository(Property).find({ where: { landlord: { userId: user.id } }, select: { id: true } })
        : await this.agents.myProperties(user.id);
    if (!homes.length) return [];
    return this.moves.find({ where: { booking: { propertyId: In(homes.map((h) => h.id)) } }, relations, order });
  }

  private summary(m: MoveOut, now: Date) {
    const lastDay = dayOf(m.lastDay);
    const stage: MoveOutStage = moveOutStage({ ...m, lastDay }, now);
    return {
      bookingId: m.bookingId,
      stage,
      outcome: m.outcome,
      lastDay,
      noticeAt: m.noticeAt,
      checkBy: checkBy(lastDay),
      agentCheckBy: agentCheckBy(lastDay),
      disagreeBy: m.disagreeBy,
    };
  }

  /** What staff weigh up about a tenant in a dispute. */
  private async historyOf(tenantId: string, except: string | null) {
    const [homes, disputes] = await Promise.all([
      this.bookings.count({ where: { userId: tenantId, status: In([BookingStatus.COMPLETED, BookingStatus.EXPIRED]), completedAt: Not(IsNull()), renewedFromId: IsNull() } }),
      this.moves.count({ where: { booking: { userId: tenantId }, disputedAt: Not(IsNull()), ...(except ? { id: Not(except) } : {}) } }),
    ]);
    return { homesRented: homes, pastDisputes: disputes };
  }
}
