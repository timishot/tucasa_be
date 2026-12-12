import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { DataSource, EntityManager, In, LessThan } from 'typeorm';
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
import { shareStage } from '@/common/utils/working-days';
import { MailService } from '@/modules/mail/mail.service';
import {
  PaystackApiError,
  PaystackService,
} from '@/modules/providers/paystack/paystack.service';
import { getAllowedOrigins } from '@/config/origins.config';

/** Payout rows that mean "this share is being, or has been, paid". */
export const LIVE_PAYOUT = [PayoutStatus.ELIGIBLE, PayoutStatus.PROCESSING, PayoutStatus.SUCCESS];

const PAYABLE: Partial<Record<AllocationType, LedgerAccountCode>> = {
  RENT: LedgerAccountCode.LANDLORD_PAYABLE,
  AGENT_COMMISSION: LedgerAccountCode.AGENT_COMMISSION_PAYABLE,
};
const PAID: Partial<Record<AllocationType, LedgerAccountCode>> = {
  RENT: LedgerAccountCode.LANDLORD_PAYOUT_PAID,
  AGENT_COMMISSION: LedgerAccountCode.AGENT_PAYOUT_PAID,
};
const RECOVERABLE: Partial<Record<AllocationType, LedgerAccountCode>> = {
  RENT: LedgerAccountCode.LANDLORD_PAYOUT_RECOVERABLE,
  AGENT_COMMISSION: LedgerAccountCode.AGENT_COMMISSION_RECOVERABLE,
};

const naira = (kobo: number) =>
  new Intl.NumberFormat('en-NG', { style: 'currency', currency: 'NGN', maximumFractionDigits: 0 }).format(kobo / 100);

const personName = (u?: Users | null) =>
  ([u?.firstName, u?.lastName].filter(Boolean).join(' ') || u?.name || '').trim() || 'there';

type Beneficiary = {
  kind: 'landlord' | 'agent';
  entity: Landlord | AgentProfile;
  user: Users | null;
};

export interface RunResult {
  sent: number;
  waitingApproval: number;
  failed: number;
  skipped: number;
}

