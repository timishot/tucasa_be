import { Injectable, Logger } from '@nestjs/common';
import { DataSource, In } from 'typeorm';
import { Users } from '@database/entities';
import { Property } from '@entities/property/property.entity';
import type { SiteVisit } from '@entities/site-visit/site-visit.entity';
import type { StaffMember } from '@entities/staff/staff-member.entity';
import { personName } from '@/common/utils/format';
import { within } from '@/common/utils/limits';
import { adminSiteUrl } from '@/common/utils/site';
import { AgentsService } from '@/modules/agents/agents.service';
import { MailService } from '@/modules/mail/mail.service';
import { capital, theHome, whenInLagos } from '@/modules/notifications/notification-words';
import { NotificationsService } from '@/modules/notifications/notifications.service';
import { StaffService } from '@/modules/staff/staff.service';
import { TwilioService } from '@/modules/twilio/twilio.service';

type Text = { text: string; label?: string; sms?: string; key: string };

const first = (name: string | null) => name?.split(' ')[0] ?? 'TuCasa';

/** For someone with no account: never the landlord's own words, which could say anything. */
const SHOWN = "the home you're showing";
/** Texts about visits one such number gets in a day. */
const TEXTS_TO_ONE = 8;

/** Tells everyone around a TuCasa visit what they need to know. Never throws. */
@Injectable()
export class VisitNoticesService {
  private readonly logger = new Logger(VisitNoticesService.name);

  constructor(
    private readonly ds: DataSource,
    private readonly notifications: NotificationsService,
    private readonly agents: AgentsService,
    private readonly staff: StaffService,
    private readonly mail: MailService,
    private readonly sms: TwilioService,
  ) {}

  private async quietly(what: string, work: () => Promise<unknown>): Promise<void> {
    try {
      await work();
    } catch (err) {
      this.logger.error(`${what} not sent: ${(err as Error).message}`);
    }
  }

  private home(id: string): Promise<Property> {
    return this.ds.getRepository(Property).findOneOrFail({ where: { id }, relations: ['landlord', 'landlord.user'] });
  }

  /** The person who sorts the visit out: the agent who listed or runs the home, else its landlord. */
  private async hostOf(p: Property): Promise<{ id: string; path: string }> {
    const agentId = p.listedById ?? (await this.agents.agentLookingAfter(p.id))?.userId;
    return agentId && agentId !== p.landlord.userId ? { id: agentId, path: `/properties/${p.id}/visit` } : { id: p.landlord.userId, path: `/landlord/listings/${p.id}/visit` };
  }

  /** An agent looks after it now. */
  runBy = async (propertyId: string): Promise<string | null> => (await this.agents.agentLookingAfter(propertyId))?.userId ?? null;

  private async tellHost(p: Property, t: Text): Promise<void> {
    const host = await this.hostOf(p);
    await this.notifications.tell(host.id, { key: t.key, text: t.text, link: { label: t.label ?? 'See the visit', href: host.path }, hosts: true, sms: t.sms });
  }

  /** Someone with no account is shown the home by text only. */
  private async textShower(v: SiteVisit, words: string): Promise<void> {
    if (v.shownBy === 'other' && v.showerPhone && this.sms.canText && (await within(this.ds, `shower:${v.showerPhone}`, TEXTS_TO_ONE, 'day'))) await this.sms.text(v.showerPhone, `TuCasa: ${words}`);
  }

  private async tellStaff(to: StaffMember[] | StaffMember | null, subject: string, text: string, path: string, sms = text): Promise<void> {
    const people = [to].flat().filter((s): s is StaffMember => !!s?.user);
    await Promise.all(
      people.flatMap((s) => [
        this.mail.sendAgentNotice(s.user!.email, subject, [text], { url: `${adminSiteUrl()}${path}`, label: 'Open it' }),
        ...(s.phone && this.sms.canText ? [this.sms.text(s.phone, `TuCasa: ${sms}`)] : []),
      ]),
    );
  }

  private who = async (id: string | null) => personName((await this.staff.person(id))?.user) ?? 'Someone from TuCasa';

  /** Who opens the door, for the person going. */
  async lets(v: SiteVisit, p: Property): Promise<{ name: string | null; phone: string | null; role: 'landlord' | 'agent' | 'other' }> {
    if (v.shownBy === 'other') return { name: v.showerName, phone: v.showerPhone, role: 'other' };
    if (v.shownBy === 'landlord') return { name: personName(p.landlord.user), phone: p.landlord.phoneNumber ?? p.landlord.user?.phoneNumber ?? null, role: 'landlord' };
    const agentId = p.listedById ?? (await this.agents.agentLookingAfter(p.id))?.userId;
    const u = agentId ? await this.ds.getRepository(Users).findOne({ where: { id: In([agentId]) } }) : null;
    return { name: personName(u), phone: u?.phoneNumber ?? null, role: 'agent' };
  }

