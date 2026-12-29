import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, IsNull, Not, Repository } from 'typeorm';
import { Users } from '@database/entities';
import { AgentAssignment, AssignmentStatus } from '@entities/agent/agent-assignment.entity';
import { Property, PropertyStatus as P } from '@entities/property/property.entity';
import { OPEN_VISIT, SiteVisit, SiteVisitStatus as S } from '@entities/site-visit/site-visit.entity';
import type { AnswerAddressDto, AskForChangesDto, TurnDownHomeDto } from '@/common/dto/site-visit.dto';
import { personName } from '@/common/utils/format';
import { AgentsService } from '@/modules/agents/agents.service';
import { theHome } from '@/modules/notifications/notification-words';
import { ListingFlowService } from '@/modules/properties/listing-flow.service';
import { StaffService } from '@/modules/staff/staff.service';
import { covers, powersOf, zonesSeen } from '@/modules/staff/staff-powers';
import { VisitDeskService } from './visit-desk.service';
import { VisitNoticesService } from './visit-notices.service';

/** Deciding whether a new home goes live. */
@Injectable()
export class HomeReviewService {
  constructor(
    @InjectRepository(Property) private readonly homes: Repository<Property>,
    @InjectRepository(SiteVisit) private readonly visits: Repository<SiteVisit>,
    private readonly staff: StaffService,
    private readonly agents: AgentsService,
    private readonly listings: ListingFlowService,
    private readonly desk: VisitDeskService,
    private readonly notices: VisitNoticesService,
  ) {}

  /** The visit that counts: the last one, unless they were asked to change things that need another look. */
  private goodVisit(home: Property, visits: SiteVisit[]): SiteVisit | null {
    return visits.find((v) => v.status === S.DONE && (!home.changesNeedVisit || (home.changesAskedAt && v.endedAt! > home.changesAskedAt))) ?? null;
  }

  async one(user: Users, id: string) {
    const me = await this.staff.of(user);
    const home = await this.homes.findOne({ where: { id }, relations: ['landlord', 'landlord.user', 'rentalConditions', 'rentalConditions.customFees', 'spaceOverview', 'area', 'amenities', 'media', 'rulesPreferences'] });
    if (!home) throw new NotFoundException('Home not found');
    if (!covers(me, home.zoneId)) await this.staff.must(user, 'home_checks', home.zoneId);
    const visits = await this.visits.find({ where: { propertyId: id }, relations: ['property', 'property.landlord', 'property.landlord.user', 'property.amenities', 'property.spaceOverview', 'property.area'], order: { createdAt: 'DESC' } });
    const [checks, zone, runs, lister] = await Promise.all([
      this.listings.landlordChecks(home),
      this.staff.zone(home.zoneId),
      this.agents.agentLookingAfter(id),
      home.listedById ? this.homes.manager.findOne(Users, { where: { id: home.listedById } }) : null,
    ]);
    const works = home.listedById
      ? await this.homes.manager.findOne(AgentAssignment, { where: { landlordId: home.landlordId, status: AssignmentStatus.ACTIVE, agent: { userId: home.listedById } }, relations: ['agent'] })
      : null;
    const good = this.goodVisit(home, visits);
    const open = visits.find((v) => OPEN_VISIT.includes(v.status)) ?? null;
    const show = open ?? good ?? visits[0] ?? null;
    const asked = visits.find((v) => v.status === S.DONE && v.neighbour) ?? null;
    const asker = asked && (await this.staff.person(asked.staffId));
    return {
      id: home.id,
      status: home.status,
      zone: zone && { id: zone.id, name: zone.name },
      sentAt: home.sentAt,
      verifiedAt: home.verifiedAt,
      changesAsked: home.changesAsked,
      changesAskedAt: home.changesAskedAt,
      changesNeedVisit: home.changesNeedVisit,
      turnedDownFor: home.turnedDownFor,
      living: home.living,
      /** What a neighbour said the last time we asked one. Another visit may be on its way. */
      neighbour: asked && { by: asker?.user ? personName(asker.user) : null, light: asked.neighbour!.light, rain: asked.neighbour!.rain },
      landlord: { userId: home.landlord.userId, name: personName(home.landlord.user), email: checks.email, phone: checks.phone, identity: checks.identity },
      listedBy: lister && { userId: lister.id, name: personName(lister), landlordApprovedAt: home.landlordApprovedAt, landlordChecks: works?.checksListings ?? true },
      agent: runs && { name: runs.name, pct: runs.commissionPct },
      pinned: home.latitude != null && home.longitude != null,
      visit: show && (await this.desk.view(show, { full: true })),
      missed: visits.filter((v) => v.status === S.MISSED).length,
      can: {
        decide: home.status === P.PENDING && powersOf(me).includes('home_checks') && covers(me, home.zoneId),
        assign: powersOf(me).includes('assign') && covers(me, home.zoneId),
      },
      /** What's still missing before it can go live. */
      stops: [...(checks.email && checks.phone && checks.identity ? [] : ['landlord' as const]), ...(good ? [] : ['visit' as const]), ...(home.status === P.PENDING && home.newPhotos ? ['photos' as const] : [])],
    };
  }

