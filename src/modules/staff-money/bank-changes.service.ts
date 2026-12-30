import { BadRequestException, ConflictException, HttpException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { DataSource, In, Not } from 'typeorm';
import { Users } from '@database/entities';
import { AgentProfile } from '@entities/agent/agent-profile.entity';
import { Landlord } from '@entities/landlord/landlord.entity';
import { BankChange } from '@entities/staff/bank-change.entity';
import type { StaffMember } from '@entities/staff/staff-member.entity';
import { idFileType, MAX_ID_FILE_BYTES, type UploadedDocument } from '@/common/utils/file-type';
import { personName } from '@/common/utils/format';
import { ApprovalsService } from '@/modules/approvals/approvals.service';
import { MailService } from '@/modules/mail/mail.service';
import { MinioService } from '@/modules/minio/minio.service';
import { PaystackService, STAFF_LOOKUPS_A_DAY } from '@/modules/providers/paystack/paystack.service';
import { StaffItemsService } from '@/modules/staff/staff-items.service';
import { zonesSeen } from '@/modules/staff/staff-powers';
import { StaffService } from '@/modules/staff/staff.service';
import { AccountCodesService } from '@/modules/payout-accounts/account-codes.service';
import type { StartBankChangeDto } from './staff-money.dto';

/** "0698 •••• 417" */
export const masked = (n?: string | null) => (n ? `${n.slice(0, 4)} •••• ${n.slice(-3)}` : null);

const words = (name: string) => name.toLowerCase().replace(/[^a-z\s]/g, ' ').split(/\s+/).filter((w) => w.length > 1);

/** At least two of their names are on the bank account, in any order. */
export function nameMatches(person: string | null, account: string): boolean {
  const theirs = words(person ?? '');
  const bank = words(account);
  const shared = theirs.filter((w) => bank.includes(w)).length;
  return shared >= Math.min(2, theirs.length) && shared > 0;
}

type Payee = { user: Users; kind: 'landlord' | 'agent'; entity: Landlord | AgentProfile; name: string };

/** Changing where a landlord or agent is paid, when they ask us to. */
@Injectable()
export class BankChangesService {
  private readonly logger = new Logger(BankChangesService.name);

  constructor(
    private readonly ds: DataSource,
    private readonly approvals: ApprovalsService,
    private readonly staff: StaffService,
    private readonly paystack: PaystackService,
    private readonly files: MinioService,
    private readonly mail: MailService,
    private readonly codes: AccountCodesService,
    private readonly items: StaffItemsService,
  ) {
    approvals.handle('bank_account', { approve: (a) => this.apply(a.data.changeId), drop: (a, status) => this.dropped(a.data.changeId, status, a.note) });
  }

  private repo() {
    return this.ds.getRepository(BankChange);
  }

  private async payee(userId: string): Promise<Payee> {
    const user = await this.ds.getRepository(Users).findOneBy({ id: userId });
    const landlord = await this.ds.getRepository(Landlord).findOneBy({ userId });
    const agent = landlord ? null : await this.ds.getRepository(AgentProfile).findOneBy({ userId });
    const entity = landlord ?? agent;
    if (!user || !entity) throw new NotFoundException('Only landlords and agents have a payout account');
    return { user, kind: landlord ? 'landlord' : 'agent', entity, name: landlord?.businessName || personName(user) || 'Someone' };
  }

  private open(userId: string) {
    return this.repo().findOne({ where: { userId, source: 'staff', status: In(['code', 'waiting']) } });
  }

  async view(me: StaffMember, userId: string) {
    const p = await this.payee(userId);
    const [open, last, history] = await Promise.all([this.open(userId), this.approvals.latestFor(me, 'bank_account', p.entity.id), this.staff.historyOf(me, userId)]);
    return {
      name: p.name,
      kind: p.kind,
      phone: p.user.phoneNumberVerified ? p.user.phoneNumber : null,
      email: p.user.email,
      now: p.entity.payoutAccountNumber ? { bankName: p.entity.payoutBankName, accountNumber: masked(p.entity.payoutAccountNumber), accountName: p.entity.payoutAccountName } : null,
      open: open ? await this.changeView(open, p) : null,
      approval: last,
      history,
    };
  }

  private async changeView(c: BankChange, p: Payee) {
    return {
      id: c.id,
      status: c.status,
      bankName: c.bankName,
      accountNumber: masked(c.accountNumber),
      accountName: c.accountName,
      nameMatches: nameMatches(p.name, c.accountName) || nameMatches(personName(p.user), c.accountName),
      why: c.why,
      proof: c.proof ? await this.files.privateLink(c.proof) : null,
      codeSentAt: c.codeSentAt,
      codeSentTo: this.codes.sentTo(p.user),
      confirmedAt: c.confirmedAt,
      createdAt: c.createdAt,
    };
  }

  /** This form comes with a file, so who it's about is only known here, after the usual zone check. */
  private async inMyZone(me: StaffMember, userId: string) {
    const seen = zonesSeen(me);
    if (!seen) return;
    const item = await this.items.find('user', userId);
    if (!item) throw new NotFoundException('Nothing here with this link');
    if (item.zoneIds.length && !item.zoneIds.some((z) => seen.includes(z))) throw await this.staff.notYourZone(me, item.zoneIds[0], item.name);
  }

  async start(me: StaffMember, dto: StartBankChangeDto, file: UploadedDocument | undefined) {
    await this.inMyZone(me, dto.userId);
    const p = await this.payee(dto.userId);
    await this.codes.assertNotGuessing(dto.userId);
    if (await this.open(dto.userId)) throw new ConflictException({ code: 'ALREADY_WAITING', message: `${p.name} already has an account change going on.` });
    if (p.entity.payoutAccountNumber === dto.accountNumber && p.entity.payoutBankCode === dto.bankCode) throw new BadRequestException("That's the account they already use");
    if (!file) throw new BadRequestException('Add a letter or statement from the bank');
    const type = idFileType(file.buffer);
    if (!type || file.size > MAX_ID_FILE_BYTES) throw new BadRequestException('Use a PDF, JPG or PNG up to 10 MB');
    const bank = await this.paystack.verifyBankAccount(dto.accountNumber, dto.bankCode, me.userId, STAFF_LOOKUPS_A_DAY).catch((err) => {
      if (err instanceof HttpException) throw err;
      throw new BadRequestException(`We couldn't check that account with the bank: ${String(err.message).replace(/\.+$/, '')}. Check the number and bank.`);
    });
    const proof = `bank-changes/${dto.userId}/${randomUUID()}.${type.ext}`;
    await this.files.putPrivate(proof, file.buffer, type.type);
    // One they started themselves and didn't finish gives way to this one.
    await this.repo().update({ userId: dto.userId, source: Not('staff'), status: 'code' }, { status: 'cancelled', codeHash: null });
    const c = await this.repo().save(this.repo().create({ userId: dto.userId, ...bank, proof, why: dto.why.trim(), createdById: me.userId }));
    await this.staff.log(me, { did: `Started changing ${p.name}'s payout account to ${bank.bankName}`, itemType: p.kind, itemId: p.entity.id, item: p.name, why: dto.why.trim() });
    await this.codes.send(c, p.user);
    return this.view(me, dto.userId);
  }

  private async mine(id: string) {
    const c = await this.repo().findOneBy({ id, source: 'staff' });
    if (!c) throw new NotFoundException('Account change not found');
    return c;
  }

  async again(me: StaffMember, id: string) {
    const c = await this.mine(id);
    if (c.status !== 'code') throw new ConflictException('They already confirmed this');
    const p = await this.payee(c.userId);
    await this.codes.again(c, p.user);
    await this.staff.log(me, { did: `Sent ${p.name} another code for their payout account`, itemType: p.kind, itemId: p.entity.id, item: p.name });
    return this.view(me, c.userId);
  }

  async confirm(me: StaffMember, id: string, code: string) {
    const c = await this.mine(id);
    if (c.status !== 'code') throw new ConflictException('They already confirmed this');
    await this.codes.check(c, code);
    const p = await this.payee(c.userId);
    const { entity } = p;
    const old = entity.payoutAccountNumber ? `${entity.payoutBankName}, ${masked(entity.payoutAccountNumber)}` : 'None yet';
    const match = nameMatches(p.name, c.accountName) || nameMatches(personName(p.user), c.accountName);
    // Theirs from here, and their payouts wait. Only one press gets this far.
    const { affected } = await this.repo().update({ id, status: 'code' }, { status: 'waiting', confirmedAt: new Date(), codeHash: null });
    if (!affected) throw new ConflictException('They already confirmed this');
    const wrong = await this.codes.wrongToday(c.userId);
    const asked = this.approvals.raise(me, {
      kind: 'bank_account',
      title: `New payout account for ${p.name}`,
      reason: c.why,
      data: { changeId: c.id },
      itemType: p.kind,
      itemId: p.entity.id,
      item: p.name,
      detail: {
        groups: [
          { title: 'Payout account', rows: [['Now', old], ['Asked for', `${c.bankName}, ${masked(c.accountNumber)}`], ['Name on the account', c.accountName]] },
          { title: 'Checks', rows: [['Name matches', match ? 'Yes' : `No, their name here is ${p.name}`], ['Confirmed by code', wrong ? `Yes, after ${wrong} wrong ${wrong === 1 ? 'code' : 'codes'}` : 'Yes'], ['Letter from the bank', 'Open it on their page']] },
        ],
        approve: { title: 'Approve the new account?', text: `Everything we owe ${p.name} from now on goes to ${c.bankName}, ${masked(c.accountNumber)}. We tell them by email.`, action: 'Approve change' },
        back: { title: 'Decline the new account?', text: 'Their payouts carry on to the old account. Whoever asked sees your reason.' },
        meanwhile: `${p.name}'s payouts are held until then.`,
        done: `${p.name} is now paid to ${c.bankName}, ${masked(c.accountNumber)}.`,
        href: `/payout-account/${c.userId}`,
      },
    });
    await asked.catch(async (err) => {
      // Nobody was asked, so the same code still works.
      await this.repo().update({ id, status: 'waiting' }, { status: 'code', confirmedAt: null, codeHash: c.codeHash });
      throw err;
    });
    return this.view(me, c.userId);
  }

  async cancel(me: StaffMember, id: string) {
    const c = await this.mine(id);
    if (c.status !== 'code') throw new ConflictException('Take back the approval instead');
    const { affected } = await this.repo().update({ id, status: 'code' }, { status: 'cancelled', codeHash: null });
    if (!affected) throw new ConflictException('Take back the approval instead');
    return this.view(me, c.userId);
  }

  private async apply(id: string) {
    const c = await this.mine(id);
    if (c.status !== 'waiting') throw new ConflictException('This change is no longer waiting');
    const p = await this.payee(c.userId);
    const { bankName, bankCode, accountNumber, accountName } = c;
    // A new account needs a new Paystack recipient.
    await this.ds.getRepository<Landlord | AgentProfile>(p.kind === 'landlord' ? Landlord : AgentProfile).update(p.entity.id, { payoutBankName: bankName, payoutBankCode: bankCode, payoutAccountNumber: accountNumber, payoutAccountName: accountName, payoutRecipientCode: null! });
    await this.repo().update(id, { status: 'approved' });
    this.tell(p, 'Your payout account has changed', [`From now on we pay you to ${bankName}, account ending ${accountNumber.slice(-3)}.`, "If you didn't ask for this, reply to this email straight away."]);
  }

  private async dropped(id: string, status: 'sent_back' | 'taken_back', note: string | null) {
    const c = await this.mine(id);
    await this.repo().update(id, { status: 'cancelled' });
    const p = await this.payee(c.userId);
    if (status === 'sent_back') this.tell(p, "We couldn't change your payout account", ['Your payouts carry on to the account you had before.', ...(note ? [note] : []), 'Reply to this email and we can try again.']);
  }

  private tell(p: Payee, subject: string, lines: string[]) {
    void this.mail.sendAgentNotice(p.user.email, subject, lines).catch((err) => this.logger.warn(`${subject}: ${err.message}`));
  }
}
