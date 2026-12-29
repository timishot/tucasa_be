import { BadRequestException, Injectable } from '@nestjs/common';
import { createHash, randomInt } from 'crypto';
import { DataSource, LessThan, MoreThanOrEqual } from 'typeorm';
import type { Users } from '@database/entities';
import { BankChange } from '@entities/staff/bank-change.entity';
import { MailService } from '@/modules/mail/mail.service';
import { TwilioService } from '@/modules/twilio/twilio.service';

const CODE_MINUTES = 30;
const MAX_TRIES = 5;
/** Wrong codes for one person in a day, however many codes or changes they're spread over. */
const MAX_WRONG_A_DAY = 10;
const DAY = 86_400_000;
const hash = (id: string, code: string) => createHash('sha256').update(`${id}:${code}`).digest('hex');

/** What they do with the code, for each way an account is added. */
const USE: Record<BankChange['source'], { text: string; email: string; wrong: string }> = {
  staff: {
    text: 'Read it to TuCasa only if you asked for this.',
    email: "Read it to the person at TuCasa helping you, only if you asked for this. If you didn't, don't share it and reply to this email.",
    wrong: 'Ask them to read it again.',
  },
  visit: {
    text: 'Read it to the person from TuCasa with you only if this is your account.',
    email: "Read it to the person from TuCasa who is with you, only if this is your account. If it isn't, don't share it and reply to this email.",
    wrong: 'Ask them to read it again.',
  },
  owner: {
    text: "Type it on TuCasa yourself. We'll never ask you for it.",
    email: "Type it on your TuCasa page. We'll never ask you for it. If you didn't ask for this, change your password and reply to this email.",
    wrong: 'Check it and try again.',
  },
};

/** The code a landlord or agent gets before their payout account changes, and how often it can be guessed. */
@Injectable()
export class AccountCodesService {
  constructor(
    private readonly ds: DataSource,
    private readonly mail: MailService,
    private readonly twilio: TwilioService,
  ) {}

  private repo() {
    return this.ds.getRepository(BankChange);
  }

  private byText(u: Users) {
    return this.twilio.canText && !!u.phoneNumber && !!u.phoneNumberVerified;
  }

  sentTo(u: Users): string {
    return this.byText(u) ? u.phoneNumber! : u.email;
  }

  async wrongToday(userId: string): Promise<number> {
    const rows = await this.repo().find({ where: { userId, createdAt: MoreThanOrEqual(new Date(Date.now() - DAY)) }, select: { id: true, wrongCodes: true } });
    return rows.reduce((t, c) => t + c.wrongCodes, 0);
  }

  async assertNotGuessing(userId: string) {
    if ((await this.wrongToday(userId)) >= MAX_WRONG_A_DAY) throw new BadRequestException({ code: 'CODE_EXPIRED', message: 'Too many wrong codes today. Start again tomorrow.' });
  }

  async send(c: BankChange, u: Users) {
    const code = String(randomInt(100_000, 1_000_000));
    await this.repo().update(c.id, { codeHash: hash(c.id, code), codeSentAt: new Date(), codeTries: 0 });
    const last = c.accountNumber.slice(-3);
    if (this.byText(u)) await this.twilio.text(u.phoneNumber!, `TuCasa code ${code}. It sets your payout account to ${c.bankName} ending ${last}. ${USE[c.source].text}`);
    else
      await this.mail.sendAgentNotice(u.email, 'Your code for your payout account', [`Your code is ${code}. It sets your payout account to ${c.bankName}, account ending ${last}.`, USE[c.source].email], undefined, undefined, true);
  }

  /** Another code for the same account. */
  async again(c: BankChange, u: Users) {
    if (c.codeSentAt && Date.now() - c.codeSentAt.getTime() < 60_000) throw new BadRequestException('Wait a minute before sending another code');
    await this.assertNotGuessing(c.userId);
    await this.send(c, u);
  }

  /** Throws unless this is the code we sent. */
  async check(c: BankChange, code: string) {
    if (!c.codeSentAt || !c.codeHash || Date.now() - c.codeSentAt.getTime() > CODE_MINUTES * 60_000) throw new BadRequestException({ code: 'CODE_EXPIRED', message: 'That code has run out. Send a new one.' });
    await this.assertNotGuessing(c.userId);
    // Counted before it's compared, so many guesses at once can't share one try.
    const { affected } = await this.repo().increment({ id: c.id, status: 'code', codeHash: c.codeHash, codeTries: LessThan(MAX_TRIES) }, 'codeTries', 1);
    if (!affected) throw new BadRequestException({ code: 'CODE_EXPIRED', message: 'Too many wrong codes. Send a new one.' });
    if (hash(c.id, code) === c.codeHash) return;
    await this.repo().increment({ id: c.id }, 'wrongCodes', 1);
    throw new BadRequestException({ code: 'WRONG_CODE', message: `That code isn't right. ${USE[c.source].wrong}` });
  }
}
