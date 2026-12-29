import { randomBytes, randomInt } from 'node:crypto';
import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Between, In, IsNull, MoreThanOrEqual, Repository } from 'typeorm';
import { Users } from '@database/entities';
import { Property, PropertyStatus } from '@entities/property/property.entity';
import { OPEN_VISIT, SiteVisit, SiteVisitStatus as S, TAKES_TIME } from '@entities/site-visit/site-visit.entity';
import { StaffDayOff } from '@entities/staff/staff-day-off.entity';
import { StaffMember, type WeeklyTimes } from '@entities/staff/staff-member.entity';
import type { BookForHomeDto, DayOffDto, MissedSiteVisitDto, PlaceVisitDto, RecordVisitDto } from '@/common/dto/site-visit.dto';
import { personName } from '@/common/utils/format';
import type { UploadedDocument } from '@/common/utils/file-type';
import { addDays, dayOf, todayInLagos } from '@/modules/booking/tenancy';
import { calendarFeed } from '@/modules/calendar/ics';
import { PrivatePhotosService } from '@/modules/minio/private-photos.service';
import { theHome, whenInLagos } from '@/modules/notifications/notification-words';
import { StaffService } from '@/modules/staff/staff.service';
import { covers, powersOf, roleName, zonesSeen } from '@/modules/staff/staff-powers';
import { VisitNoticesService } from './visit-notices.service';
import { VisitRotaService } from './visit-rota.service';
import { stillWanted, toBeListed, visitFor } from './site-visits.service';
import { at, CHECK_MINUTES, checksFor, dayIn, mondayOf, notConfirmed, TIME } from './visit-rules';

export const MAX_VISIT_PHOTOS = 20;
const HOME = ['property', 'property.landlord', 'property.landlord.user', 'property.amenities', 'property.spaceOverview', 'property.area'];

/** TuCasa's side of a visit: who goes, what they found, and the times they can go. */
@Injectable()
export class VisitDeskService {
  constructor(
    @InjectRepository(SiteVisit) private readonly visits: Repository<SiteVisit>,
    @InjectRepository(Property) private readonly homes: Repository<Property>,
    @InjectRepository(StaffMember) private readonly members: Repository<StaffMember>,
    @InjectRepository(StaffDayOff) private readonly daysOff: Repository<StaffDayOff>,
    private readonly rota: VisitRotaService,
    private readonly staff: StaffService,
    private readonly notices: VisitNoticesService,
    private readonly photos: PrivatePhotosService,
  ) {}

  // ─── Seeing visits ───────────────────────────────────────

  async view(v: SiteVisit, o: { full?: boolean; /** Who's looking. Only the person going gets the code to say at the gate. */ me?: string } = {}) {
    const p = v.property!;
    const [person, was, zone, lets, booked] = await Promise.all([
      this.staff.person(v.staffId),
      this.staff.person(v.wasStaffId),
      this.staff.zone(v.zoneId),
      this.notices.lets(v, p),
      this.homes.manager.findOne(Users, { where: { id: v.bookedById } }),
    ]);
    return {
      id: v.id,
      status: v.status,
      kind: v.kind,
      startsAt: v.startsAt,
      minutes: v.minutes,
      zone: zone && { id: zone.id, name: zone.name },
      home: { id: p.id, status: p.status, title: p.title, listingType: p.listingType, flat: p.flat, address: p.address, street: p.street, lga: p.lga, state: p.state, latitude: p.latitude, longitude: p.longitude },
      lets,
      bookedBy: personName(booked),
      staff: person && { userId: person.userId, name: personName(person.user), role: roleName(person), phone: person.phone },
      was: was && { userId: was.userId, name: personName(was.user) },
      staffSince: v.staffSince,
      gotItAt: v.gotItAt,
      nudgedAt: v.nudgedAt,
      toMoveSince: v.toMoveSince,
      suggestedDay: v.suggestedDay,
      suggestedPart: v.suggestedPart,
      note: v.note,
      code: o.me === v.staffId ? v.code : null,
      onTheWayAt: v.onTheWayAt,
      startedAt: v.startedAt,
      endedAt: v.endedAt,
      missedReason: v.missedReason,
      missedCalled: v.missedCalled,
      cancelReason: v.cancelReason,
      result: v.result,
      checks: v.checks,
      neighbour: v.neighbour,
      createdAt: v.createdAt,
      ...(o.full && { toCheck: checksFor(p, v.kind), photos: await this.photos.links(v.photos) }),
    };
  }

