import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { assertNotBlocked } from './blocked-address';
import { DataSource, EntityManager, In, IsNull, Not } from 'typeorm';
import { Role, Users } from '@database/entities';
import { AgentAssignment, AssignmentStatus } from '@entities/agent/agent-assignment.entity';
import { AgentStatus } from '@entities/agent/agent-profile.entity';
import { Landlord, LandlordType } from '@entities/landlord/landlord.entity';
import { LandlordVerification, VerificationStatus } from '@entities/landlord/landlord-verification.entity';
import { takenDownHomes } from '@/modules/viewings/taken-down';
import { Property, PropertyStatus as P, type AgentChange, type NewPin, type Pin } from '@entities/property/property.entity';
import { SiteVisit, SiteVisitStatus } from '@entities/site-visit/site-visit.entity';
import { personName } from '@/common/utils/format';
import { WordingService } from '@/modules/agreements/wording.service';
import { includeNewHome } from '@/modules/agents/new-home';
import { capital, theHome } from '@/modules/notifications/notification-words';
import { TenantNewsService } from '@/modules/notifications/tenant-news.service';
import { NotificationsService } from '@/modules/notifications/notifications.service';
import { kmBetween } from '@/modules/search/search-match';
import { StaffService } from '@/modules/staff/staff.service';

/** Taken down and put back within this long isn't a new home, so nobody is told again. */
const RELISTED_AFTER_MS = 14 * 86_400_000;
/** Smaller moves than this go live straight away. */
export const CHECK_MOVES_OVER_METERS = 200;
/** It's with TuCasa now, so an earlier wait for its landlord's yes is over. */
export const NO_YES_NEEDED = { listForMe: null, filledAt: null, forYesSince: null, editedAfterFillAt: null };
const NOTHING_SENT_BACK = { sentBackAt: null, sentBackAbout: null, sentBackNote: null };

/** Where a home's pin is now. */
export const pinOf = (h: Pick<Property, 'latitude' | 'longitude'>): Pin | null => (h.latitude == null || h.longitude == null ? null : { latitude: Number(h.latitude), longitude: Number(h.longitude) });

export const metersBetween = (a: Pin, b: Pin) => Math.round(kmBetween(a, b) * 1000);

/** Copies every column of a home's row to another home, with a new id. */
async function copyRow(m: EntityManager, table: string, key: string, from: string, to: string) {
  const cols = ((await m.query(`SELECT column_name AS c FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = $1`, [table])) as { c: string }[])
    .map((r) => r.c)
    .filter((c) => !['id', key, 'createdAt', 'updatedAt', 'blockedDates', 'blockedWhy', 'feeChangedAt'].includes(c))
    .map((c) => `"${c}"`);
  await m.query(`INSERT INTO "${table}" ("${key}", ${cols.join(', ')}) SELECT $2, ${cols.join(', ')} FROM "${table}" WHERE "${key}" = $1`, [from, to]);
}

/** An agent who only looks after some of the landlord's homes gets this one too. */
async function cover(m: EntityManager, a: AgentAssignment, homeId: string) {
  if (a.propertyIds?.length) await m.query(`UPDATE "agent_assignment" SET "propertyIds" = array_append("propertyIds", $2::uuid) WHERE "id" = $1`, [a.id, homeId]);
}

/**
 * How a home gets from a draft to live: an agent's listing waits for its landlord first (unless the
 * landlord said not to), then TuCasa sees the home, then it goes live.
 */
@Injectable()
export class ListingFlowService {
  constructor(
    private readonly ds: DataSource,
    private readonly wording: WordingService,
    private readonly staff: StaffService,
    private readonly notifications: NotificationsService,
    private readonly news: TenantNewsService,
  ) {}

  private repo = () => this.ds.getRepository(Property);

  async find(id: string): Promise<Property> {
    const home = await this.repo().findOne({ where: { id }, relations: ['landlord', 'landlord.user'] });
    if (!home || home.removedAt) throw new NotFoundException('Home not found');
    return home;
  }

  /** This person's live work for a landlord, when they may list homes. */
  async listsFor(userId: string, landlordId: string): Promise<AgentAssignment | null> {
    const a = await this.ds.getRepository(AgentAssignment).findOne({ where: { landlordId, status: AssignmentStatus.ACTIVE, agent: { userId, status: AgentStatus.ACTIVE } }, relations: ['agent'] });
    return a?.permissions?.listings ? a : null;
  }