  private place = (p: Property) => [p.flat, p.address, p.street, p.lga].filter(Boolean).join(', ');

  /** "3-bed bungalow in Ijapo", or the street while a home we're going to fill in has nothing else. */
  private spot = (v: SiteVisit, p: Property) => (v.kind === 'listing' ? [p.address, p.lga].filter(Boolean).join(', ') || theHome(p) : theHome(p));

  /** After a visit that didn't happen. TuCasa finds the next time itself when the home is already live. */
  private next = (v: SiteVisit) => (v.kind === 'again' ? "There's nothing for you to do." : 'Pick another time. Your home keeps its place in the queue.');
  private button = (v: SiteVisit) => (v.kind === 'again' ? 'See the visit' : 'Pick a new time');

  booked(v: SiteVisit, o: { fromSuggestion?: boolean; moved?: boolean } = {}) {
    return this.quietly('Visit booked', async () => {
      const [p, who] = [await this.home(v.propertyId), await this.who(v.staffId)];
      const when = whenInLagos(v.startsAt!);
      const at = this.spot(v, p);
      const words = v.kind === 'listing'
        ? `${o.moved ? `Your visit is now on ${when}. ${who} comes to ${at}` : `Booked. ${who} comes to ${at} on ${when}`} to list your home. Have your ID, house papers and bank details ready.`
        : v.kind === 'again' && !o.moved
        ? `TuCasa is coming to look at ${theHome(p)} again on ${when}. ${who} checks the outside, the drains and the gate. Your home stays live.`
        : o.moved
        ? `Your TuCasa visit to ${theHome(p)} is now on ${when}. ${who} comes to check it.`
        : o.fromSuggestion
          ? `TuCasa can visit ${theHome(p)} on ${when}. ${who} comes to check it. You can change the time if it doesn't suit you.`
          : `TuCasa visits ${theHome(p)} on ${when}. ${who} comes to check it.`;
      await Promise.all([
        this.tellHost(p, { key: `site-visit:${v.id}:${v.startsAt!.getTime()}`, text: words, sms: words }),
        this.textShower(v, `${who} from TuCasa visits ${SHOWN} on ${when}. You're down as the person showing it.`),
        this.newForStaff(v, p),
      ]);
    });
  }

  private async newForStaff(v: SiteVisit, p: Property) {
    const text = `New ${v.kind === 'listing' ? 'listing visit, about an hour,' : 'visit'} for you: ${this.spot(v, p)}, ${whenInLagos(v.startsAt!)}. Open your visits and tap Got it.`;
    await this.tellStaff(await this.staff.person(v.staffId), `New visit: ${whenInLagos(v.startsAt!)}`, text, '/visits');
  }

  /** Same day and time, someone else. */
  personChanged(v: SiteVisit, was: string | null) {
    return this.quietly('New person', async () => {
      const [p, who, old, wasPerson] = [await this.home(v.propertyId), await this.who(v.staffId), await this.who(was), await this.staff.person(was)];
      const words = `Your TuCasa visit on ${whenInLagos(v.startsAt!)} is now with ${who}. ${old} can't make it. Same day and time, so there's nothing for you to do.`;
      await Promise.all([
        this.tellHost(p, { key: `site-visit:${v.id}:who:${v.staffId}`, text: words, sms: words }),
        this.textShower(v, words),
        this.newForStaff(v, p),
        this.tellStaff(wasPerson, 'A visit was moved', `Your visit to ${theHome(p)} on ${whenInLagos(v.startsAt!)} is now with ${who}.`, '/visits'),
      ]);
    });
  }

  /** The person going no longer has this visit. */
  staffFreed(v: SiteVisit, why: string) {
    return this.quietly('Visit gone', async () => {
      if (!v.staffId || !v.startsAt) return;
      const p = await this.home(v.propertyId);
      await this.tellStaff(await this.staff.person(v.staffId), 'A visit was cancelled', `Your visit to ${theHome(p)} on ${whenInLagos(v.startsAt)} won't happen. ${why}`, '/visits');
    });
  }

  suggested(v: SiteVisit) {
    return this.quietly('Suggested time', async () => {
      const p = await this.home(v.propertyId);
      const again = v.kind === 'again';
      await this.tellStaff(await this.staff.leadsOf(v.zoneId), again ? 'Support asked for another visit' : 'Someone suggested a visit time', `${again ? `Support wants another look at ${theHome(p)}.` : `None of the open times worked for ${theHome(p)}.`} Pick a time within a day.`, '/visits');
    });
  }