  private async forDecision(user: Users, id: string) {
    const home = await this.homes.findOne({ where: { id }, relations: ['landlord', 'landlord.user'] });
    if (!home || home.removedAt) throw new NotFoundException('Home not found');
    const me = await this.staff.must(user, 'home_checks', home.zoneId);
    if (home.status !== P.PENDING) throw new ConflictException('Someone has already decided on this home. Reload the page.');
    return { me, home };
  }

  async approve(user: Users, id: string) {
    const { me, home } = await this.forDecision(user, id);
    const [checks, visits] = await Promise.all([this.listings.landlordChecks(home), this.visits.find({ where: { propertyId: id }, order: { createdAt: 'DESC' } })]);
    if (!checks.email || !checks.phone || !checks.identity) throw new BadRequestException({ code: 'LANDLORD_NOT_CHECKED', message: "The landlord's email, phone and ID all have to be checked first" });
    if (!this.goodVisit(home, visits)) throw new BadRequestException({ code: 'NEEDS_VISIT', message: 'TuCasa has to see this home before it goes live' });
    const live = await this.homes.manager.transaction(async (m) => {
      const [row] = (await m.query(`SELECT "status", "newPhotos" FROM "property" WHERE "id" = $1 FOR UPDATE`, [id])) as Pick<Property, 'status' | 'newPhotos'>[];
      if (row?.status !== P.PENDING) throw new ConflictException('Someone has already decided on this home. Reload the page.');
      // They may have changed after staff opened the page.
      if (row.newPhotos) throw new ConflictException({ code: 'PHOTOS_CHANGED', message: 'The photos changed after our visit. Reload the page and check them first.' });
      return this.listings.goLive(id, me.userId, m);
    });
    void this.notices.live(live);
    await this.staff.log(me, { did: 'Approved the home', itemType: 'home', itemId: id, item: theHome(home), zoneId: home.zoneId });
    return this.one(user, id);
  }

  async askForChanges(user: Users, id: string, dto: AskForChangesDto) {
    const { me, home } = await this.forDecision(user, id);
    await this.decide(id, { status: P.DRAFT, changesAsked: dto.text, changesAskedAt: new Date(), changesNeedVisit: dto.needVisit });
    void this.notices.changes(await this.homes.findOneOrFail({ where: { id }, relations: ['landlord', 'landlord.user'] }));
    await this.staff.log(me, { did: 'Asked for changes', itemType: 'home', itemId: id, item: theHome(home), zoneId: home.zoneId, why: dto.text });
    return this.one(user, id);
  }

  /** They can fix it and send it again; TuCasa looks at it again then. */
  async turnDown(user: Users, id: string, dto: TurnDownHomeDto) {
    const { me, home } = await this.forDecision(user, id);
    await this.decide(id, { status: P.DRAFT, turnedDownFor: dto.reason, changesAsked: dto.message, changesAskedAt: new Date(), changesNeedVisit: true });
    void this.notices.turnedDown(home, dto.message);
    await this.staff.log(me, { did: 'Turned down the home', itemType: 'home', itemId: id, item: theHome(home), zoneId: home.zoneId, why: dto.message });
    return this.one(user, id);
  }

  private async decide(id: string, changes: Partial<Property>) {
    const done = await this.homes.update({ id, status: P.PENDING }, { ...changes, forYesSince: null, filledAt: null } as object);
    if (!done.affected) throw new ConflictException('Someone has already decided on this home. Reload the page.');
  }

  // ─── Moved pins ──────────────────────────────────────────

  /** Live homes whose landlord moved the gate, oldest first. */
  async movedPins(user: Users) {
    const me = await this.staff.must(user, 'home_checks');
    const seen = zonesSeen(me);
    const rows = await this.homes.find({ where: { newPin: Not(IsNull()), removedAt: IsNull(), ...(seen && { zoneId: In(seen) }) }, relations: ['landlord', 'landlord.user'] });
    return rows
      .map((p) => ({
        id: p.id, status: p.status, title: p.title, listingType: p.listingType, address: p.address, street: p.street, lga: p.lga, state: p.state, landlord: personName(p.landlord.user),
        now: { latitude: Number(p.latitude), longitude: Number(p.longitude) },
        next: { latitude: p.newPin!.latitude, longitude: p.newPin!.longitude },
        meters: p.newPin!.meters, movedAt: p.newPin!.movedAt,
      }))
      .sort((a, b) => a.movedAt.localeCompare(b.movedAt));
  }

  async answerPin(user: Users, id: string, yes: boolean) {
    const home = await this.homes.findOne({ where: { id }, relations: ['landlord', 'landlord.user'] });
    if (!home) throw new NotFoundException('Home not found');
    const me = await this.staff.must(user, 'home_checks', home.zoneId);
    if (!home.newPin) throw new ConflictException('This pin has already been answered. Reload the page.');
    const { latitude, longitude, meters, nearby } = home.newPin;
    await this.homes.update(id, { newPin: null, ...(yes && { latitude, longitude, checkedPin: { latitude, longitude }, ...(nearby && { nearby }) }) });
    void this.notices.pinAnswered(home, yes);
    await this.staff.log(me, { did: yes ? `Moved the pin ${meters} m` : 'Kept the old pin', itemType: 'home', itemId: id, item: theHome(home), zoneId: home.zoneId });
    return { moved: yes };
  }