  /** Called once a home is filled in, by its landlord, their agent or TuCasa. */
  async send(id: string, by: Pick<Users, 'id' | 'role'>): Promise<Property> {
    const home = await this.find(id);
    // Saving changes to a home that's live or lived in doesn't send it round again.
    if (home.status === P.RENTED || home.status === P.PUBLISHED) return home;
    if (home.status === P.PENDING) return home;
    await this.mustNotBeDown(id);
    const isLandlord = home.landlord.userId === by.id;
    if (isLandlord || by.role === Role.ADMIN) return this.toTucasa(home, by.id, isLandlord);
    const works = await this.listsFor(by.id, home.landlordId);
    if (!works) throw new ForbiddenException("This landlord hasn't let you list homes");
    const zone = await this.mustBeOpen(home);
    if (!works.checksListings) {
      const sent = await this.toTucasa(home, by.id, false);
      void this.tellLandlord(home, `straight:${Date.now()}`, `${await this.nameOf(by.id)} sent ${theHome(home)} to TuCasa for you. You can pull it back until TuCasa decides.`, 'See the home');
      return sent;
    }
    await this.repo().update(id, { status: P.DRAFT, zoneId: zone.id, forLandlordSince: new Date(), landlordNudges: 0, ...NOTHING_SENT_BACK, listedById: home.listedById ?? by.id });
    void this.tellLandlord(home, `check:${Date.now()}`, `${await this.nameOf(by.id)} listed ${theHome(home)} for you. Check it before TuCasa does.`, 'Check it');
    return this.find(id);
  }

  async mustNotBeDown(id: string, m: EntityManager = this.ds.manager) {
    if ((await takenDownHomes(m, [id])).size)
      throw new ConflictException({ code: 'HOME_TAKEN_DOWN', message: "TuCasa took this home down, so it can't go live. The home's page says why." });
  }

  /** Where homes can be listed now, for the address step. */
  async areas() {
    return (await this.staff.allAreas()).filter((a) => !a.paused).map(({ id, name, state, places, wholeState }) => ({ id, name, state, places, wholeState }));
  }

  async mustBeOpen(home: Pick<Property, 'address' | 'street' | 'lga' | 'state' | 'flat'>, otherwise = "The home is saved as a draft, and we'll tell you when we open there.") {
    await assertNotBlocked(this.ds.manager, home);
    const { zone, area } = await this.staff.placeOf(home);
    if (!zone || !area || area.paused) {
      const place = home.lga ?? home.state ?? 'this area';
      throw new BadRequestException({ code: 'AREA_NOT_OPEN', message: `TuCasa isn't open in ${place} yet. ${otherwise}` });
    }
    return zone;
  }

  /** Where the landlord's own checks are. */
  async landlordChecks(home: Pick<Property, 'landlordId'> & { landlord: { user?: Users } }) {
    const v = await this.ds.getRepository(LandlordVerification).findOne({ where: { landlordId: home.landlordId } });
    const u = home.landlord.user;
    const id = v?.identityVerificationStatus;
    const checked = id === VerificationStatus.VERIFIED;
    const sent = checked || (id === VerificationStatus.PENDING && !!v?.identityDocumentUrl);
    // Agencies also show their CAC certificate.
    const agency = (await this.ds.getRepository(Landlord).findOne({ where: { id: home.landlordId }, select: { id: true, type: true } }))?.type === LandlordType.AGENCY;
    const cac = v?.cacStatus ?? 'none';
    const identity = checked && (!agency || cac === 'verified');
    return {
      email: !!u?.emailVerified,
      phone: v?.phoneVerificationStatus === VerificationStatus.VERIFIED || !!u?.phoneNumberVerified,
      identity,
      identityWaiting: !identity && sent && (!agency || cac === 'verified' || cac === 'pending'),
      agency,
    };
  }

