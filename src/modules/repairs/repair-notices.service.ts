import { Injectable, Logger } from '@nestjs/common';
import { agentSiteUrl, siteUrl } from '@/common/utils/site';
import type { HomePeople, Person } from '@/modules/agents/home-people.service';
import { MailService } from '@/modules/mail/mail.service';
import { TenantNewsService } from '@/modules/notifications/tenant-news.service';
import { theHome, whenInLagos } from '@/modules/notifications/notification-words';
import { Repair, RepairEvent } from '@entities/repair/repair.entity';
import { CONFIRM_MS, replyBy, repairTitle } from './repair-rules';

const day = (d: Date) => whenInLagos(d).split(',')[0];

/**
 * Tells people when something happens on a repair: tenants on their
 * Notifications page, landlords and agents by email. Never throws.
 */
@Injectable()
export class RepairNoticesService {
  private readonly logger = new Logger(RepairNoticesService.name);

  constructor(
    private readonly mail: MailService,
    private readonly news: TenantNewsService,
  ) {}

  async send(r: Repair, e: RepairEvent, p: HomePeople): Promise<void> {
    const title = repairTitle(r.details);
    const home = theHome(r.property);
    const tenant = p.tenant.firstName ?? 'Your tenant';
    const who = p.answers.name ?? 'The landlord';
    const tell = (text: string, from: string | null = null) => this.news.repairNews(r.tenantId, r.id, e.id, text, from);
    const by = replyBy(r);
    const clock = by ? `Reply by ${whenInLagos(by)}. After that, TuCasa calls you.` : 'Reply with a date, so they know when to expect it.';

    switch (e.kind) {
      case 'reported':
        await this.write(r, p, `${r.urgent ? 'Urgent repair' : 'Repair'}: ${title}`, [`${tenant} reported a repair in ${home}.`, r.details, clock]);
        if (r.urgent) await this.copyLandlord(r, p, `Urgent repair: ${title}`, `${tenant} reported an urgent repair in ${home}. ${who} is answering.`);
        return;
      case 'made_urgent':
        await this.write(r, p, `Now urgent: ${title}`, [`${tenant} made a repair in ${home} urgent.`, e.note ?? '', clock]);
        await this.copyLandlord(r, p, `Now urgent: ${title}`, `${tenant} made a repair in ${home} urgent. ${who} is answering.`);
        return;
      case 'reminded':
        return this.write(r, p, `Reminder: ${title}`, [`${tenant} is still waiting for your reply about ${home}.`, clock]);
      case 'reopened':
        await this.write(r, p, `Still not fixed: ${title}`, [`${tenant} says a repair in ${home} is still not fixed.`, e.note ?? '', clock]);
        if (r.urgent) await this.copyLandlord(r, p, `Still not fixed: ${title}`, `${tenant} says an urgent repair in ${home} is still not fixed. ${who} is answering.`);
        return;
      case 'confirmed':
        return this.write(r, p, `Fixed: ${title}`, [`${tenant} says the repair in ${home} is fixed, so it's closed.`]);
      case 'sent_to_ops': {
        const why =
          e.opsReason === 'refused'
            ? "You said this urgent repair isn't yours to fix, so TuCasa is checking it."
            : e.opsReason === 'date_passed'
              ? 'The date you gave has passed and the repair is not marked as fixed.'
              : "It's been 24 hours with no reply.";
        await this.write(r, p, `TuCasa is calling you: ${title}`, [why, `${tenant} is waiting for a date for the repair in ${home}.`]);
        await this.copyLandlord(r, p, `TuCasa is calling ${who}: ${title}`, `An urgent repair in ${home} has no working date, so TuCasa is calling ${who}.`);
        // The refusal itself already told the tenant.
        if (e.opsReason === 'no_reply') await tell(`${who} didn't reply about "${title}" in 24 hours, so TuCasa is calling.`);
        if (e.opsReason === 'date_passed') await tell(`The date for "${title}" has passed, so TuCasa is calling ${who}.`);
        return;
      }
      case 'replied':
        if (e.replyKind === 'fix' && e.date) return tell(`${who} will fix "${title}" by ${day(e.date)}.`, p.answers.name);
        if (e.replyKind === 'visit' && e.date) return tell(`${who} is coming to see "${title}" on ${whenInLagos(e.date)}.`, p.answers.name);
        return tell(
          r.urgent ? `${who} says "${title}" isn't theirs to fix. It's urgent, so TuCasa is checking.` : `${who} says "${title}" isn't theirs to fix.`,
          p.answers.name,
        );
      case 'called':
        if (e.date) await tell(`There's a new date for "${title}": it will be fixed by ${day(e.date)}.`);
        return;
      case 'fixed':
        return tell(`${who} marked "${title}" as fixed. Is it? Tell us by ${day(new Date(e.at.getTime() + CONFIRM_MS))}.`, p.answers.name);
      case 'closed':
        if (r.closedBecause === 'no_answer') await tell(`We closed "${title}" because we didn't hear back. You can reopen it for 30 days.`);
        return;
    }
  }

  /** Emails whoever answers for the home. */
  private write(r: Repair, p: HomePeople, subject: string, lines: string[]) {
    return this.email(p.answers, subject, lines, p.agent ? `${agentSiteUrl()}/repairs/${r.id}` : `${siteUrl()}/landlord/repairs/${r.id}`);
  }

  /** On a home with an agent, the landlord only hears about urgent ones. */
  private async copyLandlord(r: Repair, p: HomePeople, subject: string, line: string) {
    if (p.agent) await this.email(p.landlord, subject, [line, 'You can follow it on TuCasa.'], `${siteUrl()}/landlord/repairs/${r.id}`);
  }

  private async email(to: Person, subject: string, lines: string[], url: string) {
    try {
      await this.mail.sendAgentNotice(to.email, subject, lines.filter(Boolean), { url, label: 'Open the repair' });
    } catch (err) {
      this.logger.error(`Repair email not sent: ${(err as Error).message}`);
    }
  }
}
