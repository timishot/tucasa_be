import { HttpException, HttpStatus, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, Repository } from 'typeorm';
import { MailService } from '../mail/mail.service';
import { CreateSupportMessageDto } from './support.dto';
import { SupportMessage, SupportReply } from './support-message.entity';

const WINDOW_MS = 60 * 60 * 1000;
const MAX_PER_WINDOW = 5;

@Injectable()
export class SupportService {
  private readonly logger = new Logger(SupportService.name);
  /** Messages per sender in the last hour, to slow down spam. */
  private readonly recent = new Map<string, number[]>();

  constructor(
    @InjectRepository(SupportMessage) private readonly repo: Repository<SupportMessage>,
    private readonly mail: MailService,
    private readonly config: ConfigService,
  ) {}

  async create(dto: CreateSupportMessageDto, sender: string, userId?: string | null) {
    // A filled-in hidden field means a bot: pretend it worked.
    if (dto.website) return { received: true };

    const now = Date.now();
    for (const [who, sent] of this.recent) if (now - sent[sent.length - 1] >= WINDOW_MS) this.recent.delete(who);
    const times = (this.recent.get(sender) ?? []).filter((t) => now - t < WINDOW_MS);
    if (times.length >= MAX_PER_WINDOW) {
      throw new HttpException('Too many messages. Try again in an hour, or call us.', HttpStatus.TOO_MANY_REQUESTS);
    }
    this.recent.set(sender, [...times, now]);

    // They're still waiting on an earlier one, so this joins it. Only when signed in: anyone can type an email.
    const open = userId ? await this.repo.findOne({ where: { userId, solvedAt: IsNull() }, order: { createdAt: 'DESC' } }) : null;
    if (open) {
      await this.repo.manager.insert(SupportReply, { messageId: open.id, staffId: null, text: dto.message.trim() });
      return { received: true, id: open.id };
    }

    const saved = await this.repo.save(
      this.repo.create({
        name: dto.name.trim(),
        email: dto.email.trim().toLowerCase(),
        topic: dto.topic,
        bookingReference: dto.bookingReference?.trim() || null,
        message: dto.message.trim(),
        userId: userId ?? null,
      }),
    );

    const to = this.config.get<string>('SUPPORT_EMAIL') || this.config.get<string>('mail.from');
    if (to) {
      // The message is saved either way; a mail failure shouldn't lose it.
      this.mail.sendSupportMessageEmail(to, saved).catch((err) => this.logger.error(`Support email failed: ${err?.message ?? err}`));
    }
    return { received: true, id: saved.id };
  }
}
