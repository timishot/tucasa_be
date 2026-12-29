import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Not, Repository } from 'typeorm';
import { Users } from '@database/entities';
import { Property, PropertyStatus } from '@entities/property/property.entity';
import { OPEN_VISIT, SiteVisit, SiteVisitStatus as S } from '@entities/site-visit/site-visit.entity';
import type { BookSiteVisitDto, CancelSiteVisitDto, SuggestSiteVisitDto, WhoShowsDto } from '@/common/dto/site-visit.dto';
import { personName } from '@/common/utils/format';
import { limit } from '@/common/utils/limits';
import { AgentsService } from '@/modules/agents/agents.service';
import { addDays, todayInLagos } from '@/modules/booking/tenancy';
import { StaffService } from '@/modules/staff/staff.service';
import { VisitNoticesService } from './visit-notices.service';
import { VisitRotaService } from './visit-rota.service';
import { CHECK_MINUTES, DAYS_AHEAD, haveReady, LISTING_MINUTES } from './visit-rules';

/** Each one can text and email people. */
const CHANGES_A_DAY = 40;

type Waiting = Pick<Property, 'status' | 'forLandlordSince' | 'removedAt' | 'listForMe' | 'filledAt'>;

/** TuCasa is coming to fill this one in, not just to look at it. */
export const toBeListed = (p: Pick<Waiting, 'status' | 'listForMe' | 'filledAt'>) => p.status === PropertyStatus.DRAFT && !!p.listForMe && !p.filledAt;

/** A home TuCasa still has to see or fill in, or one its landlord is still looking at. */
export const waitsForVisit = (p: Waiting) => !p.removedAt && (p.status === PropertyStatus.PENDING || (p.status === PropertyStatus.DRAFT && !!p.forLandlordSince) || toBeListed(p));

/** We saw it, but it has to be seen again since. */
const outOfDate = (v: Pick<SiteVisit, 'status' | 'endedAt'>, p: Pick<Property, 'changesNeedVisit' | 'changesAskedAt'>) =>
  v.status === S.DONE && p.changesNeedVisit && !(v.endedAt && p.changesAskedAt && v.endedAt > p.changesAskedAt);

/** Support asked for another look at a home that's already live. */
export const stillWanted = (v: Pick<SiteVisit, 'kind' | 'property'>) =>
  v.kind === 'again' ? !v.property!.removedAt && [PropertyStatus.PUBLISHED, PropertyStatus.RENTED, PropertyStatus.INACTIVE].includes(v.property!.status) : waitsForVisit(v.property!);

/** What the landlord sees of it only starts once there's a time. */
const ARRANGED = [{ kind: Not('again' as const) }, { kind: 'again' as const, status: Not(S.SUGGESTED) }];

/** What kind of visit it needs, and how long that takes. */
export const visitFor = (p: Waiting): Pick<SiteVisit, 'kind' | 'minutes'> => (toBeListed(p) ? { kind: 'listing', minutes: LISTING_MINUTES } : { kind: 'check', minutes: CHECK_MINUTES });

/** A landlord, or their agent, booking TuCasa's visit to a new home. */
@Injectable()
export class SiteVisitsService {
  constructor(
    @InjectRepository(SiteVisit) private readonly visits: Repository<SiteVisit>,
    @InjectRepository(Property) private readonly homes: Repository<Property>,
    @InjectRepository(Users) private readonly users: Repository<Users>,
    private readonly rota: VisitRotaService,
    private readonly staff: StaffService,
    private readonly agents: AgentsService,
    private readonly notices: VisitNoticesService,
  ) {}

  /** The home, if it's theirs or they look after it. */
  private async mine(user: Pick<Users, 'id'>, id: string): Promise<{ home: Property; side: 'landlord' | 'agent'; agentId: string | null }> {
    const home = await this.homes.findOne({ where: { id }, relations: ['landlord', 'landlord.user', 'amenities'] });
    if (!home || home.removedAt) throw new NotFoundException('Home not found');
    const agentId = home.listedById ?? (await this.agents.agentLookingAfter(id))?.userId ?? null;
    if (home.landlord.userId === user.id) return { home, side: 'landlord', agentId };
    if (agentId === user.id && ((await this.agents.canAgentDo(user.id, id, 'listings')) || (await this.agents.canAgentDo(user.id, id, 'viewings')))) return { home, side: 'agent', agentId };
    throw new NotFoundException('Home not found');
  }

  private async latest(home: Property): Promise<SiteVisit | null> {
    const v = await this.visits.findOne({ where: ARRANGED.map((x) => ({ ...x, propertyId: home.id })), order: { createdAt: 'DESC' } });
    return v && outOfDate(v, home) ? null : v;
  }

  private async zoneOf(home: Property) {
    const zone = home.zoneId ? await this.staff.zone(home.zoneId) : (await this.staff.placeOf(home)).zone;
    if (!zone) throw new BadRequestException({ code: 'AREA_NOT_OPEN', message: "TuCasa isn't in this area yet" });
    return zone;
  }