  private async find(id: string): Promise<SiteVisit> {
    const v = await this.visits.findOne({ where: { id }, relations: HOME });
    if (!v) throw new NotFoundException('Visit not found');
    return v;
  }

  /** The visits I'm going on: open ones, and what I finished today. */
  async mine(user: Users) {
    const me = await this.staff.of(user);
    const today = at(todayInLagos(), '00:00');
    const rows = await this.visits.find({
      where: [
        { staffId: me.userId, status: In(TAKES_TIME) },
        { staffId: me.userId, status: In([S.DONE, S.MISSED]), endedAt: MoreThanOrEqual(today) },
      ],
      relations: HOME,
      order: { startsAt: 'ASC' },
    });
    const zones = await this.staff.zoneNames(me);
    const leads = [...new Set((await Promise.all(me.zoneIds.map((z) => this.staff.leadsOf(z)))).flat().filter((l) => l.userId !== me.userId).map((l) => personName(l.user)))];
    return { zones, lead: leads[0] ?? null, visits: await Promise.all(rows.map((v) => this.view(v, { me: me.userId }))) };
  }

  async one(user: Users, id: string) {
    const me = await this.staff.of(user);
    const v = await this.find(id);
    if (v.staffId !== me.userId) await this.staff.must(user, 'home_checks', v.zoneId).catch(async (e) => {
      if (me.role !== 'read_only') throw e;
    });
    return { ...(await this.view(v, { full: true, me: me.userId })), mine: v.staffId === me.userId, canAssign: powersOf(me).includes('assign') && covers(me, v.zoneId) };
  }

  /** Every visit in my zones between two days. */
  async between(user: Users, from: string, to: string) {
    const me = await this.staff.of(user);
    const seen = zonesSeen(me);
    const rows = await this.visits.find({
      where: { startsAt: Between(at(from, '00:00'), at(to, '23:59')), status: In([...TAKES_TIME, S.DONE, S.MISSED]), ...(seen && { zoneId: In(seen) }) },
      relations: HOME,
      order: { startsAt: 'ASC' },
      take: 500,
    });
    return Promise.all(rows.map((v) => this.view(v)));
  }

  /** What a lead has to sort out, oldest first. */
  async desk(user: Users) {
    const me = await this.staff.must(user, 'home_checks');
    const seen = zonesSeen(me);
    const inZones = seen ? { zoneId: In(seen) } : {};
    const [open, homes] = await Promise.all([
      this.visits.find({ where: { status: In([S.SUGGESTED, S.BOOKED]), ...inZones }, relations: HOME, order: { createdAt: 'ASC' } }),
      this.homes
        .createQueryBuilder('p')
        .leftJoinAndSelect('p.landlord', 'l')
        .leftJoinAndSelect('l.user', 'u')
        .where(`(p.status = :s OR (p.status = 'draft' AND p."listForMe" IS NOT NULL AND p."filledAt" IS NULL)) AND p."removedAt" IS NULL`, { s: PropertyStatus.PENDING })
        .andWhere(seen ? `p."zoneId" = ANY(:zones)` : 'TRUE', { zones: seen })
        .andWhere(`NOT EXISTS (SELECT 1 FROM "site_visits" v WHERE v."propertyId" = p.id AND (v.status = ANY(:open) OR (v.status = 'done' AND (NOT p."changesNeedVisit" OR v."endedAt" > p."changesAskedAt"))))`, { open: OPEN_VISIT })
        .orderBy('p.sentAt', 'ASC', 'NULLS LAST')
        .take(100)
        .getMany(),
    ]);
    const now = new Date();
    const show = (rows: SiteVisit[]) => Promise.all(rows.map((v) => this.view(v)));
    const [suggested, toMove, unconfirmed, zones] = await Promise.all([
      show(open.filter((v) => v.status === S.SUGGESTED)),
      show(open.filter((v) => v.status === S.BOOKED && v.toMoveSince)),
      show(open.filter((v) => v.status === S.BOOKED && !v.toMoveSince && notConfirmed(v, now))),
      this.staff.allZones(),
    ]);
    const names = new Map(zones.map((z) => [z.id, z.name]));
    return {
      canAssign: powersOf(me).includes('assign'),
      suggested,
      toMove,
      notConfirmed: unconfirmed,
      toBook: homes.map((p) => ({
        home: { id: p.id, status: p.status, title: p.title, listingType: p.listingType, flat: p.flat, address: p.address, street: p.street, lga: p.lga, state: p.state },
        landlord: personName(p.landlord?.user),
        zone: names.get(p.zoneId ?? '') ?? null,
        since: p.sentAt ?? p.updatedAt,
      })),
    };
  }