  /** Its person can't go and nobody else is free. */
  toMove(v: SiteVisit) {
    return this.quietly('Visit to move', async () => {
      const [p, who] = [await this.home(v.propertyId), await this.who(v.staffId)];
      await this.tellStaff(await this.staff.leadsOf(v.zoneId), 'A visit needs moving', `${who} can't make the visit to ${theHome(p)} on ${whenInLagos(v.startsAt!)}, and nobody else is free then.`, '/visits');
    });
  }

  nobodyFree(v: SiteVisit) {
    return this.quietly('Nobody free', async () => {
      const p = await this.home(v.propertyId);
      const when = v.startsAt ? `on ${whenInLagos(v.startsAt)}` : 'when you suggested';
      const words = `Nobody from TuCasa is free ${when}, so your visit to ${theHome(p)} is cancelled. ${this.next(v)}`;
      await Promise.all([this.tellHost(p, { key: `site-visit:${v.id}:nobody`, text: words, label: this.button(v), sms: words }), this.textShower(v, `The visit to ${SHOWN} ${when} is cancelled.`)]);
    });
  }

  /** A lead called it off. They pick a new time. */
  calledOff(v: SiteVisit, why: string) {
    return this.quietly('Called off', async () => {
      const p = await this.home(v.propertyId);
      const when = v.startsAt ? ` on ${whenInLagos(v.startsAt)}` : '';
      const words = `TuCasa can't make the visit to ${theHome(p)}${when}. ${why} ${this.next(v)}`;
      await Promise.all([this.tellHost(p, { key: `site-visit:${v.id}:called-off`, text: words, label: this.button(v), sms: words }), this.textShower(v, `The visit to ${SHOWN}${when} is cancelled.`), this.staffFreed(v, why)]);
    });
  }

  notApproved(v: SiteVisit) {
    return this.quietly('Not approved in time', async () => {
      const p = await this.home(v.propertyId);
      const words = `${personName(p.landlord.user) ?? 'The landlord'} hasn't approved ${theHome(p)} yet, so the TuCasa visit is cancelled. Pick a new time once it's approved.`;
      await this.tellHost(p, { key: `site-visit:${v.id}:not-approved`, text: words, label: 'See the home' });
      await this.staffFreed(v, "Its landlord hasn't approved the listing yet.");
    });
  }

  /** The code TuCasa's person says at the gate. */
  onTheWay(v: SiteVisit) {
    return this.quietly('On the way', async () => {
      const [p, who] = [await this.home(v.propertyId), await this.who(v.staffId)];
      const words = (home: string) => `${who} is on the way to ${home}. They will say the code ${v.code} at the gate. If someone doesn't know it, don't let them in.`;
      await Promise.all([this.tellHost(p, { key: `site-visit:${v.id}:way`, text: words(theHome(p)), sms: words(theHome(p)) }), this.textShower(v, words(SHOWN))]);
    });
  }

  missed(v: SiteVisit) {
    return this.quietly('Missed visit', async () => {
      const [p, who] = [await this.home(v.propertyId), await this.who(v.staffId)];
      const words = `${first(who)} couldn't get in to ${theHome(p)} on ${whenInLagos(v.startsAt!)}. ${v.kind === 'again' ? 'We will find another time.' : "Pick a new time. It can't go live until TuCasa has seen it."}`;
      await this.tellHost(p, { key: `site-visit:${v.id}:missed`, text: words, label: this.button(v), sms: words });
    });
  }

  dayBefore(v: SiteVisit) {
    return this.quietly('Day before', async () => {
      const [p, who] = [await this.home(v.propertyId), await this.who(v.staffId)];
      const lets = await this.lets(v, p);
      const words = (home: string) =>
        v.kind === 'listing'
          ? `Reminder: ${who} comes tomorrow, ${whenInLagos(v.startsAt!)}, to list your home. It takes about an hour. Have your ID, house papers, bank details and keys ready.`
          : `${who} from TuCasa visits ${home} tomorrow, ${whenInLagos(v.startsAt!)}. Have the keys to every room ready.`;
      const mine = `Tomorrow: ${this.spot(v, p)}, ${whenInLagos(v.startsAt!)}. ${this.place(p)}. ${lets.name ?? 'The landlord'} lets you in${lets.phone ? `, ${lets.phone}` : ''}.`;
      await Promise.all([
        this.tellHost(p, { key: `site-visit:${v.id}:${v.startsAt!.getTime()}:tomorrow`, text: words(theHome(p)), sms: words(theHome(p)) }),
        this.textShower(v, words(SHOWN)),
        this.tellStaff(await this.staff.person(v.staffId), 'Your visit tomorrow', mine, '/visits'),
      ]);
    });
  }

