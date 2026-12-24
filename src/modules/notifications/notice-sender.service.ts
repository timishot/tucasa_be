import { Injectable, Logger } from '@nestjs/common';
import { Role, type Users } from '@database/entities';
import { agentSiteUrl, siteUrl } from '@/common/utils/site';
import { MailService } from '@/modules/mail/mail.service';
import { TwilioService } from '@/modules/twilio/twilio.service';
import { kindOfNotice, sends } from './notice-switches';
import { noticeSubject, wants } from './notification-words';
import type { Notice } from './notifications.service';

export type Reader = Pick<Users, 'id' | 'role' | 'email' | 'notificationPrefs' | 'phoneNumber' | 'phoneNumberVerified'>;

/** Where they see it when the notice has no link of its own. */
const pageOf = (role: Role) => (role === Role.LANDLORD ? '/landlord/notifications' : role === Role.AGENT ? '/notifications' : '/tenant/notifications');

/** Sends a notice by email and text, to people who want it that way. Never throws. */
@Injectable()
export class NoticeSender {
  private readonly logger = new Logger(NoticeSender.name);

  constructor(
    private readonly mail: MailService,
    private readonly sms: TwilioService,
  ) {}

  async send(to: Reader, notice: Notice): Promise<void> {
    const url = `${to.role === Role.AGENT ? agentSiteUrl() : siteUrl()}${notice.link?.href ?? pageOf(to.role)}`;
    const kind = kindOfNotice(notice.key);
    const work: Promise<void>[] = [];
    if (notice.sms && this.sms.canText && to.phoneNumber) work.push(this.sms.text(to.phoneNumber, `TuCasa: ${notice.sms}`));
    if (!notice.emailed && sends(kind, 'email') && wants(to.notificationPrefs, notice.setting, 'email')) {
      const lines = [notice.text, ...(notice.setting ? ['You can choose what we email you about in your settings, under Notifications.'] : [])];
      work.push(this.mail.sendAgentNotice(to.email, noticeSubject(notice), lines, { url, label: notice.link?.label ?? 'See it on TuCasa' }, undefined, true));
    }
    // Texts cost money, so only for the things they can switch on and off.
    if (!notice.emailed && !notice.sms && notice.setting && sends(kind, 'sms') && this.sms.canText && to.phoneNumber && to.phoneNumberVerified && wants(to.notificationPrefs, notice.setting, 'sms')) {
      work.push(this.sms.text(to.phoneNumber, `TuCasa: ${notice.text} ${url}`));
    }
    for (const r of await Promise.allSettled(work))
      if (r.status === 'rejected') this.logger.error(`Notice "${notice.key}" not sent: ${(r.reason as Error).message}`);
  }
}