  // ─── Choosing who goes ───────────────────────────────────

  /** Days, times and people for a visit, or for a home that has none yet. */
  async options(user: Users, of: { visitId?: string; propertyId?: string }) {
    const v = of.visitId ? await this.find(of.visitId) : null;
    const home = v?.property ?? (await this.homes.findOne({ where: { id: of.propertyId }, relations: ['landlord', 'landlord.user'] }));
    if (!home) throw new NotFoundException('Home not found');
    const zoneId = v?.zoneId ?? home.zoneId;
    await this.staff.must(user, 'assign', zoneId);
    if (!zoneId) throw new BadRequestException("We can't tell which zone this home is in. Fix its address first.");
    const also = [v?.suggestedDay ? dayOf(v.suggestedDay) : null, v?.startsAt ? dayIn(v.startsAt) : null].filter((d): d is string => !!d);
    const zone = await this.staff.zone(zoneId);
    return { zone: zone?.name ?? null, minutes: v?.minutes ?? visitFor(home).minutes, ...(await this.rota.people(zoneId, v?.minutes ?? visitFor(home).minutes, { visitId: v?.id, also })) };
  }

  /** A lead sets the time and the person: answers a suggestion, or moves a visit. */
  async place(user: Users, id: string, dto: PlaceVisitDto) {
    const v = await this.find(id);
    const me = await this.staff.must(user, 'assign', v.zoneId);
    const start = new Date(dto.startsAt);
    const { visit, before } = await this.rota.one(async (m) => {
      const now = await m.findOneByOrFail(SiteVisit, { id });
      if (now.status !== S.SUGGESTED && now.status !== S.BOOKED) throw new ConflictException('This visit has already changed. Reload the page.');
      const person = await this.rota.mustBeFree(m, dto.staffId, now.zoneId, start, now.minutes, id);
      const old = { ...now };
      const sameTime = now.startsAt?.getTime() === start.getTime();
      const samePerson = now.staffId === person.userId;
      if (sameTime && samePerson && !now.toMoveSince) return { visit: now, before: null };
      Object.assign(now, {
        status: S.BOOKED, startsAt: start, staffId: person.userId, staffSince: new Date(), wasStaffId: sameTime && !samePerson ? old.staffId : null,
        gotItAt: person.userId === me.userId ? new Date() : null, nudgedAt: null, toMoveSince: null, dayBeforeToldAt: null, hourBeforeToldAt: null,
      });
      return { visit: await m.save(SiteVisit, now), before: old };
    });
    if (before) {
      if (before.status === S.SUGGESTED) void this.notices.booked(visit, { fromSuggestion: true });
      else if (visit.wasStaffId) void this.notices.personChanged(visit, before.staffId);
      else {
        if (before.staffId !== visit.staffId) void this.notices.staffFreed(before as SiteVisit, 'It was moved to another time.');
        void this.notices.booked(visit, { moved: true });
      }
      await this.log(me, v, `Booked the visit for ${whenInLagos(start)}`);
    }
    return this.view(await this.find(id));
  }

  /** A lead calls a visit off. Whoever shows the home picks a new time. */
  async cancel(user: Users, id: string, why: string) {
    const v = await this.find(id);
    const me = await this.staff.must(user, 'assign', v.zoneId);
    const done = await this.visits.update({ id, status: In([S.BOOKED, S.SUGGESTED]) }, { status: S.CANCELLED, cancelReason: 'tucasa', result: why, endedAt: new Date() });
    if (!done.affected) throw new ConflictException('This visit has already changed. Reload the page.');
    void this.notices.calledOff(v, /[.!?]$/.test(why) ? why : `${why}.`);
    await this.log(me, v, 'Cancelled the visit', why);
    return this.view(await this.find(id));
  }

