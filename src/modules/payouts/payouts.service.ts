import { tellFinance } from '@/modules/staff/tell-staff';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { DataSource, EntityManager, In, LessThan, MoreThan, Not } from 'typeorm';
import { randomBytes } from 'crypto';
import {
  AllocationStatus,
  AllocationType,
  LedgerAccountCode,
  LedgerEntry,
  LedgerEntryType,
  Payment,
  PaymentAllocation,
  PaymentStatus,
  Payout,
  PayoutSettings,
  PayoutStatus,
} from '@entities/payments';
import { Landlord } from '@entities/landlord/landlord.entity';
import { AgentProfile } from '@entities/agent/agent-profile.entity';
import { Users } from '@database/entities';
import { HostPayout, Viewing, ViewingStatus } from '@database/entities/viewing/viewing.entity';
import { nairaFromKobo as naira, personName } from '@/common/utils/format';
import { shareStage } from '@/common/utils/working-days';
import { isLandlordShare, isPayable } from '@/modules/payments/landlord-share';
import { MailService } from '@/modules/mail/mail.service';
import {
  PaystackApiError,
  PaystackService,
} from '@/modules/providers/paystack/paystack.service';
import { agentSiteUrl, siteUrl } from '@/common/utils/site';
import { todayInLagos } from '@/modules/booking/tenancy';
import { accountOf, bankProblem, NO_BANK } from './bank-problem';
import { payoutHold } from './payout-holds';
import { getAllowedOrigins } from '@/config/origins.config';

/** Payout rows that mean "this share is being, or has been, paid". */
export const LIVE_PAYOUT = [PayoutStatus.ELIGIBLE, PayoutStatus.PROCESSING, PayoutStatus.SUCCESS];

const PAYABLE: Partial<Record<AllocationType, LedgerAccountCode>> = {
  RENT: LedgerAccountCode.LANDLORD_PAYABLE,
  AGENT_COMMISSION: LedgerAccountCode.AGENT_COMMISSION_PAYABLE,
  CAUTION_FEE: LedgerAccountCode.CAUTION_DEPOSIT_LIABILITY,
};
const PAID: Partial<Record<AllocationType, LedgerAccountCode>> = {
  RENT: LedgerAccountCode.LANDLORD_PAYOUT_PAID,
  AGENT_COMMISSION: LedgerAccountCode.AGENT_PAYOUT_PAID,
  CAUTION_FEE: LedgerAccountCode.LANDLORD_PAYOUT_PAID,
};
const RECOVERABLE: Partial<Record<AllocationType, LedgerAccountCode>> = {
  RENT: LedgerAccountCode.LANDLORD_PAYOUT_RECOVERABLE,
  AGENT_COMMISSION: LedgerAccountCode.AGENT_COMMISSION_RECOVERABLE,
  CAUTION_FEE: LedgerAccountCode.LANDLORD_PAYOUT_RECOVERABLE,
};

/** How each kind of share reads on a bank statement, in the ledger and in emails. */
const CALLED: Partial<Record<AllocationType, { transfer: string; ledger: string; email: string }>> = {
  RENT: { transfer: 'TuCasa rent payout', ledger: 'Rent', email: 'of rent' },
  AGENT_COMMISSION: { transfer: 'TuCasa agent commission', ledger: 'Agent commission', email: 'of commission' },
  CAUTION_FEE: { transfer: 'TuCasa caution fee', ledger: 'Kept caution fee', email: 'from a caution fee' },
};

const greetingName = (u?: Users | null) => personName(u) ?? 'there';

type Beneficiary = {
  kind: 'landlord' | 'agent';
  entity: Landlord | AgentProfile;
  user: Users | null;
};

export interface DuePayouts {
  shares: PaymentAllocation[];
  viewings: Viewing[];
  /** Failed or bounced before, with the same bank account. */
  failed: number;
  /** Waiting for one of the reasons in payout-holds.ts. */
  onHold: number;
}

