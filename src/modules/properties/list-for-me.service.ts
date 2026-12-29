import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { DataSource, In, IsNull, Not } from 'typeorm';
import { Users } from '@database/entities';
import { Landlord } from '@entities/landlord/landlord.entity';
import { Property, PropertyStatus as P } from '@entities/property/property.entity';
import { NAME_LOCKED } from '@/common/utils/name-lock';
import type { ListForMeDto } from '@/common/dto/listing-flow.dto';
import { nairaFromKobo, personName } from '@/common/utils/format';
import { adminSiteUrl } from '@/common/utils/site';
import { WordingService } from '@/modules/agreements/wording.service';
import { MailService } from '@/modules/mail/mail.service';
import { capital, theHome } from '@/modules/notifications/notification-words';
import { NotificationsService } from '@/modules/notifications/notifications.service';
import { StaffService } from '@/modules/staff/staff.service';
import { ListingFlowService, NO_YES_NEEDED } from './listing-flow.service';

/** Enough for anyone, and it keeps one person from filling everybody's week. */
const MOST_AT_ONCE = 5;

/**
 * "List it for me": the landlord asks, someone from TuCasa fills in the home with them at a visit,
 * and it goes live once the landlord says yes.
 */
@Injectable()
export class ListForMeService {
  constructor(
    private readonly ds: DataSource,
    private readonly flow: ListingFlowService,
    private readonly wording: WordingService,
    private readonly staff: StaffService,
    private readonly notifications: NotificationsService,
    private readonly mail: MailService,
  ) {}

  private repo = () => this.ds.getRepository(Property);

  /** Their phone is checked before we send anyone. */
  async ask(user: Users, dto: ListForMeDto): Promise<Property> {
    const landlord = await this.ds.getRepository(Landlord).findOne({ where: { userId: user.id }, relations: ['user'] });
    if (!landlord) throw new NotFoundException('Set up your landlord account first');
    const checks = await this.flow.landlordChecks({ landlordId: landlord.id, landlord });
    if (!checks.phone) throw new BadRequestException({ code: 'PHONE_NEEDED', message: 'Confirm your phone number first' });
    const place = { address: dto.address, street: dto.address, flat: null, lga: dto.lga ?? '', state: dto.state };
    const zone = await this.flow.mustBeOpen(place);
    const waiting = await this.repo().count({ where: { landlordId: landlord.id, status: P.DRAFT, listForMe: Not(IsNull()), removedAt: IsNull() } });
    if (waiting >= MOST_AT_ONCE) throw new ConflictException("We're already listing 5 homes for you. Ask for more once those are done.");
    if (dto.name && dto.name !== personName(landlord.user) && !(await this.ds.query(`SELECT ${NAME_LOCKED} AS "locked"`, [user.id]))[0].locked) {
      const [firstName, ...rest] = dto.name.split(/\s+/);
      await this.ds.getRepository(Users).update(user.id, { firstName, lastName: rest.join(' ') });
    }
    const other = dto.shownBy === 'other';
    return this.repo().save(
      this.repo().create({
        ...place, country: 'Nigeria', landlordId: landlord.id, status: P.DRAFT, zoneId: zone.id, sentAt: new Date(),
        listForMe: { askedAt: new Date().toISOString(), shownBy: dto.shownBy, showerName: other ? dto.showerName : null, showerPhone: other ? dto.showerPhone : null, note: dto.note || null },
      }),
    );
  }

  private async mine(id: string, userId: string): Promise<Property> {
    const home = await this.flow.find(id);
    if (home.landlord.userId !== userId) throw new NotFoundException('Home not found');
    return home;
  }

  /** They'd rather fill it in themselves. The visit goes with it. */
  async doItMyself(id: string, userId: string): Promise<Property> {
    await this.mine(id, userId);
    const done = await this.repo().update({ id, status: P.DRAFT, listForMe: Not(IsNull()), filledAt: IsNull() }, { listForMe: null, sentAt: null });
    if (!done.affected) throw new ConflictException('TuCasa has already filled this home in. Reload the page.');
    return this.flow.find(id);
  }

  async yesOnSite(id: string, userId: string): Promise<Property> {
    const home = await this.mine(id, userId);
    await this.wording.mustHaveAgreedOnce(home.landlordId, userId);
    return this.sayYes(home, 'site');
  }