  hourBefore(v: SiteVisit) {
    return this.quietly('Hour before', async () => {
      const p = await this.home(v.propertyId);
      await this.tellStaff(await this.staff.person(v.staffId), 'Your visit is in 1 hour', `Your visit to ${theHome(p)} is in 1 hour. Tap "I'm on my way" when you set off.`, '/visits');
    });
  }

  /** They haven't said they've seen it: ask again, and tell their lead. */
  notConfirmed(v: SiteVisit) {
    return this.quietly('Not confirmed', async () => {
      const [p, person, leads] = [await this.home(v.propertyId), await this.staff.person(v.staffId), await this.staff.leadsOf(v.zoneId)];
      const what = `${theHome(p)}, ${whenInLagos(v.startsAt!)}`;
      await Promise.all([
        this.tellStaff(person, 'Tap Got it for your visit', `You haven't tapped Got it for ${what} yet.`, '/visits'),
        this.tellStaff(leads.filter((l) => l.userId !== person?.userId), 'A visit isn\'t confirmed', `${personName(person?.user) ?? 'Someone'} hasn't confirmed the visit to ${what}.`, '/visits'),
      ]);
    });
  }

  timesChanged(person: StaffMember, by: string | null) {
    return this.quietly('Times changed', () => this.tellStaff(person, 'Your visit times changed', `${by ?? 'Your lead'} changed the times you can visit homes. Check them on your visit times page.`, '/visit-times'));
  }

  // ─── The home itself ─────────────────────────────────────

  pickATime(homeId: string, n: number) {
    return this.quietly('Pick a time', async () => {
      const p = await this.home(homeId);
      await this.tellHost(p, { key: `pick-visit:${p.id}:${p.sentAt?.getTime()}:${n}`, text: p.listForMe && p.status === 'draft' ? `Pick a time for us to come and list ${p.address ?? 'your home'}. It takes about an hour.` : `Pick a TuCasa visit time for ${theHome(p)}. It can't go live until TuCasa has seen it.`, label: 'Pick a time' });
    });
  }

  live(p: Property) {
    return this.quietly('Home live', async () => {
      const text = `${capital(theHome(p))} is live. Tenants can find it and ask to rent it now.`;
      await this.bothSides(p, `live:${p.id}:${p.publishedAt?.getTime()}`, text, 'See your home');
    });
  }

  changes(p: Property) {
    return this.quietly('Changes asked', () => this.bothSides(p, `changes:${p.id}:${p.changesAskedAt?.getTime()}`, `TuCasa needs a change before ${theHome(p)} can go live: ${p.changesAsked}`, 'Fix it'));
  }

  turnedDown(p: Property, message: string) {
    return this.quietly('Turned down', () => this.bothSides(p, `turned-down:${p.id}:${Date.now()}`, `${capital(theHome(p))} can't go live. ${message}`, 'See why'));
  }

  pinAnswered(p: Property, yes: boolean) {
    const text = yes ? `The new pin for ${theHome(p)} is live. Tenants see the new spot now.` : `We kept the old pin for ${theHome(p)}. The new spot didn't match the address. Get in touch if that's wrong.`;
    return this.quietly('Pin answered', () => this.bothSides(p, `pin:${p.id}:${Date.now()}`, text, 'See the home'));
  }

  addressAnswered(p: Property, yes: boolean) {
    const text = yes ? `The new address of ${theHome(p)} is live. Tenants see it now.` : `We kept the old address for ${theHome(p)}. Get in touch if that's wrong.`;
    return this.quietly('Address answered', () => this.bothSides(p, `address:${p.id}:${Date.now()}`, text, 'See the home'));
  }

  /** The agent who listed it, and its landlord. */
  private async bothSides(p: Property, key: string, text: string, label: string) {
    const agentId = p.listedById ?? (await this.agents.agentLookingAfter(p.id))?.userId ?? null;
    await Promise.all([
      this.notifications.tell(p.landlord.userId, { key, text, link: { label, href: `/landlord/listings/${p.id}` }, hosts: true }),
      ...(agentId && agentId !== p.landlord.userId ? [this.notifications.tell(agentId, { key, text, link: { label, href: `/properties/${p.id}` }, hosts: true })] : []),
    ]);
  }
}
