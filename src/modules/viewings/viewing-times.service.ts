import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, In, IsNull, MoreThanOrEqual, Not, Repository } from 'typeorm';
import { Users } from '@database/entities';
import { Booking, BookingStatus } from '@entities/booking/booking.entity';
import { Property } from '@entities/property/property.entity';
import { Viewing, ViewingSettings, ViewingStatus } from '@entities/viewing/viewing.entity';
import { awayDays, openSlots } from './viewing-rules';
import { takenDownHomes } from './taken-down';
import { MissedVisitsService } from './missed-visits.service';
import { HOLDS_A_TIME } from './viewing-words';
import { ViewingHostsService } from './viewing-hosts.service';

/** The times a home can be seen, and who has them. */
@Injectable()
export class ViewingTimesService {
  constructor(
    @InjectRepository(Viewing) private readonly viewings: Repository<Viewing>,
    @InjectRepository(ViewingSettings) private readonly settingsRepo: Repository<ViewingSettings>,
    @InjectRepository(Booking) private readonly bookings: Repository<Booking>,
    @InjectRepository(Property) private readonly properties: Repository<Property>,
    private readonly missed: MissedVisitsService,
    private readonly hosts: ViewingHostsService,
  ) {}

  async settings(propertyId: string, repo = this.settingsRepo): Promise<ViewingSettings> {
    return (
      (await repo.findOne({ where: { propertyId } })) ??
      repo.create({ propertyId, feeKobo: 0, weeklyHours: [], blockedDates: [], blockedWhy: {} })
    );
  }

  /** Times the tenant can pick for this request. */
  async openTimes(user: Users, bookingId: string) {
    const booking = await this.approvedBooking(user.id, bookingId);
    const s = await this.settings(booking.propertyId);
    const host = await this.hosts.hostFor(booking.propertyId);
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

  /** The approved request a tenant books a viewing under. */
  async approvedBooking(tenantId: string, bookingId: string) {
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

  /**
   * Times still free for a request. When a booked inspection is moving, also
   * leaves out the time it's leaving and any the host is busy at another home.
   */
  async freeSlots(m: EntityManager, booking: Booking, moving?: Viewing | null): Promise<Date[]> {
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
  takeTime<T>(booking: Booking, startsAt: Date, moving: Viewing | null, take: (m: EntityManager) => Promise<T>): Promise<T> {
    return this.viewings.manager.transaction(async (m) => {
      await m.query('SELECT pg_advisory_xact_lock(hashtext($1))', [booking.propertyId]);
      const free = await this.freeSlots(m, booking, moving);
      if (!free.some((t) => t.getTime() === startsAt.getTime()))
        throw new ConflictException('That time is no longer free. Pick another one.');
      return take(m);
    });
  }
}
