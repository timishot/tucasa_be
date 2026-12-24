import { Injectable, Logger } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { MoveOut } from '@entities/moving-out/move-out.entity';
import { nairaFromKobo } from '@/common/utils/format';
import { agentSiteUrl, siteUrl } from '@/common/utils/site';
import { HomePeopleService, type HomePeople, type Person } from '@/modules/agents/home-people.service';
import { MailService } from '@/modules/mail/mail.service';
import { cautionHeldKobo } from '@/modules/payments/caution-held';
import { theHome, whenInLagos } from '@/modules/notifications/notification-words';
import { TenantNewsService } from '@/modules/notifications/tenant-news.service';
import { agentCheckBy, checkBy, decideBy, replyBy } from './move-out-rules';

const DAY = new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Lagos', day: 'numeric', month: 'short', year: 'numeric' });
const day = (d: Date | string) => DAY.format(new Date(d));

export type MoveOutEvent = 'notice' | 'agent_asked' | 'agent_not_needed' | 'agent_found' | 'sent' | 'disputed' | 'replied' | 'closed' | 'remind';

interface About {
  m: MoveOut;
  people: HomePeople;
  /** The caution fee when the home was checked, or what TuCasa holds now. */
  heldKobo: number;
  home: string;
  tenant: string;
  landlord: string;
}

/** Tells people about a tenant moving out: tenants on their Notifications page, landlords and agents by email. Never throws. */
@Injectable()
export class MoveOutNoticesService {
  private readonly logger = new Logger(MoveOutNoticesService.name);

  constructor(
    private readonly ds: DataSource,
    private readonly people: HomePeopleService,
    private readonly mail: MailService,
    private readonly news: TenantNewsService,
  ) {}

  async happened(moveOutId: string, what: MoveOutEvent): Promise<void> {
    try {
      const m = await this.ds.getRepository(MoveOut).findOneOrFail({ where: { id: moveOutId }, relations: ['booking', 'booking.property', 'booking.user'] });
      const people = await this.people.at(m.booking!.propertyId, m.booking!.user);
      const heldKobo = m.heldKobo === null ? await cautionHeldKobo(this.ds.manager, m.bookingId) : Number(m.heldKobo);
      const about = { m, people, heldKobo, home: theHome(m.booking!.property), tenant: people.tenant.firstName ?? 'Your tenant', landlord: people.landlord.name ?? 'The landlord' };
      await this.write(about, what);
    } catch (err) {
      this.logger.error(`Moving out ${moveOutId}: people not told about "${what}": ${(err as Error).message}`);
    }
  }

  private async write(a: About, what: MoveOutEvent) {
    const { m, home, tenant, landlord, people } = a;
    const held = nairaFromKobo(a.heldKobo);
    const keep = nairaFromKobo(Number(m.keepKobo ?? 0));
    const back = nairaFromKobo(a.heldKobo - Number(m.keepKobo ?? 0));
    switch (what) {
      case 'notice':
        await this.toLandlord(a, `${tenant} is moving out`, [
          `Their last day in ${home} is ${day(m.lastDay)}.`,
          m.why ? `They said: ${m.why}` : '',
          a.heldKobo ? `Check the home by ${day(checkBy(m.lastDay))}. If we don't hear from you, ${tenant} gets the whole ${held} caution fee back.` : '',
        ]);
        return this.toAgent(a, `${tenant} is moving out`, [`Their last day in ${home} is ${day(m.lastDay)}. ${landlord} may ask you to check it.`]);
      case 'agent_asked':
        return this.toAgent(a, `${landlord} asks you to check a home`, [
          `${tenant} is leaving ${home}. Their last day is ${day(m.lastDay)}.`,
          `Check it and tell us how they left it by ${day(agentCheckBy(m.lastDay))}.`,
        ]);
      case 'agent_not_needed':
        return this.toAgent(a, `${landlord} will check the home`, [`You don't need to check ${home} any more.`]);
      case 'agent_found':
        return this.toLandlord(a, `${people.agent?.name ?? 'Your agent'} found some damage`, [
          m.agentFound ?? '',
          `They think a repair would cost ${nairaFromKobo(Number(m.agentCostKobo ?? 0))}.`,
          `Decide what to keep by ${day(checkBy(m.lastDay))}. With no answer by then, ${tenant} gets the whole caution fee back.`,
        ]);
      case 'sent':
        return this.toTenant(a, 'sent', `${landlord} wants to keep ${keep} of your ${held} caution fee for ${home}. If you don't agree, tell us by ${whenInLagos(m.disagreeBy!)}.`, landlord);
      case 'disputed':
        await this.toTenant(a, 'disputed', `Support is looking at the ${keep} ${landlord} wants to keep. We'll decide by ${day(decideBy(m.disputedAt!))}, and the other ${back} is on its way to you.`);
        await this.toLandlord(a, `${tenant} doesn't agree`, [
          m.disputeText ?? '',
          `Support will decide on the ${keep} by ${day(decideBy(m.disputedAt!))}. You can add to what you sent until ${day(replyBy(m.disputedAt!))}.`,
        ]);
        if (m.agentReportedAt) await this.toAgent(a, `${tenant} doesn't agree with your check`, [`Tell Support what you saw in ${home} by ${day(replyBy(m.disputedAt!))}.`]);
        return;
      case 'closed':
        return this.closed(a, held, back);
      case 'remind': {
        const lines = [`${tenant}'s last day in ${home} was ${day(m.lastDay)}.`, `If nobody checks it by ${day(checkBy(m.lastDay))}, ${tenant} gets the whole caution fee back.`];
        if (m.agentUserId && !m.agentReportedAt) return this.toAgent(a, `Check ${home}`, lines);
        return this.toLandlord(a, m.agentReportedAt ? 'Decide what to keep' : `Check ${home}`, lines);
      }
    }
  }

