import { BadRequestException, ConflictException, HttpException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { DataSource, EntityManager, In, IsNull, MoreThan } from 'typeorm';
import { Users } from '@database/entities';
import { AgentProfile } from '@entities/agent/agent-profile.entity';
import { Landlord } from '@entities/landlord/landlord.entity';
import { BankChange } from '@entities/staff/bank-change.entity';
import type { PayoutDetailsDto } from '@/common/dto/agent.dto';
import { Role } from '@/common/enums/role.enum';
import { MailService } from '@/modules/mail/mail.service';
import { whenInLagos } from '@/modules/notifications/notification-words';
import { accountWaitsUntil, NEW_ACCOUNT_HOURS } from '@/modules/payouts/payout-holds';
import { PaystackService } from '@/modules/providers/paystack/paystack.service';
import { AccountCodesService } from './account-codes.service';

type Bank = Pick<BankChange, 'bankName' | 'bankCode' | 'accountNumber' | 'accountName'>;

/** Landlords and agents setting where they're paid: a code first, then an email, then a day before money goes there. */
@Injectable()
export class PayoutAccountsService {
  private readonly logger = new Logger(PayoutAccountsService.name);

  constructor(
    private readonly ds: DataSource,
    private readonly codes: AccountCodesService,
    private readonly paystack: PaystackService,
    private readonly mail: MailService,
  ) {}

  private repo() {
    return this.ds.getRepository(BankChange);
  }

  // ─── On their own page ───────────────────────────────────

  async start(user: Users, dto: PayoutDetailsDto) {
    const mine = await this.ds.getRepository<Landlord | AgentProfile>(this.table(user)).findOneBy({ userId: user.id });
    if (!mine) throw new NotFoundException('Only landlords and agents have a payout account');
    if (mine.payoutAccountNumber === dto.accountNumber && mine.payoutBankCode === dto.bankCode) throw new BadRequestException("That's the account you already use");
    const bank = await this.paystack.verifyBankAccount(dto.accountNumber, dto.bankCode, user.id).catch((err) => {
      if (err instanceof HttpException) throw err;
      throw new BadRequestException(`We couldn't check that account with the bank: ${String(err.message).replace(/\.+$/, '')}. Check the number and bank.`);
    });
    return this.ask(user.id, bank, 'owner', user.id);
  }

  async again(user: Users, id: string) {
    const c = await this.mine(user.id, id);
    const person = await this.person(user.id);
    await this.codes.again(c, person);
    return this.view(c, person);
  }

  async confirm(user: Users, id: string, code: string) {
    const c = await this.mine(user.id, id);
    await this.codes.check(c, code);
    await this.finish(c, (em) => em.update<Landlord | AgentProfile>(this.table(user), { userId: user.id }, account(c)));
    return { waitsUntil: await accountWaitsUntil(this.ds.manager, user.id) };
  }

  private table(user: Users) {
    return user.role === Role.AGENT ? AgentProfile : Landlord;
  }

  private async mine(userId: string, id: string) {
    const c = await this.repo().findOneBy({ id, userId, source: 'owner', status: 'code' });
    if (!c) throw new NotFoundException('That change has ended. Start again.');
    return c;
  }

  // ─── Their first one, at a visit ─────────────────────────

  /** What staff entered and the landlord hasn't confirmed yet. */
  async openAtVisit(userId: string) {
    const c = await this.repo().findOneBy({ userId, source: 'visit', status: 'code' });
    return c && this.view(c, await this.person(userId));
  }

  askAtVisit(userId: string, bank: Bank, staffUserId: string) {
    return this.ask(userId, bank, 'visit', staffUserId);
  }

  async againAtVisit(userId: string) {
    await this.codes.again(await this.atVisit(userId), await this.person(userId));
  }

  async confirmAtVisit(userId: string, code: string) {
    const c = await this.atVisit(userId);
    await this.codes.check(c, code);
    await this.finish(c, (em) => em.update(Landlord, { userId, payoutAccountNumber: IsNull() }, account(c)));
  }

  private async atVisit(userId: string) {
    const c = await this.repo().findOneBy({ userId, source: 'visit', status: 'code' });
    if (!c) throw new ConflictException('Add the account first');
    return c;
  }

  // ─── Both ────────────────────────────────────────────────

  private async person(userId: string) {
    return this.ds.getRepository(Users).findOneByOrFail({ id: userId });
  }

  private view(c: BankChange, u: Users) {
    return { id: c.id, bankName: c.bankName, last4: c.accountNumber.slice(-4), accountName: c.accountName, sentTo: this.codes.sentTo(u) };
  }

  private async ask(userId: string, bank: Bank, source: 'owner' | 'visit', createdById: string) {
    await this.codes.assertNotGuessing(userId);
    if (await this.repo().existsBy({ userId, status: 'waiting' })) throw new ConflictException({ code: 'ALREADY_WAITING', message: 'A new account is already waiting for TuCasa to approve it.' });
    if (await this.repo().existsBy({ userId, codeSentAt: MoreThan(new Date(Date.now() - 60_000)) })) throw new BadRequestException('Wait a minute before sending another code');
    const person = await this.person(userId);
    const { bankName, bankCode, accountNumber, accountName } = bank;
    const c = await this.ds
      .transaction(async (em) => {
        // Starting again replaces the one they didn't finish.
        await em.update(BankChange, { userId, status: 'code' }, { status: 'cancelled', codeHash: null });
        return em.save(em.create(BankChange, { userId, bankName, bankCode, accountNumber, accountName, source, why: source === 'owner' ? 'Changed on their own page' : 'Added at a visit', createdById }));
      })
      .catch((err) => {
        if (err?.driverError?.code === '23505') throw new ConflictException('Another change has just started. Try again in a minute.');
        throw err;
      });
    try {
      await this.codes.send(c, person);
    } catch (err) {
      this.logger.error(`Payout account code not sent: ${err.message}`);
      await this.repo().update({ id: c.id, status: 'code' }, { status: 'cancelled', codeHash: null, codeSentAt: null });
      throw new BadRequestException("We couldn't send the code. Try again in a moment.");
    }
    return this.view(c, person);
  }

  /** The code was right: the account and the 24-hour wait are saved together, once. */
  private async finish(c: BankChange, save: (em: EntityManager) => Promise<{ affected?: number | null }>) {
    await this.ds.transaction(async (em) => {
      const { affected } = await em.update(BankChange, { id: c.id, status: 'code' }, { status: 'approved', confirmedAt: new Date(), codeHash: null });
      if (!affected) throw new ConflictException('That change has ended. Start again.');
      if (!(await save(em)).affected) throw new ConflictException('They already have an account. They can change it from their own page.');
    });
    const person = await this.person(c.userId);
    void this.mail
      .sendAgentNotice(person.email, 'Your payout account has changed', [
        `We'll pay you to ${c.bankName}, account ending ${c.accountNumber.slice(-3)}, from ${whenInLagos(new Date(Date.now() + NEW_ACCOUNT_HOURS * 3_600_000))}. Nothing is sent before then.`,
        "If this wasn't you, change your password and reply to this email straight away, so we can stop it.",
      ])
      .catch((err) => this.logger.warn(`Payout account email: ${err.message}`));
  }
}

/** A new account needs a new Paystack recipient. */
const account = (c: BankChange) => ({ payoutBankName: c.bankName, payoutBankCode: c.bankCode, payoutAccountNumber: c.accountNumber, payoutAccountName: c.accountName, payoutRecipientCode: null! });