  /** What the landlord or agent sees of a visit. Never TuCasa's own notes. */
  private async view(v: SiteVisit | null, home: Property) {
    if (!v) return null;
    const [person, was, zone] = await Promise.all([this.staff.person(v.staffId), this.staff.person(v.wasStaffId), this.staff.zone(v.zoneId)]);
    const showing = await this.notices.lets(v, home);
    const said = v.status === S.ON_THE_WAY || v.status === S.STARTED;
    return {
      id: v.id,
      status: v.status,
      kind: v.kind,
      startsAt: v.startsAt,
      minutes: v.minutes,
      zone: zone?.name ?? null,
      who: person ? { name: personName(person.user) } : null,
      /** Someone else took over at the same time. */
      was: was && v.status === S.BOOKED ? { name: personName(was.user), since: v.staffSince } : null,
      shownBy: v.shownBy,
      showing: { name: showing.name, phone: showing.phone },
      suggestedDay: v.suggestedDay,
      suggestedPart: v.suggestedPart,
      note: v.kind === 'again' ? null : v.note,
      code: said ? v.code : null,
      onTheWayAt: v.onTheWayAt,
      missedReason: v.missedReason,
      missedCalled: v.missedCalled,
      cancelReason: v.cancelReason,
    };
  }

  private async personOf(id: string | null) {
    const u = id ? await this.users.findOne({ where: { id } }) : null;
    return u ? { name: personName(u), phone: u.phoneNumber ?? null } : null;
  }

  /** Everything the visit pages need for one home. */
  async forHome(user: Users, propertyId: string) {
    const { home, side, agentId } = await this.mine(user, propertyId);
    const v = await this.latest(home);
    const minutes = v && OPEN_VISIT.includes(v.status) ? v.minutes : visitFor(home).minutes;
    const zone = await this.zoneOf(home).catch(() => null);
    const waits = waitsForVisit(home);
    const [landlord, agent] = await Promise.all([this.personOf(home.landlord.userId), this.personOf(agentId === home.landlord.userId ? null : agentId)]);
    return {
      side,
      home: {
        id: home.id,
        status: home.status,
        title: home.title, listingType: home.listingType,
        address: home.address,
        street: home.street,
        lga: home.lga,
        state: home.state,
        sentAt: home.sentAt,
        waitingForLandlord: !!home.forLandlordSince,
        /** TuCasa fills this one in at the visit. */
        listing: toBeListed(home),
        filled: !!home.filledAt,
        landlordChecked: !!home.landlord.verifiedAt,
      },
      zone: zone?.name ?? null,
      /** They can book, move or cancel a visit now. */
      canPick: waits && !!zone && (!v || !OPEN_VISIT.includes(v.status) || v.status === S.SUGGESTED || v.status === S.BOOKED) && v?.status !== S.DONE,
      visit: await this.view(v, home),
      days: waits && zone ? await this.rota.openDays(zone.id, minutes, v?.id) : [],
      minutes,
      /** Who they said would show it, when they asked us to list it. */
      asked: home.listForMe && { shownBy: home.listForMe.shownBy, showerName: home.listForMe.showerName ?? null, showerPhone: home.listForMe.showerPhone ?? null },
      ready: haveReady(home, minutes),
      landlord: landlord && { ...landlord, phone: home.landlord.phoneNumber ?? landlord.phone },
      agent,
    };
  }

  /** The newest visit of each of these homes, for lists. */
  async briefly(propertyIds: string[]) {
    if (!propertyIds.length) return {};
    const rows = await this.visits.find({ where: ARRANGED.map((x) => ({ ...x, propertyId: In(propertyIds) })), order: { createdAt: 'ASC' }, relations: ['property'] });
    const people = await this.staff.people([...new Set(rows.map((v) => v.staffId).filter((x): x is string => !!x))]);
    const names = new Map(people.map((p) => [p.userId, personName(p.user)]));
    return Object.fromEntries(
      rows.map((v) => [
        v.propertyId,
        outOfDate(v, v.property!) ? null : { id: v.id, status: v.status, startsAt: v.startsAt, suggestedDay: v.suggestedDay, suggestedPart: v.suggestedPart, who: v.staffId ? names.get(v.staffId) ?? null : null, onTheWayAt: v.onTheWayAt },
      ]),
    );
  }

  /** Visits to all my homes, for the landlord's and agent's lists and home pages. */
  async mineAll(user: Users) {
    const own = await this.homes.find({ where: { landlord: { userId: user.id } }, select: { id: true } });
    const ids = own.length ? own.map((h) => h.id) : await this.agents.homesOf(user.id);
    return this.briefly(ids);
  }

  private count(user: Pick<Users, 'id'>) {
    return limit(this.visits.manager, `site-visits:${user.id}`, CHANGES_A_DAY, 'day', "You've changed visits a lot today. Try again tomorrow, or call us.");
  }

  private who(dto: WhoShowsDto, side: 'landlord' | 'agent', agentId: string | null) {
    if (dto.shownBy === 'agent' && !agentId) throw new BadRequestException('No agent looks after this home');
    return { shownBy: dto.shownBy, showerName: dto.shownBy === 'other' ? dto.showerName! : null, showerPhone: dto.shownBy === 'other' ? dto.showerPhone! : null };
  }