export interface RunResult {
  sent: number;
  failed: number;
  skipped: number;
}

/**
 * Pays landlords their rent and agents their share by Paystack transfer.
 *
 * Each share whose 2-working-day hold has ended is sent from TuCasa's
 * Paystack balance (PayoutBatchesService decides when, and whether a second
 * person approves first). Paystack confirms each transfer by
 * webhook; transfers still unconfirmed after a while are checked directly.
 * Only a confirmed transfer marks the share paid and writes the ledger.
 */
@Injectable()
export class PayoutsService {
  private readonly logger = new Logger(PayoutsService.name);
  private running = false;

  constructor(
    private readonly ds: DataSource,
    private readonly paystack: PaystackService,
    private readonly mail: MailService,
  ) {}

  // ─── Settings ────────────────────────────────────────────────

  async settings(): Promise<PayoutSettings> {
    const repo = this.ds.getRepository(PayoutSettings);
    return (await repo.findOne({ where: { id: 1 } })) ?? (await repo.save(repo.create({ id: 1 })));
  }

  async updateSettings(adminId: string, dto: { autoEnabled: boolean }) {
    const s = await this.settings();
    s.autoEnabled = dto.autoEnabled;
    s.updatedBy = adminId;
    return this.ds.getRepository(PayoutSettings).save(s);
  }

  // ─── The daily run ───────────────────────────────────────────

  /**
   * What can go out now: shares whose hold has ended and inspection fees owed.
   * One that failed or bounced goes again by itself only once they've changed
   * their bank account; staff can add the rest back.
   */
  async due(withFailed = false): Promise<DuePayouts> {
    const out: DuePayouts = { shares: [], viewings: [], failed: 0, onHold: 0 };
    for (const a of await this.readyShares()) {
      const latest = await this.latestPayout(a.id);
      if (latest && LIVE_PAYOUT.includes(latest.status)) continue;
      const b = await this.beneficiary(a);
      if (await payoutHold(this.ds.manager, { bookingId: a.bookingId, userId: b?.user?.id })) {
        out.onHold++;
        continue;
      }
      const stuck = latest && [PayoutStatus.FAILED, PayoutStatus.REVERSED].includes(latest.status) && !this.accountChanged(latest, b);
      if (stuck) out.failed++;
      if (!stuck || withFailed) out.shares.push(a);
    }
    for (const v of await this.dueViewings()) {
      const latest = await this.latestViewingPayout(v.id);
      if (latest && LIVE_PAYOUT.includes(latest.status)) continue;
      if (await payoutHold(this.ds.manager, { viewingId: v.id, userId: v.hostUserId })) {
        out.onHold++;
        continue;
      }
      // A failed transfer moved no money, so the next run tries again. One their
      // bank refused or sent back waits until they've changed their bank account.
      const refused = latest?.status === PayoutStatus.REVERSED || !!bankProblem(latest?.failureReason);
      const stuck = latest && refused && !this.accountChanged(latest, await this.viewingBeneficiary(v.hostUserId, this.ds.manager));
      if (stuck) out.failed++;
      if (!stuck || withFailed) out.viewings.push(v);
    }
    return out;
  }

  /** Today's payouts nobody else has approved, so big days can't be split into small ones. */
  async sentAloneToday(): Promise<number> {
    const [row] = await this.ds.query(
      `SELECT coalesce(sum("amountKobo"), 0) AS "kobo" FROM "payouts"
        WHERE "createdAt" >= $1 AND "status" IN ('PROCESSING', 'SUCCESS') AND ("approvedBy" IS NULL OR "approvedBy" = "requestedBy")`,
      [new Date(`${todayInLagos()}T00:00:00+01:00`)],
    );
    return Number(row.kobo);
  }

  get busy() {
    return this.running;
  }