  /** A lead books for a landlord who hasn't. */
  async bookFor(user: Users, dto: BookForHomeDto) {
    const home = await this.homes.findOne({ where: { id: dto.propertyId }, relations: ['landlord', 'landlord.user'] });
    if (!home || home.removedAt) throw new NotFoundException('Home not found');
    const me = await this.staff.must(user, 'assign', home.zoneId);
    if ((home.status !== PropertyStatus.PENDING && !toBeListed(home)) || !home.zoneId) throw new BadRequestException("This home isn't waiting for a visit");
    const start = new Date(dto.startsAt);
    const visit = await this.rota.one(async (m) => {
      if (await m.exists(SiteVisit, { where: { propertyId: home.id, status: In(OPEN_VISIT) } })) throw new ConflictException('This home already has a visit');
      const person = await this.rota.mustBeFree(m, dto.staffId, home.zoneId!, start, visitFor(home).minutes);
      return m.save(SiteVisit, m.create(SiteVisit, {
        propertyId: home.id, zoneId: home.zoneId!, status: S.BOOKED, ...visitFor(home), startsAt: start, staffId: person.userId, staffSince: new Date(),
        gotItAt: person.userId === me.userId ? new Date() : null, bookedById: me.userId, shownBy: home.listedById ? 'agent' : (home.listForMe?.shownBy ?? 'landlord'), showerName: home.listForMe?.showerName ?? null, showerPhone: home.listForMe?.showerPhone ?? null,
      }));
    });
    void this.notices.booked(visit, { fromSuggestion: true });
    const v = await this.find(visit.id);
    await this.log(me, v, `Booked a visit for ${whenInLagos(start)}`);
    return this.view(v);
  }

  /** Support wants a live home looked at once more. A lead answers it like a suggested time. */
  async lookAgain(user: Pick<Users, 'id'>, home: Property, note: string): Promise<SiteVisit> {
    const { zoneId } = home;
    if (!zoneId) throw new BadRequestException("We can't tell which zone this home is in. Fix its address first.");
    if (!stillWanted({ kind: 'again', property: home })) throw new BadRequestException("This home isn't live any more");
    const shownBy = (await this.notices.runBy(home.id)) ? 'agent' : 'landlord';
    const visit = await this.rota.one(async (m) => {
      if (await m.exists(SiteVisit, { where: { propertyId: home.id, status: In(OPEN_VISIT) } })) throw new ConflictException('A visit to this home is already being arranged');
      return m.save(SiteVisit, m.create(SiteVisit, { propertyId: home.id, zoneId, status: S.SUGGESTED, kind: 'again', minutes: CHECK_MINUTES, bookedById: user.id, shownBy, note }));
    });
    void this.notices.suggested(visit);
    return visit;
  }

  // ─── Going ───────────────────────────────────────────────

  private async mineToDo(user: Users, id: string, from: S[]): Promise<{ me: StaffMember; v: SiteVisit }> {
    const [me, v] = [await this.staff.of(user), await this.find(id)];
    if (v.staffId !== me.userId) throw new ConflictException('Someone else is going on this visit now');
    if (!from.includes(v.status)) throw new ConflictException('This visit has already changed. Reload the page.');
    return { me, v };
  }

  private async step(v: SiteVisit, from: S[], changes: Partial<SiteVisit>) {
    const done = await this.visits.update({ id: v.id, staffId: v.staffId!, status: In(from) }, changes as object);
    if (!done.affected) throw new ConflictException('This visit has already changed. Reload the page.');
    return this.view(await this.find(v.id), { full: true, me: v.staffId! });
  }

  /** "Got it", from the person going. */
  async gotIt(user: Users, id: string) {
    const { v } = await this.mineToDo(user, id, [S.BOOKED]);
    return this.step(v, [S.BOOKED], { gotItAt: v.gotItAt ?? new Date() });
  }

  /** A lead rang them and they said yes. */
  async confirmFor(user: Users, id: string) {
    const v = await this.find(id);
    const me = await this.staff.must(user, 'assign', v.zoneId);
    if (v.status !== S.BOOKED) throw new ConflictException('This visit has already changed. Reload the page.');
    await this.visits.update({ id, status: S.BOOKED }, { gotItAt: new Date() });
    await this.log(me, v, 'Marked the visit confirmed after a call');
    return this.view(await this.find(id));
  }