  private async toTucasa(home: Property, byUserId: string, byLandlord: boolean): Promise<Property> {
    await this.mustNotBeDown(home.id);
    await this.wording.mustHaveAgreedOnce(home.landlordId, byUserId);
    const zone = await this.mustBeOpen(home);
    const c = await this.landlordChecks(home);
    if (!c.email || !c.phone || !(c.identity || c.identityWaiting)) {
      throw new BadRequestException({
        code: 'CHECKS_NEEDED',
        message: byLandlord ? `Confirm your email, phone number and ID${c.agency ? ', and send your CAC certificate,' : ''} first` : "The landlord's email, phone number and ID have to be checked first",
      });
    }
    const approved = byLandlord && home.listedById ? { landlordApprovedAt: new Date() } : {};
    if (!c.identity) {
      await this.repo().update(home.id, { status: P.DRAFT, forIdCheckSince: new Date(), forLandlordSince: null, zoneId: zone.id, ...NOTHING_SENT_BACK, ...approved });
      return this.find(home.id);
    }
    // TuCasa has seen it, and nothing says it has to look again.
    if (home.verifiedAt && home.status === P.INACTIVE && !home.turnedDownFor && !home.changesAsked && !home.changesNeedVisit) return this.goLive(home.id);
    await this.repo().update(home.id, {
      status: P.PENDING, zoneId: zone.id, sentAt: new Date(), forLandlordSince: null, forIdCheckSince: null, ...NOTHING_SENT_BACK,
      changesAsked: null, turnedDownFor: null, visitNudges: 0, ...NO_YES_NEEDED, ...approved,
    });
    return this.find(home.id);
  }

  /** The landlord's ID passed: what they'd already sent goes to TuCasa now. */
  async sendChecked(): Promise<void> {
    const waiting = await this.repo().find({ where: { status: P.DRAFT, forIdCheckSince: Not(IsNull()), removedAt: IsNull() }, relations: ['landlord', 'landlord.user'] });
    for (const home of waiting) {
      if (!(await this.landlordChecks(home)).identity) continue;
      const done = await this.repo().update({ id: home.id, status: P.DRAFT, forIdCheckSince: Not(IsNull()) }, { status: P.PENDING, sentAt: new Date(), forIdCheckSince: null, changesAsked: null, turnedDownFor: null, visitNudges: 0, ...NO_YES_NEEDED });
      if (done.affected) await this.tellLandlord(home, `id-checked:${Date.now()}`, `Your ID is checked, so ${theHome(home)} is with TuCasa now. Pick a time for our visit.`, 'Pick a time', '/visit');
    }
  }

  /** TuCasa said yes. `staffId` is who decided; leave it out for a home that was already checked. */
  async goLive(id: string, staffId?: string, m: EntityManager = this.ds.manager): Promise<Property> {
    await this.mustNotBeDown(id, m);
    const home = await m.findOneOrFail(Property, { where: { id }, relations: ['landlord', 'landlord.user'] });
    const fresh = !home.publishedAt || Date.now() - home.publishedAt.getTime() > RELISTED_AFTER_MS;
    await m.update(Property, id, {
      status: P.PUBLISHED, changesAsked: null, forLandlordSince: null, forIdCheckSince: null, landlordNudges: 0, changesNeedVisit: false, turnedDownFor: null, editedAfterFillAt: null,
      ...(fresh && { publishedAt: new Date() }),
      ...(staffId && { verifiedAt: new Date(), verifiedBy: staffId, checkedPin: pinOf(home), newPhotos: null }),
    });
    await includeNewHome(m, home);
    return m.findOneOrFail(Property, { where: { id }, relations: ['landlord', 'landlord.user'] });
  }

  // ─── What the landlord says about an agent's listing ─────

  private async mineToCheck(id: string, userId: string): Promise<Property> {
    const home = await this.find(id);
    if (home.landlord.userId !== userId) throw new NotFoundException('Home not found');
    if (!home.forLandlordSince || home.status !== P.DRAFT) throw new ConflictException("This home isn't waiting for you any more. Reload the page.");
    return home;
  }

  private landlordName = (home: Property) => personName(home.landlord.user) ?? 'The landlord';

  async approve(id: string, userId: string): Promise<Property> {
    const home = await this.mineToCheck(id, userId);
    const sent = await this.toTucasa(home, userId, true);
    const booked = await this.ds.getRepository(SiteVisit).exists({ where: { propertyId: id, status: In([SiteVisitStatus.BOOKED, SiteVisitStatus.SUGGESTED]) } });
    void this.tellAgent(home, `approved:${Date.now()}`, `${this.landlordName(home)} approved ${theHome(home)}.${booked ? ' TuCasa visits at the time you picked.' : ' Pick a time for TuCasa to visit.'}`, booked ? 'See the home' : 'Pick a time', booked ? '' : '/visit');
    return sent;
  }

