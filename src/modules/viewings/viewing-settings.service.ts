import { BadRequestException, ForbiddenException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, IsNull, MoreThanOrEqual, Repository } from 'typeorm';
import { Users } from '@database/entities';
import { Booking } from '@entities/booking/booking.entity';
import { Landlord } from '@entities/landlord/landlord.entity';
import { Property, PropertyStatus } from '@entities/property/property.entity';
import { FlagAnswer, FlagStatus, PropertyFlag, Viewing, ViewingSettings, ViewingStatus } from '@entities/viewing/viewing.entity';
import { Role } from '@/common/enums/role.enum';
import { AgentsService } from '@/modules/agents/agents.service';
import { theHome, whenInLagos } from '@/modules/notifications/notification-words';
import { TenantNewsService } from '@/modules/notifications/tenant-news.service';
import { LOOK_AGAIN_DAYS, LAGOS_OFFSET_MS, closestTo, daysFrom, feeChoices, isFeeChoice, nextFeeChange } from './viewing-rules';
import { highestFeeFor } from '@/modules/staff/area-fee';
import { DAY } from './viewing-words';
import { BlockDaysDto, UpdateViewingScheduleDto, UpdateViewingFeeDto, WHY_BLOCKED } from '@/common/dto/viewing.dto';
import { ViewingHostsService } from './viewing-hosts.service';
import { ViewingFlagsService } from './viewing-flags.service';
import { ViewingTimesService } from './viewing-times.service';
import { ViewingsService } from './viewings.service';

/** Messages one flag can hold. */
const MOST_ANSWERS = 20;

/** What the landlord or agent sets for a home: its inspection fee, its times and the days off. */
@Injectable()
export class ViewingSettingsService {
  constructor(
    @InjectRepository(Viewing) private readonly viewings: Repository<Viewing>,
    @InjectRepository(ViewingSettings) private readonly settingsRepo: Repository<ViewingSettings>,
    @InjectRepository(PropertyFlag) private readonly flags: Repository<PropertyFlag>,
    @InjectRepository(Booking) private readonly bookings: Repository<Booking>,
    @InjectRepository(Property) private readonly properties: Repository<Property>,
    @InjectRepository(Landlord) private readonly landlords: Repository<Landlord>,
    private readonly agents: AgentsService,
    private readonly news: TenantNewsService,
    private readonly hosts: ViewingHostsService,
    private readonly flagged: ViewingFlagsService,
    private readonly times: ViewingTimesService,
    private readonly visits: ViewingsService,
  ) {}

  async settingsView(user: Users, propertyId: string) {
    const canSee =
      user.role === Role.ADMIN ||
      (await this.landlordOwns(user.id, propertyId)) ||
      (await this.isListing(user.id, propertyId)) ||
      (await this.hosts.hostFor(propertyId)).userId === user.id;
    if (!canSee) throw new ForbiddenException('Not your home');
    const s = await this.times.settings(propertyId);
    const host = await this.hosts.hostFor(propertyId);
    // The latest flag, if it's still open or was decided in the last 30 days,
    // so the host's property page can say what's happening.
    const flag = await this.flagged.latestFlag(propertyId);
    return {
      ...s,
      feeChoicesKobo: feeChoices(await highestFeeFor(this.settingsRepo.manager, propertyId)).map((n) => n * 100),
      nextFeeChangeAt: nextFeeChange(s.feeChangedAt, new Date()),
      host: { id: host.userId, name: host.name, isAgent: host.isAgent, isYou: host.userId === user.id },
      flag: flag ? await this.flagged.flagForHost(flag, user.id) : null,
    };
  }