  /** The landlord said yes: TuCasa has already seen it, so it goes live now, unless they changed it since. */
  async sayYes(home: Property, how: 'site' | 'text' | 'call'): Promise<Property> {
    if (!home.forYesSince) throw new ConflictException("This home isn't waiting for a yes any more. Reload the page.");
    if (!(await this.flow.landlordChecks(home)).identity) throw new BadRequestException({ code: 'LANDLORD_NOT_CHECKED', message: "The landlord's ID has to pass first" });
    const zone = await this.flow.mustBeOpen(home);
    if (home.editedAfterFillAt) return this.lookFirst(home, how, zone.id);
    const live = await this.ds.transaction(async (m) => {
      const done = await m.update(Property, { id: home.id, status: P.DRAFT, forYesSince: Not(IsNull()), turnedDownFor: IsNull(), changesNeedVisit: false, editedAfterFillAt: IsNull() }, { forYesSince: null, landlordApprovedAt: new Date(), yesHow: how, changesAsked: null });
      if (!done.affected) throw new ConflictException('This home has already changed. Reload the page.');
      return this.flow.goLive(home.id, home.filledById ?? undefined, m);
    });
    const text = `${capital(theHome(live))} is live. Want someone to handle inspections and tenants for you? A TuCasa agent can do it for 10% of the rent.`;
    void this.notifications.tell(live.landlord.userId, { key: `live:${live.id}:${live.publishedAt?.getTime()}`, text, link: { label: 'Find an agent', href: '/landlord/agents' }, hosts: true, sms: how === 'text' ? undefined : text });
    return live;
  }

  /** It isn't as we left it at the visit, so staff look before it goes live. */
  private async lookFirst(home: Property, how: 'site' | 'text' | 'call', zoneId: string): Promise<Property> {
    await this.flow.mustNotBeDown(home.id);
    const done = await this.repo().update(
      { id: home.id, status: P.DRAFT, forYesSince: Not(IsNull()), turnedDownFor: IsNull() },
      { status: P.PENDING, sentAt: new Date(), zoneId, landlordApprovedAt: new Date(), yesHow: how, changesAsked: null, visitNudges: 0, ...NO_YES_NEEDED },
    );
    if (!done.affected) throw new ConflictException('This home has already changed. Reload the page.');
    const sent = await this.flow.find(home.id);
    const again = sent.changesNeedVisit;
    void this.notifications.tell(home.landlord.userId, {
      key: `yes-review:${home.id}:${sent.sentAt?.getTime()}`, hosts: true,
      text: `You changed ${theHome(sent)} after our visit, so TuCasa checks it again before it goes live.${again ? ' Pick a time for us to come back.' : ''}`,
      link: again ? { label: 'Pick a time', href: `/landlord/listings/${home.id}/visit` } : { label: 'See the home', href: `/landlord/listings/${home.id}` },
    });
    return sent;
  }

  /** Something's wrong with it: whoever filled it in calls them. */
  async changeFirst(id: string, userId: string, note: string): Promise<Property> {
    const home = await this.mine(id, userId);
    const done = await this.repo().update({ id, forYesSince: Not(IsNull()) }, { changesAsked: note, changesAskedAt: new Date() });
    if (!done.affected) throw new ConflictException("This home isn't waiting for you any more. Reload the page.");
    const person = await this.staff.person(home.filledById);
    const to = person?.user ? [person] : await this.staff.leadsOf(home.zoneId!);
    await Promise.all(
      to.map((s) => this.mail.sendAgentNotice(s.user!.email, `A change to ${theHome(home)}`, [`${personName(home.landlord.user) ?? 'The landlord'} wants a change before saying yes: ${note}`, 'Make the change, then send it to them again.'], { url: `${adminSiteUrl()}/properties/${id}`, label: 'Open the listing' })),
    ).catch(() => undefined);
    return this.flow.find(id);
  }

  /** Asks the landlord to check what we filled in. Waits when their ID hasn't passed yet. */
  async askForYes(id: string, again = false): Promise<void> {
    const home = await this.flow.find(id);
    if (!home.filledAt || home.status !== P.DRAFT || home.turnedDownFor || (home.changesNeedVisit && !home.editedAfterFillAt) || !(await this.flow.landlordChecks(home)).identity) return;
    const now = new Date();
    const done = await this.repo().update({ id, status: P.DRAFT, ...(!again && { forYesSince: IsNull() }) }, { forYesSince: home.forYesSince ?? now, yesTextedAt: now, changesAsked: null, changesAskedAt: null });
    if (!done.affected) return;
    const what = `We filled in ${theHome(home)} for you: ${nairaFromKobo(Number(home.price) * 100)} a year.`;
    await this.notifications.tell(home.landlord.userId, {
      key: `yes:${id}:${now.getTime()}`, text: `${what} Look at it, then say yes to put it live.`, link: { label: 'Look at it', href: `/landlord/listings/${id}` }, hosts: true,
      sms: `${what} Reply YES to put it live, or see it first on TuCasa.`,
    });
  }

  /** Homes this landlord has yet to answer, newest first: for a YES by text. */
  waitingFor(landlordId: string): Promise<Property[]> {
    return this.repo().find({ where: { landlordId, status: In([P.DRAFT]), forYesSince: Not(IsNull()), removedAt: IsNull() }, relations: ['landlord', 'landlord.user'], order: { forYesSince: 'DESC' } });
  }
}