  /** Sends the code they'll say at the gate. */
  async setOff(user: Users, id: string) {
    const { v } = await this.mineToDo(user, id, [S.BOOKED]);
    if (dayIn(v.startsAt!) !== todayInLagos()) throw new BadRequestException('You can set off on the day of the visit');
    const out = await this.step(v, [S.BOOKED], { status: S.ON_THE_WAY, onTheWayAt: new Date(), gotItAt: v.gotItAt ?? new Date(), code: String(randomInt(1000, 10_000)) });
    void this.visits.findOneByOrFail({ id }).then((x) => this.notices.onTheWay(x));
    return out;
  }

  async start(user: Users, id: string) {
    const { v } = await this.mineToDo(user, id, [S.ON_THE_WAY]);
    return this.step(v, [S.ON_THE_WAY], { status: S.STARTED, startedAt: new Date() });
  }

  async missed(user: Users, id: string, dto: MissedSiteVisitDto) {
    const { me, v } = await this.mineToDo(user, id, [S.ON_THE_WAY, S.STARTED]);
    const out = await this.step(v, [S.ON_THE_WAY, S.STARTED], {
      status: S.MISSED, endedAt: new Date(), missedReason: dto.reason, missedCalled: dto.called, result: dto.note || null, seenLat: dto.lat ?? null, seenLng: dto.lng ?? null,
    });
    void this.notices.missed(v);
    await this.log(me, v, "Couldn't get in", dto.note);
    return out;
  }

  /** What they found. The home still waits for someone to approve it. */
  async record(user: Users, id: string, dto: RecordVisitDto, files: UploadedDocument[] = []) {
    const { me, v } = await this.mineToDo(user, id, [S.STARTED]);
    const wanted = checksFor(v.property!, v.kind);
    const said = new Map(dto.checks.map((c) => [c.key, c]));
    if (wanted.some((c) => !said.has(c.key))) throw new BadRequestException('Answer every check first');
    if (wanted.some((c) => !said.get(c.key)!.ok && !said.get(c.key)!.note)) throw new BadRequestException("Say what's wrong for each check that didn't pass");
    if (!files.length) throw new BadRequestException('Add at least one photo from the visit');
    const checks = wanted.map((c) => ({ ...c, ok: said.get(c.key)!.ok, ...(said.get(c.key)!.note && { note: said.get(c.key)!.note }) }));
    const photos = await this.photos.keep(`site-visits/${v.id}`, files);
    try {
      const out = await this.step(v, [S.STARTED], { status: S.DONE, endedAt: new Date(), checks, neighbour: dto.neighbour ?? null, photos, result: dto.note || null, seenLat: dto.lat ?? null, seenLng: dto.lng ?? null });
      await this.log(me, v, `Checked the home: ${checks.filter((c) => c.ok).length} of ${checks.length} passed`);
      return out;
    } catch (err) {
      await this.photos.remove(photos);
      throw err;
    }
  }

  // ─── Times ───────────────────────────────────────────────

  private clean(times: WeeklyTimes): WeeklyTimes {
    const out: WeeklyTimes = {};
    for (const [day, list] of Object.entries(times ?? {})) {
      if (!/^[1-7]$/.test(day) || !Array.isArray(list) || list.length > 12 || list.some((t) => typeof t !== 'string' || !TIME.test(t))) throw new BadRequestException('Pick times like 10:00');
      if (list.length) out[day] = [...new Set(list)].sort();
    }
    return out;
  }

  private async timesOf(m: StaffMember) {
    const [zones, off] = await Promise.all([this.staff.allZones(), this.staff.comingDaysOff()]);
    const seen = zonesSeen(m) ?? zones.map((z) => z.id);
    const monday = mondayOf(todayInLagos());
    const week = await this.visits.count({ where: { staffId: m.userId, status: In([...TAKES_TIME, S.DONE, S.MISSED]), startsAt: Between(at(monday, '00:00'), at(addDays(monday, 6), '23:59')) } });
    const mine = off.filter((o) => !o.userId ? !o.zoneId || seen.includes(o.zoneId) : o.userId === m.userId);
    const all = Array.from({ length: 7 }, (_, i) => addDays(monday, i)).reduce((n, day, i) => n + (mine.some((o) => dayOf(o.day) === day) ? 0 : (m.weeklyTimes?.[i + 1]?.length ?? 0)), 0);
    return {
      userId: m.userId,
      name: personName(m.user),
      role: roleName(m),
      zones: await this.staff.zoneNames(m),
      weeklyTimes: m.weeklyTimes ?? {},
      week: { times: all, booked: week, open: Math.max(0, all - week) },
      toMove: await this.visits.count({ where: { staffId: m.userId, status: S.BOOKED, toMoveSince: MoreThanOrEqual(new Date(0)) } }),
      daysOff: mine.map((o) => ({ id: o.id, day: dayOf(o.day), for: o.userId ? ('me' as const) : o.zoneId ? ('zone' as const) : ('all' as const) })),
    };
  }