  /** Sends every payout that is due, or only the ones in an approved batch. adminId null = the daily run. */
  async runNow(adminId: string | null, batch?: { shareIds: string[]; viewingIds: string[]; approvedBy: string }): Promise<RunResult> {
    if (this.running) throw new ConflictException('Payouts are already being sent');
    this.running = true;
    const result: RunResult = { sent: 0, failed: 0, skipped: 0 };
    try {
      const due = await this.due(!!batch);
      const shares = due.shares.filter((a) => !batch || batch.shareIds.includes(a.id));
      const viewings = due.viewings.filter((v) => !batch || batch.viewingIds.includes(v.id));
      result.skipped = batch ? batch.shareIds.length + batch.viewingIds.length - shares.length - viewings.length : due.failed + due.onHold;
      const count = async (what: string, sending: Promise<Payout>) => {
        const payout = await sending.catch((err) => {
          this.logger.warn(`${what} not sent: ${err.message}`);
          return null;
        });
        if (!payout || payout.status === PayoutStatus.FAILED) result.failed++;
        else result.sent++;
      };
      for (const a of shares) await count(`Payout of share ${a.id}`, this.send(a.id, adminId, batch?.approvedBy));
      for (const v of viewings) await count(`Inspection payout ${v.id}`, this.sendViewing(v.id, adminId, batch?.approvedBy));
      const settings = await this.settings();
      settings.lastRunAt = new Date();
      settings.lastRunResult = { ...result };
      await this.ds.getRepository(PayoutSettings).save(settings);
      this.logger.log(`Payout run: ${JSON.stringify(result)}`);
      return result;
    } finally {
      this.running = false;
    }
  }

  /** They've added or changed their bank account since this payout. */
  private accountChanged(p: Payout, b: Beneficiary | null) {
    return p.toAccount !== null && !!b && !!accountOf(b.entity) && accountOf(b.entity) !== p.toAccount;
  }

  /** Landlord rent and agent shares whose tenant paid and whose hold has ended. */
  private async readyShares() {
    const rows = await this.ds
      .getRepository(PaymentAllocation)
      .createQueryBuilder('a')
      .innerJoinAndSelect('a.payment', 'payment', 'payment.status = :paid', { paid: PaymentStatus.SUCCESS })
      .where('a.status = :held', { held: AllocationStatus.HELD })
      .orderBy('payment.paidAt', 'ASC')
      .getMany();
    return rows.filter((a) => isPayable(a) && shareStage(a, a.payment?.paidAt).stage === 'available');
  }

  private latestPayout(allocationId: string, em: EntityManager = this.ds.manager) {
    return em.findOne(Payout, { where: { allocationId }, order: { createdAt: 'DESC' } });
  }

  /** Latest payout attempt for each share, for the admin lists. */
  async latestByAllocation(allocationIds: string[]) {
    const map = new Map<string, Payout>();
    if (!allocationIds.length) return map;
    const rows = await this.ds.getRepository(Payout).find({
      where: { allocationId: In(allocationIds) },
      order: { createdAt: 'DESC' },
    });
    for (const p of rows) if (p.allocationId && !map.has(p.allocationId)) map.set(p.allocationId, p);
    return map;
  }

  /** Throws if a Paystack transfer for one of these shares is still on its way. */
  async assertNoTransferInFlight(allocationIds: string[], em: EntityManager = this.ds.manager) {
    if (!allocationIds.length) return;
    const inFlight = await em.exists(Payout, {
      where: { allocationId: In(allocationIds), status: PayoutStatus.PROCESSING },
    });
    if (inFlight) {
      throw new ConflictException('A Paystack transfer for this is still on its way. Wait for it to finish.');
    }
  }

  // ─── Sending one share ───────────────────────────────────────

  private newReference() {
    // Paystack: 16-50 chars, lowercase letters, digits, - and _.
    return `tcpo_${randomBytes(10).toString('hex')}`;
  }

