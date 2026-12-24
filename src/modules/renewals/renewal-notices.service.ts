import { Injectable, Logger } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { Renewal } from '@entities/renewal/renewal.entity';
import { nairaFromKobo } from '@/common/utils/format';
import { agentSiteUrl, siteUrl } from '@/common/utils/site';
import { HomePeopleService, type HomePeople, type Person } from '@/modules/agents/home-people.service';
import { stayOf } from '@/modules/booking/tenancy';
import { MailService } from '@/modules/mail/mail.service';
import { theHome } from '@/modules/notifications/notification-words';
import { TenantNewsService } from '@/modules/notifications/tenant-news.service';
import type { RenewalStage } from './renewal-rules';

const DAY = new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Lagos', day: 'numeric', month: 'short', year: 'numeric' });
const day = (d: Date | string) => DAY.format(new Date(d));
const money = (naira: number) => nairaFromKobo(naira * 100);

export type RenewalEvent = 'offered' | 'price_asked' | 'price_accepted' | 'price_kept' | 'not_renewed';

interface About {
  r: Renewal;
  people: HomePeople;
  home: string;
  ends: string;
  tenant: string;
  landlord: string;
}

/**
 * Tells people about another year: tenants on their Notifications page,
 * landlords and agents by email. Never throws.
 */
@Injectable()
export class RenewalNoticesService {
  private readonly logger = new Logger(RenewalNoticesService.name);

  constructor(
    private readonly ds: DataSource,
    private readonly people: HomePeopleService,
    private readonly mail: MailService,
    private readonly news: TenantNewsService,
  ) {}

  happened(renewalId: string, what: RenewalEvent) {
    return this.about(renewalId, async (a) => {
      const { r, home, tenant, landlord, people } = a;
      const from = { fromName: people.landlord.name };
      const at = (d: Date | null) => d?.getTime() ?? 0;
      switch (what) {
        case 'offered':
          await this.tell(a, `offered:${at(r.offeredAt)}`, `${landlord} offers you another year in ${home} for ${money(r.rent!)}. Pay by ${day(r.payBy!)} to keep it.`, { ...from, label: 'See the offer' });
          return this.writeAgent(a, `${landlord} offered ${tenant} another year`, [`The new rent for ${home} is ${money(r.rent!)} a year.`, r.reason ?? '', `${tenant} has until ${day(r.payBy!)} to pay. They may have questions for you.`]);
        case 'price_asked': {
          const lines = [`${tenant} asked to pay ${money(r.askedRent!)} a year for ${home}. You offered ${money(r.askedAgainst!)}.`, r.askedNote ?? '', 'Say yes, or keep your price. They can only ask once.'];
          return this.writeLandlord(a, `${tenant} asked for a different price`, lines, 'Answer');
        }
        case 'price_accepted':
          return this.tell(a, 'price-answer', `${landlord} said yes to ${money(r.rent!)} a year for ${home}. Pay by ${day(r.payBy!)} to keep it.`, { ...from, label: 'See the offer' });
        case 'price_kept':
          return this.tell(a, 'price-answer', `${landlord} kept the price of ${money(r.rent!)} a year for ${home}. You can still take it until ${day(r.payBy!)}.`, { ...from, label: 'See the offer' });
        case 'not_renewed':
          await this.tell(a, 'not-renewed', `${landlord} won't renew your year in ${home}. You can stay until ${day(a.ends)}.`, { ...from, label: 'See what happens next' });
          return this.writeAgent(a, `${landlord} won't renew ${tenant}'s year`, [`${tenant} can stay in ${home} until ${day(a.ends)}. They may have questions for you.`]);
      }
    });
  }

  /** 90, 60 and 30 days before the end, while nothing is settled. */
  reminder(renewalId: string, stage: RenewalStage, daysLeft: number) {
    return this.about(renewalId, async (a) => {
      const { r, home, tenant, landlord } = a;
      const key = `reminder:${r.reminded}`;
      if (stage === 'offered') return this.tell(a, key, `Pay by ${day(r.payBy!)} to stay in ${home} for another year.`, { label: 'See the offer', reminder: true });
      if (stage === 'price_asked')
        return this.writeLandlord(a, `${tenant} is waiting for your answer`, [`They asked to pay ${money(r.askedRent!)} a year for ${home}.`, `Their year ends on ${day(a.ends)}.`], 'Answer');
      const lapsed = stage === 'lapsed' ? `${tenant} didn't pay for the year you offered in time.` : '';
      await this.writeLandlord(a, `${tenant}'s year ends in ${daysLeft} days`, [lapsed, `Offer ${tenant} another year in ${home}, or say you won't renew.`, `Their year ends on ${day(a.ends)}.`], 'Choose');
      await this.tell(a, key, `Your year in ${home} ends on ${day(a.ends)}. We've asked ${landlord} if you can stay another year.`);
    });
  }

  renewed(renewalId: string) {
    return this.about(renewalId, async (a) => {
      const { r, home, tenant, people } = a;
      await this.tell(a, `renewed:${r.newBookingId}`, `You're staying another year in ${home}. Your payment went through.`, { label: 'See your new year' });
      const lines = [`${tenant} paid ${money(r.rent!)} for another year in ${home}.`];
      await this.writeLandlord(a, `${tenant} is staying another year`, [...lines, 'Your rent comes to you when the new year starts.'], 'See it');
      if (people.agent) await this.writeAgent(a, `${tenant} is staying another year`, lines);
    });
  }

  /** Their money arrived but the offer was gone. */
  paidTooLate(renewalId: string, paymentId: string, amountKobo: number) {
    return this.about(renewalId, (a) =>
      this.tell(a, `pay-back:${paymentId}`, `Your payment for another year in ${a.home} came after the offer had ended or changed. TuCasa will send your ${nairaFromKobo(amountKobo)} back.`),
    );
  }

  private tell(a: About, what: string, text: string, opts?: Parameters<TenantNewsService['renewalNews']>[4]) {
    return this.news.renewalNews(a.people.tenant.id, a.r.bookingId, what, text, opts);
  }

  private writeLandlord(a: About, subject: string, lines: string[], label: string) {
    return this.email(a.people.landlord, subject, lines, { url: `${siteUrl()}/landlord/renewals/${a.r.bookingId}`, label });
  }

  private async writeAgent(a: About, subject: string, lines: string[]) {
    if (a.people.agent) await this.email(a.people.agent, subject, lines, { url: `${agentSiteUrl()}/properties/${a.r.booking!.propertyId}`, label: 'Open the home' });
  }

  private async email(to: Person, subject: string, lines: string[], button: { url: string; label: string }) {
    try {
      await this.mail.sendAgentNotice(to.email, subject, lines.filter(Boolean), button);
    } catch (err) {
      this.logger.error(`Renewal email not sent: ${(err as Error).message}`);
    }
  }

  private async about(renewalId: string, work: (a: About) => Promise<unknown>): Promise<void> {
    try {
      const r = await this.ds.getRepository(Renewal).findOneOrFail({ where: { id: renewalId }, relations: ['booking', 'booking.property', 'booking.user'] });
      const b = r.booking!;
      const people = await this.people.at(b.propertyId, b.user);
      await work({ r, people, home: theHome(b.property), ends: stayOf(b).to, tenant: people.tenant.firstName ?? 'Your tenant', landlord: people.landlord.name ?? 'The landlord' });
    } catch (err) {
      this.logger.error(`Renewal ${renewalId}: people not told: ${(err as Error).message}`);
    }
  }
}