  async myTimes(user: Users) {
    const me = await this.staff.of(user);
    const leads = (await Promise.all((me.zoneIds.length ? me.zoneIds : [null]).map((z) => this.staff.leadsOf(z)))).flat().filter((l) => l.userId !== me.userId);
    return { ...(await this.timesOf(me)), lead: personName(leads[0]?.user), feedPath: me.calendarToken ? `/staff/visits/feed/${me.calendarToken}.ics` : null };
  }

  /** Everyone's times, for Settings. */
  async team(user: Users) {
    const me = await this.staff.of(user);
    const seen = zonesSeen(me);
    const [everyone, zones, off] = await Promise.all([this.staff.everyone(), this.staff.allZones(), this.staff.comingDaysOff()]);
    const people = everyone.filter((m) => m.active && (m.role === 'ops' || Object.keys(m.weeklyTimes ?? {}).length) && (!seen || !m.zoneIds.length || m.zoneIds.some((z) => seen.includes(z))));
    return {
      canEdit: powersOf(me).includes('assign'),
      people: await Promise.all(people.map((m) => this.timesOf(m))),
      noVisits: off.filter((o) => !o.userId).map((o) => ({ id: o.id, day: dayOf(o.day), zone: zones.find((z) => z.id === o.zoneId)?.name ?? null })),
      zones: zones.filter((z) => !seen || seen.includes(z.id)).map(({ id, name }) => ({ id, name })),
    };
  }

  /** Leads look after the people in their own zones. */
  private async mayEdit(user: Users, person: StaffMember): Promise<StaffMember> {
    const me = await this.staff.of(user);
    if (me.userId === person.userId) return me;
    await this.staff.must(user, 'assign');
    if (!zonesSeen(me) || person.zoneIds.some((z) => covers(me, z))) return me;
    throw new BadRequestException('They work in another zone. Ask the Head of ops.');
  }

  async saveTimes(user: Users, personId: string, times: WeeklyTimes) {
    const person = await this.staff.person(personId);
    if (!person) throw new NotFoundException('Person not found');
    const me = await this.mayEdit(user, person);
    const before = person.weeklyTimes ?? {};
    person.weeklyTimes = this.clean(times);
    await this.members.update({ userId: personId }, { weeklyTimes: person.weeklyTimes });
    // Only times they had and now don't: a lead may have booked one that never was on the list.
    const gone = (v: SiteVisit) => {
      const [day, t] = [String(((new Date(`${dayIn(v.startsAt!)}T00:00:00Z`).getUTCDay() + 6) % 7) + 1), new Date(v.startsAt!.getTime() + 3_600_000).toISOString().slice(11, 16)];
      return !!before[day]?.includes(t) && !person.weeklyTimes[day]?.includes(t);
    };
    await this.giveAway(personId, gone);
    if (me.userId !== personId) {
      void this.notices.timesChanged(person, personName(me.user));
      await this.staff.log(me, { did: 'Changed the visit times', itemType: 'staff', itemId: personId, item: personName(person.user) });
    }
    return me.userId === personId ? this.myTimes(user) : this.timesOf(person);
  }

  async addDayOff(user: Users, dto: DayOffDto) {
    if (dto.day < todayInLagos()) throw new BadRequestException('Pick a day from today on');
    if (dto.zoneId) {
      const all = dto.zoneId === 'all';
      const me = await this.staff.must(user, all ? 'ops_staff' : 'assign', ...(all ? [] : [dto.zoneId]));
      if (!all && !(await this.staff.zone(dto.zoneId))) throw new NotFoundException('Zone not found');
      await this.keepDay({ day: dto.day, userId: null, zoneId: all ? null : dto.zoneId });
      const hit = await this.visits.find({ where: { status: S.BOOKED, startsAt: Between(at(dto.day, '00:00'), at(dto.day, '23:59')), ...(all ? {} : { zoneId: dto.zoneId }) } });
      for (const v of hit) await this.reassign(v.id);
      await this.staff.log(me, { did: `No visits on ${dto.day}`, itemType: 'setting', zoneId: all ? null : dto.zoneId });
      return { moved: hit.length };
    }
    const person = await this.staff.person(dto.userId ?? user.id);
    if (!person) throw new NotFoundException('Person not found');
    await this.mayEdit(user, person);
    await this.keepDay({ day: dto.day, userId: person.userId, zoneId: null });
    return { moved: await this.giveAway(person.userId, (v) => dayIn(v.startsAt!) === dto.day) };
  }