  private async beneficiary(a: PaymentAllocation, em: EntityManager = this.ds.manager): Promise<Beneficiary | null> {
    if (isLandlordShare(a) && a.beneficiaryId) {
      const l = await em.findOne(Landlord, { where: { id: a.beneficiaryId }, relations: ['user'] });
      return l ? { kind: 'landlord', entity: l, user: l.user ?? null } : null;
    }
    if (a.type === AllocationType.AGENT_COMMISSION && a.agentId) {
      const g = await em.findOne(AgentProfile, { where: { id: a.agentId }, relations: ['user'] });
      return g ? { kind: 'agent', entity: g, user: g.user ?? null } : null;
    }
    return null;
  }

  /**
   * Send one share by Paystack transfer: an admin's "Send now", approving
   * one that waited, retrying a failed one, or the daily run.
   */
  async send(allocationId: string, adminId: string | null, approvedBy = adminId, byFinance = false): Promise<Payout> {
    // 1. Check the share and claim it with a PROCESSING payout, atomically.
    const claim = await this.ds.transaction(async (em) => {
      const a = await em.findOne(PaymentAllocation, {
        where: { id: allocationId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!a || !isPayable(a)) throw new NotFoundException('Share not found');
      if (a.status !== AllocationStatus.HELD) throw new ConflictException('This share has already been settled');
      const payment = await em.findOne(Payment, { where: { id: a.paymentId } });
      if (payment?.status !== PaymentStatus.SUCCESS) {
        throw new BadRequestException("The tenant's payment didn't go through, so there's nothing to send");
      }
      const { stage, availableAt } = shareStage(a, payment.paidAt);
      if (stage === 'pending') {
        throw new BadRequestException(`This is on hold until ${availableAt?.toDateString()}.`);
      }
      const latest = await this.latestPayout(a.id, em);
      if (latest && [PayoutStatus.PROCESSING, PayoutStatus.SUCCESS].includes(latest.status)) {
        throw new ConflictException('This share is already being sent');
      }
      const b = await this.beneficiary(a, em);
      const hold = await payoutHold(em, { bookingId: a.bookingId, userId: b?.user?.id }, byFinance);
      if (hold) throw new ConflictException({ code: 'ON_HOLD', message: `${hold}.` });
      const payout =
        latest?.status === PayoutStatus.ELIGIBLE
          ? latest
          : em.create(Payout, {
              bookingId: a.bookingId,
              allocationId: a.id,
              amountKobo: a.amountKobo,
              reference: this.newReference(),
              method: 'paystack',
            });
      payout.landlordId = b?.kind === 'landlord' ? b.entity.id : null;
      payout.agentId = b?.kind === 'agent' ? b.entity.id : null;
      payout.toAccount = b ? accountOf(b.entity) : null;
      payout.requestedBy = adminId;
      if (approvedBy) payout.approvedBy = approvedBy;

      const problem = !b
        ? 'No landlord or agent found for this share'
        : !b.entity.payoutBankCode || !b.entity.payoutAccountNumber
          ? `${b.kind === 'landlord' ? 'The landlord' : 'The agent'} ${NO_BANK}`
          : null;
      payout.status = problem ? PayoutStatus.FAILED : PayoutStatus.PROCESSING;
      payout.failureReason = problem!;
      payout.processedAt = problem ? new Date() : null!;
      return { payout: await em.save(payout), allocation: a, beneficiary: b };
    });
    const { payout, allocation, beneficiary } = claim;
    if (payout.status === PayoutStatus.FAILED || !beneficiary) {
      void this.emailFailed(payout);
      return payout;
    }

    // 2. Make sure Paystack knows the bank account, then send.
    try {
      const recipient = await this.recipientFor(beneficiary);
      const res = await this.paystack.initiateTransfer({
        amountKobo: Number(allocation.amountKobo),
        recipientCode: recipient,
        reference: payout.reference,
        reason: CALLED[allocation.type]!.transfer,
      });
      payout.paystackTransferCode = res.transferCode;
      payout.paystackRecipientCode = recipient;
      payout.gatewayResponse = { initiated: res };
      await this.ds.getRepository(Payout).save(payout);
      return await this.applyStatus(payout, res.status);
    } catch (err) {
      if (err instanceof PaystackApiError) {
        // Paystack said no, so no money moved.
        return this.markFailed(payout, `Paystack: ${err.message}`);
      }
      // The network failed; the transfer may or may not exist. Leave it
      // PROCESSING so the status check asks Paystack by reference.
      this.logger.error(`Transfer ${payout.reference} unclear: ${err.message}`);
      return payout;
    }
  }

  // ─── Viewing fees ────────────────────────────────────────────

  /** Done viewings whose fee share is owed to the host. */
  private dueViewings() {
    return this.ds.getRepository(Viewing).find({
      where: { status: ViewingStatus.DONE, hostPayout: HostPayout.DUE },
      order: { startsAt: 'ASC' },
    });
  }

  private latestViewingPayout(viewingId: string, em: EntityManager = this.ds.manager) {
    return em.findOne(Payout, { where: { viewingId }, order: { createdAt: 'DESC' } });
  }

  /** Whoever showed the home: the landlord, or the agent who looks after it. */
  private async viewingBeneficiary(hostUserId: string, em: EntityManager): Promise<Beneficiary | null> {
    const l = await em.findOne(Landlord, { where: { userId: hostUserId }, relations: ['user'] });
    if (l) return { kind: 'landlord', entity: l, user: l.user ?? null };
    const g = await em.findOne(AgentProfile, { where: { userId: hostUserId }, relations: ['user'] });
    return g ? { kind: 'agent', entity: g, user: g.user ?? null } : null;
  }

  /**
   * Send the host's 90% of one viewing fee by Paystack transfer. Viewing fees
   * have no tenant Payment row (that would mark the rent paid), so the payout
   * points at the viewing instead of an allocation.
   */
  async sendViewing(viewingId: string, adminId: string | null, approvedBy = adminId): Promise<Payout> {
    const claim = await this.ds.transaction(async (em) => {
      const v = await em.findOne(Viewing, { where: { id: viewingId }, lock: { mode: 'pessimistic_write' } });
      if (!v) throw new NotFoundException('Viewing not found');
      if (v.status !== ViewingStatus.DONE || v.hostPayout !== HostPayout.DUE) {
        throw new ConflictException('Nothing is owed on this viewing right now');
      }
      const latest = await this.latestViewingPayout(v.id, em);
      if (latest && [PayoutStatus.PROCESSING, PayoutStatus.SUCCESS].includes(latest.status)) {
        throw new ConflictException('This viewing fee is already being sent');
      }
      const hold = await payoutHold(em, { viewingId: v.id, userId: v.hostUserId });
      if (hold) throw new ConflictException({ code: 'ON_HOLD', message: `${hold}.` });
      const b = await this.viewingBeneficiary(v.hostUserId, em);
      const problem = !b
        ? 'No landlord or agent found for this viewing'
        : !b.entity.payoutBankCode || !b.entity.payoutAccountNumber
          ? `${b.kind === 'landlord' ? 'The landlord' : 'The agent'} ${NO_BANK}`
          : null;
      const payout = em.create(Payout, {
        bookingId: v.bookingId,
        viewingId: v.id,
        allocationId: null,
        landlordId: b?.kind === 'landlord' ? b.entity.id : null,
        agentId: b?.kind === 'agent' ? b.entity.id : null,
        toAccount: b ? accountOf(b.entity) : null,
        amountKobo: v.hostShareKobo,
        reference: this.newReference(),
        method: 'paystack',
        requestedBy: adminId,
        ...(approvedBy ? { approvedBy } : {}),
        status: problem ? PayoutStatus.FAILED : PayoutStatus.PROCESSING,
        ...(problem ? { failureReason: problem, processedAt: new Date() } : {}),
      });
      return { payout: await em.save(payout), beneficiary: b, amountKobo: Number(v.hostShareKobo) };
    });
    const { payout, beneficiary, amountKobo } = claim;
    if (payout.status === PayoutStatus.FAILED || !beneficiary) {
      void this.emailFailed(payout);
      return payout;
    }
    try {
      const recipient = await this.recipientFor(beneficiary);
      const res = await this.paystack.initiateTransfer({
        amountKobo,
        recipientCode: recipient,
        reference: payout.reference,
        reason: 'TuCasa inspection fee',
      });
      payout.paystackTransferCode = res.transferCode;
      payout.paystackRecipientCode = recipient;
      payout.gatewayResponse = { initiated: res };
      await this.ds.getRepository(Payout).save(payout);
      return await this.applyStatus(payout, res.status);
    } catch (err) {
      if (err instanceof PaystackApiError) return this.markFailed(payout, `Paystack: ${err.message}`);
      this.logger.error(`Transfer ${payout.reference} unclear: ${err.message}`);
      return payout;
    }
  }

  private async recipientFor(b: Beneficiary): Promise<string> {
    const e = b.entity;
    if (e.payoutRecipientCode) return e.payoutRecipientCode;
    const code = await this.paystack.createRecipient({
      name: e.payoutAccountName || greetingName(b.user),
      accountNumber: e.payoutAccountNumber!,
      bankCode: e.payoutBankCode!,
    });
    e.payoutRecipientCode = code;
    if (b.kind === 'landlord') await this.ds.getRepository(Landlord).update(e.id, { payoutRecipientCode: code });
    else await this.ds.getRepository(AgentProfile).update(e.id, { payoutRecipientCode: code });
    return code;
  }

  /** Act on what Paystack says about a transfer. */
  private async applyStatus(payout: Payout, status: string, reason?: string): Promise<Payout> {
    switch (status) {
      case 'success':
        return this.markSucceeded(payout);
      case 'failed':
      case 'abandoned':
      case 'blocked':
      case 'rejected':
        return this.markFailed(payout, reason ?? `Paystack marked the transfer ${status}`);
      case 'reversed':
        return this.markReversed(payout, reason ?? 'Paystack reversed the transfer');
      case 'otp':
        return this.markFailed(
          payout,
          'Paystack wants a one-time code for transfers. Turn off OTP for transfers in the Paystack dashboard, then retry.',
        );
      default:
        return payout; // pending / received: wait for the webhook
    }
  }

  // ─── Outcomes ────────────────────────────────────────────────

  private async markSucceeded(payout: Payout): Promise<Payout> {
    let paidShare: PaymentAllocation | null = null;
    const saved = await this.ds.transaction(async (em) => {
      const p = await em.findOne(Payout, { where: { id: payout.id }, lock: { mode: 'pessimistic_write' } });
      if (!p || p.status === PayoutStatus.SUCCESS) return p ?? payout;
      if (p.viewingId) {
        p.status = PayoutStatus.SUCCESS;
        p.processedAt = new Date();
        p.failureReason = null!;
        await em.save(p);
        await em.update(Viewing, { id: p.viewingId }, { hostPayout: HostPayout.PAID });
        return p;
      }
      const a = await em.findOne(PaymentAllocation, {
        where: { id: p.allocationId! },
        lock: { mode: 'pessimistic_write' },
      });
      if (!a) throw new NotFoundException('Share not found');
      p.status = PayoutStatus.SUCCESS;
      p.processedAt = new Date();
      p.failureReason = null!;
      await em.save(p);

      const base = {
        bookingId: a.bookingId,
        paymentId: a.paymentId,
        payoutId: p.id,
        amountKobo: a.amountKobo,
        metadata: { allocationId: a.id, reference: p.reference, transferCode: p.paystackTransferCode },
      };
      a.releasedAt = new Date();
      a.releaseReference = p.reference;
      a.releasedById = p.requestedBy;
      if (a.status === AllocationStatus.REFUNDED) {
        // The tenant was refunded while the money was on its way: the
        // landlord or agent now owes it back.
        await em.save(a);
        const description = `Paid out after the tenant was refunded, to recover (${p.reference})`;
        await em.save(
          em.create(LedgerEntry, [
            { ...base, description, accountCode: RECOVERABLE[a.type]!, entryType: LedgerEntryType.DEBIT },
            { ...base, description, accountCode: PAID[a.type]!, entryType: LedgerEntryType.CREDIT },
          ]),
        );
        return p;
      }
      a.status = AllocationStatus.RELEASED;
      await em.save(a);
      const description = `${CALLED[a.type]!.ledger} paid out by Paystack transfer (${p.reference})`;
      await em.save(
        em.create(LedgerEntry, [
          { ...base, description, accountCode: PAYABLE[a.type]!, entryType: LedgerEntryType.DEBIT },
          { ...base, description, accountCode: PAID[a.type]!, entryType: LedgerEntryType.CREDIT },
        ]),
      );
      paidShare = a;
      return p;
    });
    if (paidShare) void this.emailPaid(paidShare, saved);
    return saved;
  }

  private async markFailed(payout: Payout, reason: string): Promise<Payout> {
    payout.status = PayoutStatus.FAILED;
    payout.failureReason = reason;
    payout.processedAt = new Date();
    this.logger.warn(`Payout ${payout.reference} failed: ${reason}`);
    const saved = await this.ds.getRepository(Payout).save(payout);
    void this.emailFailed(saved);
    return saved;
  }

  /** Paystack sent the money back: the share is owed again. */
  private async markReversed(payout: Payout, reason: string): Promise<Payout> {
    const saved = await this.reverse(payout, reason);
    void this.emailFailed(saved);
    return saved;
  }

  private reverse(payout: Payout, reason: string): Promise<Payout> {
    return this.ds.transaction(async (em) => {
      const p = await em.findOne(Payout, { where: { id: payout.id }, lock: { mode: 'pessimistic_write' } });
      if (!p) return payout;
      const wasPaid = p.status === PayoutStatus.SUCCESS;
      p.status = PayoutStatus.REVERSED;
      p.failureReason = reason;
      await em.save(p);
      if (!wasPaid) return p;
      if (p.viewingId) {
        // The fee is owed again; an admin retries once the account is fixed.
        await em.update(Viewing, { id: p.viewingId, hostPayout: HostPayout.PAID }, { hostPayout: HostPayout.DUE });
        return p;
      }
      const a = await em.findOne(PaymentAllocation, {
        where: { id: p.allocationId! },
        lock: { mode: 'pessimistic_write' },
      });
      if (!a || a.releaseReference !== p.reference) return p;
      const recover = a.status === AllocationStatus.REFUNDED;
      const base = {
        bookingId: a.bookingId,
        paymentId: a.paymentId,
        payoutId: p.id,
        amountKobo: a.amountKobo,
        metadata: { allocationId: a.id, reference: p.reference },
        description: `Paystack transfer ${p.reference} reversed`,
      };
      await em.save(
        em.create(LedgerEntry, [
          { ...base, accountCode: PAID[a.type]!, entryType: LedgerEntryType.DEBIT },
          {
            ...base,
            accountCode: recover ? RECOVERABLE[a.type]! : PAYABLE[a.type]!,
            entryType: LedgerEntryType.CREDIT,
          },
        ]),
      );
      if (!recover) a.status = AllocationStatus.HELD;
      a.releasedAt = null;
      a.releaseReference = null!;
      a.releasedById = null!;
      await em.save(a);
      return p;
    });
  }

  /** Paystack webhook: transfer.success / transfer.failed / transfer.reversed. */
  async handleTransferEvent(event: string, data: { reference?: string; reason?: string; failures?: any }) {
    if (!data?.reference) return;
    const payout = await this.ds.getRepository(Payout).findOne({ where: { reference: data.reference } });
    if (!payout) {
      this.logger.warn(`Transfer webhook for unknown reference ${data.reference}`);
      return;
    }
    await this.applyStatus(payout, event.replace('transfer.', ''), data.failures?.message ?? data.reason);
  }

  /** Webhooks can be missed (local dev gets none): ask Paystack about older ones. */
  @Cron(CronExpression.EVERY_10_MINUTES, { name: 'payout-status-check' })
  async checkInFlight() {
    const stale = await this.ds.getRepository(Payout).find({
      where: {
        status: PayoutStatus.PROCESSING,
        method: 'paystack',
        updatedAt: LessThan(new Date(Date.now() - 2 * 60_000)),
      },
      take: 50,
    });
    for (const p of stale) {
      try {
        const res = await this.paystack.verifyTransfer(p.reference);
        if (!res) {
          // Paystack never received it, so nothing was sent.
          if (Date.now() - p.createdAt.getTime() > 15 * 60_000) {
            await this.markFailed(p, 'Paystack has no record of this transfer');
          }
          continue;
        }
        if (res.transferCode && !p.paystackTransferCode) {
          p.paystackTransferCode = res.transferCode;
          await this.ds.getRepository(Payout).save(p);
        }
        await this.applyStatus(p, res.status, res.reason);
      } catch (err) {
        this.logger.warn(`Couldn't check transfer ${p.reference}: ${err.message}`);
      }
    }
  }

  /** Tells them once about each bank account that didn't work, not for every payout it stops. */
  private async emailFailed(p: Payout) {
    void tellFinance(this.ds.manager, this.mail, `A payout of ${naira(Number(p.amountKobo))} failed`, [p.failureReason ?? 'The bank gave no reason.', `Reference: ${p.reference}`], '/payments/payouts?tab=failed', 'staff_payout_failed');
    try {
      const why = bankProblem(p.failureReason);
      const who = p.landlordId ? { landlordId: p.landlordId } : p.agentId ? { agentId: p.agentId } : null;
      if (!why || !who) return;
      const told = await this.ds.getRepository(Payout).exists({
        where: {
          ...who,
          id: Not(p.id),
          status: In([PayoutStatus.FAILED, PayoutStatus.REVERSED]),
          toAccount: p.toAccount ?? '',
          createdAt: MoreThan(new Date(Date.now() - 30 * 864e5)),
        },
      });
      if (told) return;
      const owner = p.landlordId
        ? await this.ds.getRepository(Landlord).findOne({ where: { id: p.landlordId }, relations: ['user'] })
        : await this.ds.getRepository(AgentProfile).findOne({ where: { id: p.agentId! }, relations: ['user'] });
      if (!owner?.user?.email) return;
      await this.mail.sendAgentNotice(
        owner.user.email,
        `We couldn't send ${naira(Number(p.amountKobo))} to your bank`,
        [why, "The money is safe with TuCasa. Fix your bank details and we'll try again on the next working day."],
        { url: p.landlordId ? `${siteUrl()}/landlord/money#bank` : `${agentSiteUrl()}/earnings/bank`, label: 'Update bank details' },
      );
    } catch (err) {
      this.logger.warn(`Couldn't email about failed payout ${p.reference}: ${err.message}`);
    }
  }

  private async emailPaid(a: PaymentAllocation, p: Payout) {
    try {
      const b = await this.beneficiary(a);
      if (!b?.user?.email) return;
      const site = process.env.FRONTEND_URL ?? getAllowedOrigins()[0];
      const amount = naira(Number(a.amountKobo));
      const acct = b.entity.payoutAccountNumber ? ` ending ${b.entity.payoutAccountNumber.slice(-4)}` : '';
      await this.mail.sendAgentNotice(
        b.user.email,
        `TuCasa sent you ${amount}`,
        [
          `Hi ${greetingName(b.user)},`,
          `TuCasa has sent ${amount} ${CALLED[a.type]!.email} to your bank account${acct}. It usually arrives within minutes. Reference: ${p.reference}.`,
        ],
        b.kind === 'landlord' ? { url: `${site}/landlord/dashboard`, label: 'See your rent' } : undefined,
        undefined,
        false,
        'payout',
      );
    } catch (err) {
      this.logger.warn(`Couldn't email about payout ${p.reference}: ${err.message}`);
    }
  }
}