  // ─── New addresses and photos ────────────────────────────

  /** Checked homes whose landlord changed the address or added photos, oldest first. One still to be approved is on the waiting list instead. */
  async changedHomes(user: Users) {
    const seen = zonesSeen(await this.staff.must(user, 'home_checks'));
    const inZones = { removedAt: IsNull(), status: Not(In([P.DRAFT, P.PENDING])), ...(seen && { zoneId: In(seen) }) };
    const rows = await this.homes.find({ where: [{ newAddress: Not(IsNull()), ...inZones }, { newPhotos: Not(IsNull()), ...inZones }], relations: ['landlord', 'landlord.user'] });
    const brief = (p: Property) => ({ id: p.id, status: p.status, title: p.title, listingType: p.listingType, address: p.address, street: p.street, lga: p.lga, state: p.state, landlord: personName(p.landlord.user) });
    const oldest = (a: { at: string }, b: { at: string }) => a.at.localeCompare(b.at);
    return {
      addresses: rows.filter((p) => p.newAddress).map((p) => ({ ...brief(p), at: p.newAddress!.movedAt })).sort(oldest),
      photos: rows.filter((p) => p.newPhotos).map((p) => ({ ...brief(p), at: p.newPhotos!.at, photos: p.newPhotos!.photos.length, videos: p.newPhotos!.videos.length })).sort(oldest),
    };
  }

  private async changed(user: Users, id: string) {
    const home = await this.homes.findOne({ where: { id }, relations: ['landlord', 'landlord.user'] });
    if (!home || home.removedAt) throw new NotFoundException('Home not found');
    return { home, me: await this.staff.must(user, 'home_checks', home.zoneId) };
  }

  /** Saves an answer, unless the landlord changed it again since staff looked. */
  private async answer(id: string, column: 'newAddress' | 'newPhotos', key: 'movedAt' | 'at', at: string, set: object) {
    const done = await this.homes.createQueryBuilder().update().set(set).where(`"id" = :id AND "${column}"->>'${key}' = :at`, { id, at }).execute();
    if (!done.affected) throw new ConflictException('This has changed since you opened it. Reload the page.');
  }

  async answerAddress(user: Users, id: string, { yes, at }: AnswerAddressDto) {
    const { home, me } = await this.changed(user, id);
    if (!home.newAddress) throw new ConflictException('This address has already been answered. Reload the page.');
    const { movedAt: _at, byId: _by, ...next } = home.newAddress;
    const zone = yes ? await this.listings.mustBeOpen(next as Property, 'Keep the current address for now.') : null;
    await this.answer(id, 'newAddress', 'movedAt', at, { newAddress: null, ...(zone && { ...next, zoneId: zone.id }) });
    void this.notices.addressAnswered(home, yes);
    await this.staff.log(me, { did: yes ? 'Accepted the new address' : 'Kept the old address', itemType: 'home', itemId: id, item: theHome(home), zoneId: home.zoneId });
    return { changed: yes };
  }

  /** Someone looked at the new photos and they're fine. */
  async photosSeen(user: Users, id: string, at: string) {
    const { home, me } = await this.changed(user, id);
    if (!home.newPhotos) throw new ConflictException('Someone has already checked these photos. Reload the page.');
    await this.answer(id, 'newPhotos', 'at', at, { newPhotos: null });
    await this.staff.log(me, { did: 'Checked the new photos', itemType: 'home', itemId: id, item: theHome(home), zoneId: home.zoneId });
    return { checked: true };
  }

  /** Homes waiting for TuCasa in my zones, with where each one is up to. */
  async waiting(user: Users) {
    const me = await this.staff.of(user);
    const seen = zonesSeen(me);
    const rows = await this.homes.find({
      where: { status: P.PENDING, ...(seen && { zoneId: In(seen) }) },
      relations: ['landlord', 'landlord.user', 'media'],
      order: { sentAt: 'ASC' },
      take: 200,
    });
    const visits = rows.length ? await this.visits.find({ where: { propertyId: In(rows.map((r) => r.id)) }, order: { createdAt: 'DESC' } }) : [];
    return rows
      .filter((p) => !p.removedAt)
      .map((p) => {
        const theirs = visits.filter((v) => v.propertyId === p.id);
        const open = theirs.find((v) => OPEN_VISIT.includes(v.status));
        const state = open ? (open.status === S.SUGGESTED ? 'suggested' : 'visit_booked') : this.goodVisit(p, theirs) ? 'to_decide' : 'needs_visit';
        return {
          id: p.id, title: p.title, listingType: p.listingType, address: p.address, street: p.street, lga: p.lga, state: p.state, price: Number(p.price), zoneId: p.zoneId,
          image: p.media?.imageUrls?.[0] ?? null, landlord: personName(p.landlord?.user), sentAt: p.sentAt, step: state, visitAt: open?.startsAt ?? null,
        };
      });
  }
}