  /** Books a visit, or moves the one they have. */
  async book(user: Users, propertyId: string, dto: BookSiteVisitDto) {
    const { home, side, agentId } = await this.mine(user, propertyId);
    if (!waitsForVisit(home)) throw new BadRequestException("This home isn't waiting for a visit");
    const [zone, start, who] = [await this.zoneOf(home), new Date(dto.startsAt), this.who(dto, side, agentId)];
    await this.count(user);
    const { visit, old } = await this.rota.one(async (m) => {
      const open = await m.findOne(SiteVisit, { where: { propertyId, status: In(OPEN_VISIT) } });
      this.mayChange(open);
      const same = open?.status === S.BOOKED && open.startsAt?.getTime() === start.getTime();
      if (same) return { visit: await m.save(Object.assign(open!, who)), old: null };
      if (this.rota.tooSoon(start)) throw new ConflictException({ code: 'TIME_GONE', message: 'That time is too soon now. Pick a later one.' });
      const minutes = open?.minutes ?? visitFor(home).minutes;
      const person = await this.rota.pick(m, zone.id, start, minutes, { visitId: open?.id, keep: open?.staffId });
      if (!person) throw new ConflictException({ code: 'TIME_GONE', message: 'Someone just took that time. Pick another one.' });
      const before = open?.status === S.BOOKED ? { ...open } : null;
      const now = new Date();
      const keeps = before?.staffId === person.userId;
      const next = Object.assign(open ?? m.create(SiteVisit, { propertyId, kind: visitFor(home).kind }), who, {
        zoneId: zone.id, status: S.BOOKED, startsAt: start, minutes, staffId: person.userId, staffSince: now, wasStaffId: null, gotItAt: null,
        nudgedAt: null, toMoveSince: null, bookedById: user.id, suggestedDay: null, suggestedPart: null, dayBeforeToldAt: null, hourBeforeToldAt: null,
      });
      return { visit: await m.save(SiteVisit, next), old: before && { ...before, changedPerson: !keeps } };
    });
    if (visit.staffSince && Date.now() - visit.staffSince.getTime() < 5_000) {
      if (old?.changedPerson) void this.notices.staffFreed(old as SiteVisit, 'It was moved to a time you are not free.');
      void this.notices.booked(visit, { moved: !!old });
    }
    return this.view(visit, home);
  }

  private mayChange(open: SiteVisit | null) {
    if (open && open.status !== S.BOOKED && open.status !== S.SUGGESTED) throw new ConflictException('TuCasa is already on the way, so the time can no longer change. Call us if something is wrong.');
  }

  /** None of the open times suit them. A City lead answers. */
  async suggest(user: Users, propertyId: string, dto: SuggestSiteVisitDto) {
    const { home, side, agentId } = await this.mine(user, propertyId);
    if (!waitsForVisit(home)) throw new BadRequestException("This home isn't waiting for a visit");
    const today = todayInLagos();
    if (dto.day <= today || dto.day > addDays(today, DAYS_AHEAD)) throw new BadRequestException('Pick a day in the next four weeks');
    const [zone, who] = [await this.zoneOf(home), this.who(dto, side, agentId)];
    await this.count(user);
    const { visit, old, again } = await this.rota.one(async (m) => {
      const open = await m.findOne(SiteVisit, { where: { propertyId, status: In(OPEN_VISIT) } });
      this.mayChange(open);
      const before = open?.status === S.BOOKED ? { ...open } : null;
      const again = open?.status === S.SUGGESTED && open.suggestedDay === dto.day && open.suggestedPart === dto.part;
      const next = Object.assign(open ?? m.create(SiteVisit, { propertyId, ...visitFor(home) }), who, {
        zoneId: zone.id, status: S.SUGGESTED, startsAt: null, staffId: null, staffSince: null, wasStaffId: null, gotItAt: null, nudgedAt: null, toMoveSince: null,
        bookedById: user.id, suggestedDay: dto.day, suggestedPart: dto.part, note: dto.note || null, dayBeforeToldAt: null, hourBeforeToldAt: null,
      });
      return { visit: await m.save(SiteVisit, next), old: before, again };
    });
    if (old) void this.notices.staffFreed(old as SiteVisit, 'They suggested another time.');
    // The City leads already know about this one.
    if (!again) void this.notices.suggested(visit);
    return this.view(visit, home);
  }

  async cancel(user: Users, visitId: string, dto: CancelSiteVisitDto) {
    const v = await this.visits.findOne({ where: { id: visitId } });
    if (!v) throw new NotFoundException('Visit not found');
    const { home } = await this.mine(user, v.propertyId);
    this.mayChange(v);
    const done = await this.visits.update({ id: v.id, status: In([S.BOOKED, S.SUGGESTED]) }, { status: S.CANCELLED, cancelReason: dto.reason ?? null, result: dto.note || null, endedAt: new Date() });
    if (!done.affected) throw new ConflictException('This visit has already changed. Reload the page.');
    void this.notices.staffFreed(v, 'The person showing the home cancelled it.');
    return this.view(await this.visits.findOneByOrFail({ id: v.id }), home);
  }
}