  /** The landlord or agent tells us what happened. On a home we kept down, that asks us to look again, once. */
  async answerFlag(user: Users, propertyId: string, text: string) {
    const host = await this.hosts.hostFor(propertyId);
    const shows = host.userId === user.id;
    if (!shows && !(await this.landlordOwns(user.id, propertyId))) throw new ForbiddenException('Not your home');
    const flag = await this.flagged.latestFlag(propertyId);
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

  /** The landlord picks the fee, once a week. An agent only picks it while listing the home. */
  async setFee(user: Users, propertyId: string, dto: UpdateViewingFeeDto) {
    if (user.role !== Role.ADMIN && !(await this.landlordOwns(user.id, propertyId)) && !(await this.isListing(user.id, propertyId)))
      throw new ForbiddenException('Only the landlord sets the inspection fee');
    if (!isFeeChoice(dto.feeKobo, await highestFeeFor(this.settingsRepo.manager, propertyId))) throw new BadRequestException('Pick one of the fees on the list');
    const s = await this.times.settings(propertyId);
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
    const s = await this.times.settings(propertyId);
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
        await this.settingsRepo.save(Object.assign(await this.times.settings(id), weekly));
    }
    for (const id of new Set(dto.cancel ?? [])) await this.visits.hostCancel(user, id, 'The host changed when the home can be seen');
    return saved;
  }

  /** Blocks days at a home. Anyone booked on them is asked to pick a new time. */
  async blockDays(user: Users, propertyId: string, dto: BlockDaysDto) {
    await this.assertHost(user, propertyId);
    const today = new Date(Date.now() + LAGOS_OFFSET_MS).toISOString().slice(0, 10);
    const days = daysFrom(dto.from, dto.to).filter((d) => d >= today);
    if (!days.length) throw new BadRequestException('Pick days from today on');
    const s = await this.times.settings(propertyId);
    s.blockedDates = [...new Set([...s.blockedDates, ...days])].sort();
    if (dto.why) s.blockedWhy = { ...s.blockedWhy, ...Object.fromEntries(days.map((d) => [d, dto.why!])) };
    await this.settingsRepo.save(s);
    return { blocked: days.length, ...(await this.moveOff(user, propertyId, days)) };
  }

  async unblockDays(user: Users, propertyId: string, dto: BlockDaysDto) {
    await this.assertHost(user, propertyId);
    const days = new Set(daysFrom(dto.from, dto.to));
    const s = await this.times.settings(propertyId);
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
      const free = booking ? await this.times.freeSlots(this.viewings.manager, booking, v) : [];
      const time = closestTo(v.startsAt, free.filter((t) => !offered.has(new Date(t).getTime()))) ?? closestTo(v.startsAt, free);
      if (!time) {
        await this.visits.hostCancel(user, v.id, "The home can't be seen that day");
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
      void this.hosts.notify(v.tenant.email, 'Pick a new time for your inspection', [
        `You can't see ${theHome(v.property)} on ${whenInLagos(v.startsAt)} any more. The closest free time is ${whenInLagos(time)}.`,
        "Open the inspection in your bookings to accept it or pick another time. You don't pay again.",
      ]);
    }
    return { asked, cancelled };
  }

  // ─── Whose home it is ────────────────────────────────────

  private async landlordOwns(userId: string, propertyId: string) {
    const landlord = await this.landlords.findOne({ where: { userId } });
    if (!landlord) return false;
    return !!(await this.properties.findOne({ where: { id: propertyId, landlordId: landlord.id }, select: { id: true } }));
  }

  private async assertHost(user: Users, propertyId: string) {
    if (user.role === Role.ADMIN) return;
    const host = await this.hosts.hostFor(propertyId);
    if (host.userId !== user.id) {
      throw new ForbiddenException(
        host.isAgent ? `${host.name ?? 'The agent'} shows this home` : 'Only the person showing this home can do that',
      );
    }
  }

  /** An agent filling in a new home for its landlord, before anyone has seen it. */
  private isListing(userId: string, propertyId: string): Promise<boolean> {
    return this.settingsRepo.manager.existsBy(Property, { id: propertyId, listedById: userId, status: PropertyStatus.DRAFT, forLandlordSince: IsNull() });
  }

  /** Every home this person shows tenants round. */
  private async homesShownBy(user: Users): Promise<string[]> {
    const landlord = await this.landlords.findOne({ where: { userId: user.id } });
    const own = landlord ? await this.properties.find({ where: { landlordId: landlord.id }, select: { id: true } }) : [];
    const ids = [...new Set([...own.map((p) => p.id), ...(await this.agents.homesOf(user.id))])];
    const hosts = await Promise.all(ids.map((id) => this.hosts.hostFor(id)));
    return ids.filter((_, i) => hosts[i].userId === user.id);
  }
}