  private async closed(a: About, held: string, back: string) {
    const { m, home, tenant, landlord } = a;
    // No caution fee, so there's no money to tell anyone about.
    if (!a.heldKobo) return;
    const kept = m.outcome === 'decided' ? Number(m.decidedKeepKobo ?? 0) : m.outcome === 'accepted' || m.outcome === 'no_answer' ? Number(m.keepKobo ?? 0) : 0;
    switch (m.outcome) {
      case 'given_back':
        return this.toTenant(a, 'closed', `Your ${held} caution fee for ${home} is on its way back to you.`);
      case 'fine':
        await this.toTenant(a, 'closed', `Your ${held} caution fee for ${home} is on its way back to you.`);
        if (m.agentUserId) return this.toLandlord(a, 'The check is done', [`${home[0].toUpperCase()}${home.slice(1)} was checked and everything is fine. ${tenant} gets ${held} back.`]);
        return;
      case 'no_check':
        await this.toTenant(a, 'closed', `Your whole ${held} caution fee for ${home} is on its way back to you.`);
        return this.toLandlord(a, `${tenant} gets the whole caution fee back`, [`${m.agentReportedAt ? `You didn't say what to keep for ${home}` : `We didn't get a check of ${home}`} by ${day(checkBy(m.lastDay))}, so we sent ${tenant} ${held}.`]);
      case 'accepted':
      case 'no_answer':
        await this.toTenant(a, 'closed', `${back} of your caution fee for ${home} is on its way back to you.`);
        return this.toLandlord(a, `You keep ${nairaFromKobo(kept)}`, [m.outcome === 'accepted' ? `${tenant} accepted your check of ${home}.` : `${tenant} didn't disagree in time.`, 'The money goes out with your next payout.']);
      case 'decided': {
        const toTenant = Number(m.keepKobo ?? 0) - kept;
        const why = m.decidedWhy ?? '';
        await this.toTenant(a, 'closed', `Support decided about ${home}. ${toTenant > 0 ? `${nairaFromKobo(toTenant)} more is on its way to you.` : `${landlord} keeps the ${nairaFromKobo(kept)}.`} ${why}`);
        await this.toLandlord(a, kept > 0 ? `You keep ${nairaFromKobo(kept)}` : `${tenant} gets it all back`, [`Support decided about ${home}.`, why, kept > 0 ? 'The money goes out with your next payout.' : '']);
        if (m.agentReportedAt) await this.toAgent(a, `Support decided about ${home}`, [why, "This doesn't change your share of the rent."]);
      }
    }
  }

  private toTenant(a: About, what: string, text: string, fromName: string | null = null) {
    return this.news.movingOutNews(a.people.tenant.id, a.m.bookingId, what, text, fromName);
  }

  private toLandlord(a: About, subject: string, lines: string[]) {
    return this.email(a.people.landlord, subject, lines, `${siteUrl()}/landlord/moving-out/${a.m.bookingId}`);
  }

  private async toAgent(a: About, subject: string, lines: string[]) {
    if (a.people.agent) await this.email(a.people.agent, subject, lines, `${agentSiteUrl()}/moving-out/${a.m.bookingId}`);
  }

  private async email(to: Person, subject: string, lines: string[], url: string) {
    try {
      await this.mail.sendAgentNotice(to.email, subject, lines.filter(Boolean), { url, label: 'Open it' });
    } catch (err) {
      this.logger.error(`Moving-out email not sent: ${(err as Error).message}`);
    }
  }
}