  async sendBack(id: string, userId: string, dto: { about?: string[]; note: string }): Promise<Property> {
    const home = await this.mineToCheck(id, userId);
    await this.repo().update(id, { forLandlordSince: null, sentBackAt: new Date(), sentBackAbout: dto.about?.length ? dto.about : null, sentBackNote: dto.note });
    void this.tellAgent(home, `sent-back:${Date.now()}`, `${this.landlordName(home)} sent back ${theHome(home)}: ${dto.note}`, 'Fix it');
    return this.find(id);
  }

  /** The agent keeps it as a draft, or deletes it. */
  async dontList(id: string, userId: string, note: string): Promise<Property> {
    const home = await this.mineToCheck(id, userId);
    await this.repo().update(id, { forLandlordSince: null, sentBackAt: new Date(), sentBackAbout: null, sentBackNote: note, turnedDownFor: 'landlord' });
    void this.tellAgent(home, `not-listed:${Date.now()}`, `${this.landlordName(home)} doesn't want ${theHome(home)} listed: ${note}`, 'See the home');
    return this.find(id);
  }

  /** The landlord takes back a home their agent sent straight to TuCasa. It becomes their own draft. */
  async pullBack(id: string, userId: string): Promise<Property> {
    const home = await this.find(id);
    if (home.landlord.userId !== userId) throw new NotFoundException('Home not found');
    const done = await this.repo().update({ id, status: P.PENDING }, { status: P.DRAFT, listedById: null, sentAt: null, takenFromId: home.listedById, takenAt: new Date() });
    if (!done.affected) throw new ConflictException("TuCasa has already decided on this home, so it can't be pulled back.");
    void this.tellAgent(home, `pulled:${Date.now()}`, `${this.landlordName(home)} pulled ${theHome(home)} back from TuCasa. It's their draft now.`, 'See what happened');
    return this.find(id);
  }

  /** The landlord fixes a home their agent listed themselves. */
  async takeOver(id: string, userId: string): Promise<Property> {
    const home = await this.find(id);
    if (home.landlord.userId !== userId) throw new NotFoundException('Home not found');
    if (home.status !== P.DRAFT) throw new ConflictException('This home has already changed. Reload the page.');
    await this.repo().update(id, { listedById: null, forLandlordSince: null, ...NOTHING_SENT_BACK, takenFromId: home.listedById, takenAt: new Date() });
    void this.tellAgent(home, `taken:${Date.now()}`, `${this.landlordName(home)} is finishing ${theHome(home)} themselves. It's their draft now.`, 'See what happened');
    return this.find(id);
  }

  /** The agent takes back a home the landlord hasn't looked at yet. */
  async withdraw(id: string, userId: string): Promise<Property> {
    const home = await this.find(id);
    if (home.listedById !== userId) throw new NotFoundException('Home not found');
    const done = await this.repo().update({ id, forLandlordSince: Not(IsNull()) }, { forLandlordSince: null });
    if (!done.affected) throw new ConflictException('The landlord has already answered. Reload the page.');
    return this.find(id);
  }

  // ─── Changing a home that's already live ─────────────────

  /** With "I check it first", an agent's changes wait for the landlord. Otherwise they go live now. */
  async askToChange(id: string, userId: string, dto: Omit<AgentChange, 'byId' | 'at'>): Promise<Property> {
    const home = await this.find(id);
    const works = await this.listsFor(userId, home.landlordId);
    if (!works || (works.propertyIds?.length && !works.propertyIds.includes(id))) throw new ForbiddenException("This landlord hasn't let you change their listings");
    if (home.status !== P.PUBLISHED && home.status !== P.INACTIVE) throw new ConflictException("This home can't be changed right now");
    const { price, feeKobo, description, note } = dto;
    if (price === undefined && feeKobo === undefined && description === undefined) throw new BadRequestException('Change something first');
    const change: AgentChange = { price, feeKobo, description, note, byId: userId, at: new Date().toISOString() };
    if (!works.checksListings) {
      await this.apply(home, change);
      void this.tellLandlord(home, `changed:${Date.now()}`, `${await this.nameOf(userId)} changed ${theHome(home)}. The changes are live.`, 'See the home');
      return this.find(id);
    }
    await this.repo().update(id, { agentChange: change as never });
    void this.tellLandlord(home, `change:${Date.now()}`, `${await this.nameOf(userId)} changed ${theHome(home)}. The changes go live once you approve.`, 'Check the changes');
    return this.find(id);
  }

