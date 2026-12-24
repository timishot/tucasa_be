import { createHash } from 'node:crypto';
import { Injectable, Logger, NotFoundException, OnModuleInit } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, IsNull, Repository } from 'typeorm';
import { Role, Users } from '@database/entities';
import { Notification } from '@entities/notification/notification.entity';
import { PagedResponseDto } from '@/common/dto/paged.response.dto';
import { MailService } from '@/modules/mail/mail.service';
import { NoticeSender } from './notice-sender.service';
import { kindOfNotice, sends } from './notice-switches';
import { wants, type NoticeSetting } from './notification-words';

export interface Notice {
  /** What it's about. The same key is only ever listed once for each person. */
  key: string;
  text: string;
  /** Who it's from; leave out for TuCasa. */
  fromName?: string | null;
  link?: { label: string; href: string };
  /** The switch that turns it off. Leave out for things people must know. */
  setting?: NoticeSetting;
  /** Goes back to the top, unread, when it happens again (a new message in the same chat). */
  again?: boolean;
  /** Whoever noticed this emails people themselves. */
  emailed?: boolean;
  /** For landlords and agents too. Without it, only tenants are told. */
  hosts?: boolean;
  /** Always goes by text as well, whatever they chose: a code for the gate, a visit tomorrow. */
  sms?: string;
}

/** Saves and lists notifications. For what to say when something happens, see TenantNewsService. */
@Injectable()
export class NotificationsService implements OnModuleInit {
  private readonly logger = new Logger(NotificationsService.name);

  constructor(
    @InjectRepository(Notification) private readonly notifications: Repository<Notification>,
    @InjectRepository(Users) private readonly users: Repository<Users>,
    private readonly sender: NoticeSender,
    private readonly mail: MailService,
  ) {}

  onModuleInit() {
    this.mail.onNotice = (to, subject, paragraphs, link) => void this.keepForHost(to, subject, paragraphs, link);
  }

  /** Never throws: what happened still happened, even if we can't list it. */
  async tell(userIds: string | string[], notice: Notice): Promise<void> {
    try {
      const ids = [...new Set([userIds].flat())];
      if (!ids.length) return;
      const people = await this.users.find({
        where: { id: In(ids), role: In(notice.hosts ? [Role.TENANT, Role.LANDLORD, Role.AGENT] : [Role.TENANT]) },
        select: { id: true, role: true, email: true, notificationPrefs: true, phoneNumber: true, phoneNumberVerified: true },
      });
      if (!people.length) return;
      // Someone who hasn't opened a chat yet isn't emailed about every new message in it.
      const waiting = notice.again
        ? await this.notifications.find({ where: { userId: In(people.map((u) => u.id)), key: notice.key, readAt: IsNull() }, select: { id: true, userId: true } })
        : [];
      const rows = people.map((u) => ({
        userId: u.id,
        key: notice.key,
        fromName: notice.fromName?.slice(0, 160) ?? null,
        text: notice.text,
        linkLabel: notice.link?.label ?? null,
        href: notice.link?.href ?? null,
        inApp: wants(u.notificationPrefs, notice.setting, 'app') && sends(kindOfNotice(notice.key), 'app'),
        readAt: null,
        createdAt: new Date(),
      }));
      const insert = this.notifications.createQueryBuilder().insert().values(rows).returning(['userId']);
      if (notice.again) insert.orUpdate(['fromName', 'text', 'linkLabel', 'href', 'inApp', 'readAt', 'createdAt'], ['userId', 'key']);
      else insert.orIgnore();
      // Only people who hadn't been told this already.
      const saved = ((await insert.execute()).raw as { userId: string }[]).map((r) => r.userId);
      const skip = new Set(waiting.map((n) => n.userId));
      // Not waited for: a slow mail server shouldn't hold up what the person was doing.
      for (const u of people) if (saved.includes(u.id) && !skip.has(u.id)) void this.sender.send(u, notice);
    } catch (err) {
      this.logger.error(`Notification "${notice.key}" not saved: ${(err as Error).message}`);
    }
  }

  /** An email we sent a landlord or an agent, kept on their Notifications page. */
  private async keepForHost(email: string, subject: string, paragraphs: string[], link?: { url: string; label: string }): Promise<void> {
    try {
      const u = await this.users.findOne({ where: { email, role: In([Role.LANDLORD, Role.AGENT]) }, select: { id: true } });
      if (!u) return;
      const title = subject.replace(/[.\s]+$/, '');
      const text = [/[?!]$/.test(title) ? title : `${title}.`, paragraphs[0]].filter(Boolean).join(' ').slice(0, 600);
      // The same words twice in a day are the same notice.
      const key = `mail:${createHash('sha1').update(`${text}${new Date().toISOString().slice(0, 10)}`).digest('hex')}`;
      const href = link ? new URL(link.url).pathname + new URL(link.url).search : null;
      await this.notifications.createQueryBuilder().insert().values({ userId: u.id, key, text, linkLabel: link?.label ?? null, href, inApp: true }).orIgnore().execute();
    } catch (err) {
      this.logger.error(`"${subject}" not listed: ${(err as Error).message}`);
    }
  }

  async list(userId: string, page: number, limit: number) {
    const [rows, total] = await this.notifications.findAndCount({
      where: { userId, inApp: true },
      order: { createdAt: 'DESC', id: 'DESC' },
      skip: (page - 1) * limit,
      take: limit,
    });
    const data = rows.map(({ id, fromName, text, linkLabel, href, readAt, createdAt }) => ({
      id,
      fromName,
      text,
      link: linkLabel && href ? { label: linkLabel, href } : null,
      read: !!readAt,
      createdAt,
    }));
    return PagedResponseDto.of(data, total, page, limit);
  }

  unread(userId: string): Promise<number> {
    return this.notifications.count({ where: { userId, inApp: true, readAt: IsNull() } });
  }

  async markAllRead(userId: string): Promise<void> {
    await this.notifications.update({ userId, readAt: IsNull() }, { readAt: new Date() });
  }

  async markRead(userId: string, id: string): Promise<void> {
    if (!(await this.notifications.exists({ where: { id, userId } }))) throw new NotFoundException('Notification not found');
    await this.notifications.update({ id, userId, readAt: IsNull() }, { readAt: new Date() });
  }

  /** They've seen it somewhere else, such as by opening the chat. Never throws. */
  async seen(userId: string, key: string): Promise<void> {
    try {
      await this.notifications.update({ userId, key, readAt: IsNull() }, { readAt: new Date() });
    } catch (err) {
      this.logger.error(`Notification "${key}" not marked read: ${(err as Error).message}`);
    }
  }
}
