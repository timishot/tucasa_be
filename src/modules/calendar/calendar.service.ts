import { randomBytes } from 'node:crypto';
import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, MoreThanOrEqual, Repository } from 'typeorm';
import { Booking, BookingStatus } from '@entities/booking/booking.entity';
import { Landlord } from '@entities/landlord/landlord.entity';
import { Property } from '@entities/property/property.entity';
import { Viewing, ViewingSettings, ViewingStatus } from '@entities/viewing/viewing.entity';
import { CalendarSettingsDto } from '@/common/dto/calendar.dto';
import { personName } from '@/common/utils/format';
import { addDays, dayOf, todayInLagos } from '@/modules/booking/tenancy';
import { theHome } from '@/modules/notifications/notification-words';
import { CalendarEvent, calendarFeed } from './ics';

const FEED_DAYS_BACK = 31;

/** A landlord's calendar: how soon tenants can move in, saying yes by itself, and the feed other calendars follow. */
@Injectable()
export class CalendarService {
  constructor(
    @InjectRepository(Landlord) private readonly landlords: Repository<Landlord>,
    @InjectRepository(Property) private readonly homes: Repository<Property>,
    @InjectRepository(Booking) private readonly bookings: Repository<Booking>,
    @InjectRepository(Viewing) private readonly viewings: Repository<Viewing>,
    @InjectRepository(ViewingSettings) private readonly homeTimes: Repository<ViewingSettings>,
  ) {}

  private async mine(userId: string): Promise<Landlord> {
    const landlord = await this.landlords.findOne({
      where: { userId },
      select: { id: true, moveInNoticeDays: true, acceptsByItself: true, calendarToken: true },
    });
    if (!landlord) throw new NotFoundException('Landlord profile not found');
    return landlord;
  }

  private view(l: Landlord) {
    return {
      moveInNoticeDays: l.moveInNoticeDays,
      acceptsByItself: l.acceptsByItself,
      feedPath: l.calendarToken ? `/calendar/feed/${l.calendarToken}.ics` : null,
    };
  }

  async settings(userId: string) {
    return this.view(await this.mine(userId));
  }

  async save(userId: string, dto: CalendarSettingsDto) {
    const l = await this.mine(userId);
    const changes = { moveInNoticeDays: dto.moveInNoticeDays, acceptsByItself: dto.acceptsByItself };
    await this.landlords.update(l.id, changes);
    return this.view({ ...l, ...changes });
  }

  /** Makes the feed's secret address. */
  async connect(userId: string) {
    const l = await this.mine(userId);
    if (l.calendarToken) return this.view(l);
    const calendarToken = randomBytes(24).toString('hex');
    await this.landlords.update(l.id, { calendarToken });
    return this.view({ ...l, calendarToken });
  }

  /** The old address stops working at once. */
  async disconnect(userId: string) {
    const l = await this.mine(userId);
    await this.landlords.update(l.id, { calendarToken: null });
    return this.view({ ...l, calendarToken: null });
  }

  /** What a tenant needs to pick a move-in day at a home. */
  async moveInLimits(propertyId: string) {
    const home = await this.homes.findOne({ where: { id: propertyId }, relations: ['landlord'] });
    if (!home) throw new NotFoundException('Home not found');
    const today = todayInLagos();
    const times = await this.homeTimes.findOne({ where: { propertyId }, select: { propertyId: true, blockedDates: true } });
    return {
      earliest: addDays(today, home.landlord?.moveInNoticeDays ?? 0),
      noticeDays: home.landlord?.moveInNoticeDays ?? 0,
      blocked: (times?.blockedDates ?? []).filter((d) => d >= today),
    };
  }

  /** Move-ins, inspections and blocked days, for whoever has the secret address. First names only. */
  async feed(token: string): Promise<string> {
    const landlord = /^[0-9a-f]{48}$/.test(token) ? await this.landlords.findOne({ where: { calendarToken: token }, select: { id: true } }) : null;
    if (!landlord) throw new NotFoundException('Calendar not found');
    const homes = await this.homes.find({ where: { landlordId: landlord.id }, select: { id: true, title: true, listingType: true, lga: true } });
    const events: CalendarEvent[] = [];
    if (homes.length) {
      const ids = In(homes.map((h) => h.id));
      const since = new Date(Date.now() - FEED_DAYS_BACK * 86_400_000);
      const place = new Map(homes.map((h) => [h.id, theHome(h)]));
      const first = (u?: Parameters<typeof personName>[0]) => personName(u)?.split(' ')[0] ?? 'A tenant';
      const [stays, visits, times] = await Promise.all([
        this.bookings.find({ where: { propertyId: ids, status: BookingStatus.COMPLETED, moveInDate: MoreThanOrEqual(since) }, relations: ['user'] }),
        this.viewings.find({ where: { propertyId: ids, status: ViewingStatus.CONFIRMED, startsAt: MoreThanOrEqual(since) }, relations: ['tenant'] }),
        this.homeTimes.find({ where: { propertyId: ids }, select: { propertyId: true, blockedDates: true } }),
      ]);
      for (const b of stays) events.push({ id: `move-${b.id}`, title: `${first(b.user)} moves in, ${place.get(b.propertyId)}`, day: dayOf(b.moveInDate) });
      for (const v of visits) events.push({ id: `inspection-${v.id}`, title: `Inspection with ${first(v.tenant)}, ${place.get(v.propertyId)}`, startsAt: v.startsAt });
      const from = dayOf(since);
      for (const t of times)
        for (const day of t.blockedDates.filter((d) => d >= from)) events.push({ id: `blocked-${t.propertyId}-${day}`, title: `Blocked, ${place.get(t.propertyId)}`, day });
    }
    return calendarFeed('TuCasa', events);
  }
}