  async answerChange(id: string, userId: string, yes: boolean, note?: string): Promise<Property> {
    const home = await this.find(id);
    if (home.landlord.userId !== userId) throw new NotFoundException('Home not found');
    const change = home.agentChange;
    if (!change) throw new ConflictException('These changes have already been answered. Reload the page.');
    if (yes) await this.apply(home, change);
    else await this.repo().update(id, { agentChange: null });
    void this.notifications.tell(change.byId, {
      key: `listing:${id}:change-answer:${Date.now()}`,
      text: yes ? `${this.landlordName(home)} approved your changes to ${theHome(home)}. They're live.` : `${this.landlordName(home)} didn't approve your changes to ${theHome(home)}${note ? `: ${note}` : '.'}`,
      link: { label: 'See the home', href: `/properties/${id}` },
      hosts: true,
    });
    return this.find(id);
  }

  private async apply(home: Property, c: AgentChange) {
    await this.ds.transaction(async (m) => {
      await m.update(Property, home.id, { agentChange: null, ...(c.price !== undefined && { price: c.price }) });
      if (c.description !== undefined) await m.query(`UPDATE "space_overview" SET "description" = $2, "updatedAt" = now() WHERE "propertyId" = $1`, [home.id, c.description]);
      if (c.feeKobo !== undefined) {
        await m.query(
          `INSERT INTO "viewing_settings" ("propertyId", "feeKobo", "feeChangedAt") VALUES ($1, $2, now())
           ON CONFLICT ("propertyId") DO UPDATE SET "feeKobo" = $2, "feeChangedAt" = now() WHERE "viewing_settings"."feeKobo" <> $2`,
          [home.id, c.feeKobo],
        );
      }
    });
    if (c.price !== undefined && Number(home.price) && Number(home.price) !== c.price) void this.news.priceChanged(home.id, Number(home.price), c.price);
  }

  // ─── Moving the pin of a checked home ────────────────────

  /**
   * Nothing to check for a home TuCasa hasn't seen yet. Elsewhere, tenants keep the old spot until
   * Ops looks. Measured from the spot TuCasa last agreed to, so many small moves count together.
   */
  pinToCheck(home: Property, to: { latitude?: number; longitude?: number }, byId: string): NewPin | null {
    const from = home.checkedPin ?? pinOf(home);
    if (!home.verifiedAt || !from || (to.latitude == null && to.longitude == null)) return null;
    const next = { latitude: to.latitude ?? Number(home.latitude ?? from.latitude), longitude: to.longitude ?? Number(home.longitude ?? from.longitude) };
    const meters = metersBetween(from, next);
    return meters > CHECK_MOVES_OVER_METERS ? { ...next, meters, movedAt: new Date().toISOString(), byId } : null;
  }

  async cancelPin(id: string): Promise<Property> {
    await this.repo().update(id, { newPin: null });
    return this.find(id);
  }

  /** The landlord keeps the address tenants see now. */
  async cancelAddress(id: string): Promise<Property> {
    await this.repo().update(id, { newAddress: null });
    return this.find(id);
  }

  /** An agent starts a home for a landlord. */
  async startFor(landlordId: string, by: Users, dto: Partial<Property>): Promise<Property> {
    const works = await this.listsFor(by.id, landlordId);
    if (!works) throw new ForbiddenException("This landlord hasn't let you list homes");
    const id = await this.ds.transaction(async (m) => {
      const home = await m.save(Property, m.create(Property, { ...dto, landlordId, listedById: by.id, status: P.DRAFT }));
      await cover(m, works, home.id);
      return home.id;
    });
    return this.find(id);
  }

  // ─── Asking to list ──────────────────────────────────────

  private async assignment(id: string): Promise<AgentAssignment> {
    const a = await this.ds.getRepository(AgentAssignment).findOne({ where: { id, status: AssignmentStatus.ACTIVE }, relations: ['agent', 'agent.user', 'landlord', 'landlord.user'] });
    if (!a) throw new NotFoundException('That work has ended');
    return a;
  }