  private async keepDay(o: { day: string; userId: string | null; zoneId: string | null }) {
    await this.daysOff.createQueryBuilder().insert().values(o).orIgnore().execute();
  }

  async removeDayOff(user: Users, id: string) {
    const o = await this.daysOff.findOneBy({ id });
    if (!o) return { removed: true };
    if (o.userId) await this.mayEdit(user, (await this.staff.person(o.userId))!);
    else await this.staff.must(user, o.zoneId ? 'assign' : 'ops_staff', ...(o.zoneId ? [o.zoneId] : []));
    await this.daysOff.delete(id);
    return { removed: true };
  }

  /** Finds someone else for their booked visits. How many were touched. */
  private async giveAway(personId: string, which: (v: SiteVisit) => boolean): Promise<number> {
    const theirs = (await this.visits.find({ where: { staffId: personId, status: S.BOOKED, startsAt: MoreThanOrEqual(new Date()) }, order: { startsAt: 'ASC' } })).filter(which);
    for (const v of theirs) await this.reassign(v.id);
    return theirs.length;
  }

  /** Same day and time with someone else, or a lead's problem when nobody is free. */
  async reassign(visitId: string): Promise<void> {
    const out = await this.rota.one(async (m) => {
      const v = await m.findOneBy(SiteVisit, { id: visitId, status: S.BOOKED });
      if (!v?.startsAt) return null;
      const was = v.staffId;
      const person = await this.rota.pick(m, v.zoneId, v.startsAt, v.minutes, { visitId: v.id, not: was });
      if (!person) {
        if (v.toMoveSince) return null;
        v.toMoveSince = new Date();
        return { v: await m.save(v), was, found: false };
      }
      Object.assign(v, { staffId: person.userId, staffSince: new Date(), wasStaffId: was, gotItAt: null, nudgedAt: null, toMoveSince: null });
      return { v: await m.save(v), was, found: true };
    });
    if (out) void (out.found ? this.notices.personChanged(out.v, out.was) : this.notices.toMove(out.v));
  }

  // ─── Their own calendar ──────────────────────────────────

  async connect(user: Users) {
    const me = await this.staff.of(user);
    if (!me.calendarToken) await this.members.update({ userId: me.userId, calendarToken: IsNull() }, { calendarToken: randomBytes(24).toString('hex') });
    return this.myTimes(user);
  }

  async disconnect(user: Users) {
    const me = await this.staff.of(user);
    await this.members.update({ userId: me.userId }, { calendarToken: null });
    return this.myTimes(user);
  }

  async feed(token: string): Promise<string> {
    const m = /^[0-9a-f]{48}$/.test(token) ? await this.members.findOneBy({ calendarToken: token, active: true }) : null;
    if (!m) throw new NotFoundException('Calendar not found');
    const rows = await this.visits.find({ where: { staffId: m.userId, status: In([...TAKES_TIME, S.DONE]), startsAt: MoreThanOrEqual(new Date(Date.now() - 31 * 86_400_000)) }, relations: HOME });
    const events = await Promise.all(
      rows.map(async (v) => {
        const lets = await this.notices.lets(v, v.property!);
        const p = v.property!;
        return { id: `site-visit-${v.id}`, title: `TuCasa visit: ${theHome(p)}${lets.name ? `. ${lets.name} lets you in${lets.phone ? `, ${lets.phone}` : ''}` : ''}`, startsAt: v.startsAt!, minutes: v.minutes, place: [p.address, p.street, p.lga].filter(Boolean).join(', ') };
      }),
    );
    return calendarFeed('TuCasa visits', events);
  }

  private log(me: StaffMember, v: SiteVisit, did: string, why?: string | null) {
    return this.staff.log(me, { did, itemType: 'visit', itemId: v.id, item: theHome(v.property), zoneId: v.zoneId, why: why || null });
  }
}