/**
 * Pays landlords their rent and agents their share by Paystack transfer.
 *
 * Every working morning (when switched on) each share whose 2-working-day
 * hold has ended is sent from TuCasa's Paystack balance; shares above the
 * approval limit wait for an admin. Paystack confirms each transfer by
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

  async updateSettings(adminId: string, dto: { autoEnabled?: boolean; approvalThresholdKobo?: number | null }) {
    const s = await this.settings();
    if (dto.autoEnabled !== undefined) s.autoEnabled = dto.autoEnabled;
    if (dto.approvalThresholdKobo !== undefined) s.approvalThresholdKobo = dto.approvalThresholdKobo;
    s.updatedBy = adminId;
    return this.ds.getRepository(PayoutSettings).save(s);
  }

  // ─── The daily run ───────────────────────────────────────────

  @Cron('0 9 * * 1-5', { name: 'auto-payouts', timeZone: 'Africa/Lagos' })
  async scheduledRun() {
    const s = await this.settings();
    if (!s.autoEnabled) return;
    this.logger.log('Automatic payouts: daily run');
    await this.runNow(null);
  }

  /** Send every share that is ready, now. adminId null = the daily run. */
  async runNow(adminId: string | null): Promise<RunResult> {
    if (this.running) throw new ConflictException('Payouts are already being sent');
    this.running = true;
    const result: RunResult = { sent: 0, waitingApproval: 0, failed: 0, skipped: 0 };
    try {
      const settings = await this.settings();
      const limit = settings.approvalThresholdKobo != null ? Number(settings.approvalThresholdKobo) : null;
      for (const a of await this.readyShares()) {
        const latest = await this.latestPayout(a.id);
        if (latest && LIVE_PAYOUT.includes(latest.status)) continue;
        // A share that failed or bounced waits for an admin to fix the account and retry.
        if (latest && [PayoutStatus.FAILED, PayoutStatus.REVERSED].includes(latest.status)) {
          result.skipped++;
          continue;
        }
        if (limit !== null && Number(a.amountKobo) > limit) {
          await this.holdForApproval(a);
          result.waitingApproval++;
          continue;
        }
        const payout = await this.send(a.id, adminId).catch((err) => {
          this.logger.warn(`Payout of share ${a.id} not sent: ${err.message}`);
          return null;
        });
        if (!payout || payout.status === PayoutStatus.FAILED) result.failed++;
        else result.sent++;
      }
      // Viewing fees owed to whoever showed the home.
      for (const v of await this.dueViewings()) {
        const latest = await this.latestViewingPayout(v.id);
        if (latest && LIVE_PAYOUT.includes(latest.status)) continue;
        // There's no admin retry button for viewing fees: a failed transfer
        // moved no money, so the next run tries again (e.g. once the host adds
        // a bank account). A reversed one waits for someone to look at it.
        if (latest?.status === PayoutStatus.REVERSED) {
          result.skipped++;
          continue;
        }
        if (limit !== null && Number(v.hostShareKobo) > limit) {
          result.waitingApproval++;
          continue;
        }
        const payout = await this.sendViewing(v.id, adminId).catch((err) => {
          this.logger.warn(`Viewing payout ${v.id} not sent: ${err.message}`);
          return null;
        });
        if (!payout || payout.status === PayoutStatus.FAILED) result.failed++;
        else result.sent++;
      }
      settings.lastRunAt = new Date();
      settings.lastRunResult = { ...result };
      await this.ds.getRepository(PayoutSettings).save(settings);
      this.logger.log(`Payout run: ${JSON.stringify(result)}`);
      return result;
    } finally {
      this.running = false;
    }
  }

  /** Landlord rent and agent shares whose tenant paid and whose hold has ended. */
  private async readyShares() {
    const rows = await this.ds
      .getRepository(PaymentAllocation)
      .createQueryBuilder('a')
      .innerJoinAndSelect('a.payment', 'payment', 'payment.status = :paid', { paid: PaymentStatus.SUCCESS })
      .where('a.type IN (:...types)', { types: [AllocationType.RENT, AllocationType.AGENT_COMMISSION] })
      .andWhere('a.status = :held', { held: AllocationStatus.HELD })
      .orderBy('payment.paidAt', 'ASC')
      .getMany();
    return rows.filter((a) => shareStage(a, a.payment?.paidAt).stage === 'available');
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

  private async holdForApproval(a: PaymentAllocation) {
    const b = await this.beneficiary(a);
    const repo = this.ds.getRepository(Payout);
    await repo.save(
      repo.create({
        bookingId: a.bookingId,
        landlordId: b?.kind === 'landlord' ? b.entity.id : null,
        agentId: b?.kind === 'agent' ? b.entity.id : null,
        allocationId: a.id,
        amountKobo: a.amountKobo,
        reference: this.newReference(),
        status: PayoutStatus.ELIGIBLE,
        method: 'paystack',
      }),
    );
  }

  // ─── Sending one share ───────────────────────────────────────

  private newReference() {
    // Paystack: 16-50 chars, lowercase letters, digits, - and _.
    return `tcpo_${randomBytes(10).toString('hex')}`;
  }

  private async beneficiary(a: PaymentAllocation, em: EntityManager = this.ds.manager): Promise<Beneficiary | null> {
    if (a.type === AllocationType.RENT && a.beneficiaryId) {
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
  async send(allocationId: string, adminId: string | null): Promise<Payout> {
    // 1. Check the share and claim it with a PROCESSING payout, atomically.
    const claim = await this.ds.transaction(async (em) => {
      const a = await em.findOne(PaymentAllocation, {
        where: { id: allocationId, type: In([AllocationType.RENT, AllocationType.AGENT_COMMISSION]) },
        lock: { mode: 'pessimistic_write' },
      });
      if (!a) throw new NotFoundException('Share not found');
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
      payout.requestedBy = adminId;
      if (adminId) payout.approvedBy = adminId;

      const problem = !b
        ? 'No landlord or agent found for this share'
        : !b.entity.payoutBankCode || !b.entity.payoutAccountNumber
          ? `${b.kind === 'landlord' ? 'The landlord' : 'The agent'} hasn't added a checked bank account yet`
          : null;
      payout.status = problem ? PayoutStatus.FAILED : PayoutStatus.PROCESSING;
      payout.failureReason = problem!;
      payout.processedAt = problem ? new Date() : null!;
      return { payout: await em.save(payout), allocation: a, beneficiary: b };
    });
    const { payout, allocation, beneficiary } = claim;
    if (payout.status === PayoutStatus.FAILED || !beneficiary) return payout;

    // 2. Make sure Paystack knows the bank account, then send.
    try {
      const recipient = await this.recipientFor(beneficiary);
      const res = await this.paystack.initiateTransfer({
        amountKobo: Number(allocation.amountKobo),
        recipientCode: recipient,
        reference: payout.reference,
        reason: allocation.type === AllocationType.RENT ? 'TuCasa rent payout' : 'TuCasa agent commission',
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
  async sendViewing(viewingId: string, adminId: string | null): Promise<Payout> {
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
      const b = await this.viewingBeneficiary(v.hostUserId, em);
      const problem = !b
        ? 'No landlord or agent found for this viewing'
        : !b.entity.payoutBankCode || !b.entity.payoutAccountNumber
          ? `${b.kind === 'landlord' ? 'The landlord' : 'The agent'} hasn't added a checked bank account yet`
          : null;
      const payout = em.create(Payout, {
        bookingId: v.bookingId,
        viewingId: v.id,
        allocationId: null,
        landlordId: b?.kind === 'landlord' ? b.entity.id : null,
        agentId: b?.kind === 'agent' ? b.entity.id : null,
        amountKobo: v.hostShareKobo,
        reference: this.newReference(),
        method: 'paystack',
        requestedBy: adminId,
        ...(adminId ? { approvedBy: adminId } : {}),
        status: problem ? PayoutStatus.FAILED : PayoutStatus.PROCESSING,
        ...(problem ? { failureReason: problem, processedAt: new Date() } : {}),
      });
      return { payout: await em.save(payout), beneficiary: b, amountKobo: Number(v.hostShareKobo) };
    });
    const { payout, beneficiary, amountKobo } = claim;
    if (payout.status === PayoutStatus.FAILED || !beneficiary) return payout;
    try {
      const recipient = await this.recipientFor(beneficiary);
      const res = await this.paystack.initiateTransfer({
        amountKobo,
        recipientCode: recipient,
        reference: payout.reference,
        reason: 'TuCasa viewing fee',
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
      name: e.payoutAccountName || personName(b.user),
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
      const description = `${a.type === AllocationType.RENT ? 'Rent' : 'Agent commission'} paid out by Paystack transfer (${p.reference})`;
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
    return this.ds.getRepository(Payout).save(payout);
  }

  /** Paystack sent the money back: the share is owed again. */
  private async markReversed(payout: Payout, reason: string): Promise<Payout> {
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
          `Hi ${personName(b.user)},`,
          `TuCasa has sent ${amount} ${b.kind === 'landlord' ? 'of rent' : 'of commission'} to your bank account${acct}. It usually arrives within minutes. Reference: ${p.reference}.`,
        ],
        b.kind === 'landlord' ? { url: `${site}/landlord/dashboard`, label: 'See your rent' } : undefined,
      );
    } catch (err) {
      this.logger.warn(`Couldn't email about payout ${p.reference}: ${err.message}`);
    }
  }
}