  async askToList(id: string, user: Users): Promise<{ askedAt: Date }> {
    const a = await this.assignment(id);
    if (a.agent?.userId !== user.id) throw new NotFoundException('That work has ended');
    if (a.permissions?.listings) throw new ConflictException('You can already list homes for them');
    if (a.listingAskedAt) return { askedAt: a.listingAskedAt };
    const askedAt = new Date();
    await this.ds.getRepository(AgentAssignment).update(id, { listingAskedAt: askedAt });
    void this.notifications.tell(a.landlord.userId, { key: `list-ask:${id}:${askedAt.getTime()}`, text: `${personName(user) ?? 'Your agent'} asked to list homes for you. If you say yes, they can create new listings.`, link: { label: 'Answer', href: '/landlord/agents' }, hosts: true });
    return { askedAt };
  }

  async answerAsk(id: string, user: Users, yes: boolean, checksListings: boolean): Promise<{ listings: boolean }> {
    const a = await this.assignment(id);
    if (a.landlord.userId !== user.id) throw new NotFoundException('That work has ended');
    if (!a.listingAskedAt) throw new ConflictException('You have already answered this. Reload the page.');
    await this.ds.getRepository(AgentAssignment).update(id, { listingAskedAt: null, ...(yes && { checksListings, permissions: { ...a.permissions, listings: true } }) });
    const name = personName(user) ?? 'The landlord';
    const text = !yes ? `${name} doesn't want you to list homes for them for now. You can still do everything else.` : checksListings ? `You can list homes for ${name} now. They check each one before TuCasa does.` : `You can list homes for ${name} now, and send them straight to TuCasa.`;
    void this.notifications.tell(a.agent!.userId, { key: `list-ask-answer:${id}:${Date.now()}`, text, link: { label: yes ? 'List a home' : 'See your homes', href: '/properties' }, hosts: true });
    return { listings: yes };
  }

  // ─── Copies ──────────────────────────────────────────────

  /** A new draft with everything but the photos. */
  async duplicate(id: string, by: Users, as: { title?: string; flat?: string }): Promise<Property> {
    const home = await this.find(id);
    const isLandlord = home.landlord.userId === by.id;
    const works = isLandlord ? null : await this.listsFor(by.id, home.landlordId);
    if (!isLandlord && !works) throw new ForbiddenException("This landlord hasn't let you list homes");
    const copyId = await this.ds.transaction(async (m) => {
      const copy = await m.save(Property, m.create(Property, {
        landlordId: home.landlordId, status: P.DRAFT, living: home.living, title: as.title || home.title, flat: as.flat ?? null, address: home.address, street: home.street, lga: home.lga, state: home.state, country: home.country, zipCode: home.zipCode,
        latitude: home.latitude, longitude: home.longitude, propertyType: home.propertyType, listingType: home.listingType, price: home.price, currency: home.currency, period: home.period,
        listedById: isLandlord ? null : by.id,
      }));
      for (const t of ['space_overview', 'area', 'amenities', 'rules_preferences', 'rental_conditions', 'viewing_settings']) await copyRow(m, t, 'propertyId', home.id, copy.id);
      const [from, to] = await Promise.all([home.id, copy.id].map(async (p) => ((await m.query(`SELECT "id" FROM "rental_conditions" WHERE "propertyId" = $1`, [p])) as { id: string }[])[0]?.id));
      if (from && to) await copyRow(m, 'custom_fee', 'rentalConditionId', from, to);
      if (works) await cover(m, works, copy.id);
      return copy.id;
    });
    return this.find(copyId);
  }

  async remindLandlord(id: string, n: number): Promise<void> {
    const home = await this.find(id);
    await this.tellLandlord(home, `check-reminder:${home.forLandlordSince?.getTime()}:${n}`, `${await this.nameOf(home.listedById)} is waiting for you to check ${theHome(home)}. It can't go live until you do.`, 'Check it');
  }

  private async nameOf(userId: string | null): Promise<string> {
    const u = userId ? await this.ds.getRepository(Users).findOne({ where: { id: userId } }) : null;
    return personName(u) ?? 'Your agent';
  }

  private tellLandlord(home: Property, key: string, text: string, label: string, page = '') {
    return this.notifications.tell(home.landlord.userId, { key: `listing:${home.id}:${key}`, text: capital(text), link: { label, href: `/landlord/listings/${home.id}${page}` }, hosts: true });
  }

  private async tellAgent(home: Property, key: string, text: string, label: string, page = '') {
    if (!home.listedById) return;
    await this.notifications.tell(home.listedById, { key: `listing:${home.id}:${key}`, text, link: { label, href: `/properties/${home.id}${page}` }, hosts: true });
  }
}
