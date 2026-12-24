import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import { randomBytes } from 'crypto';
import {
  AllocationStatus,
  AllocationType,
  BeneficiaryType,
  LedgerAccountCode,
  LedgerEntry,
  LedgerEntryType,
  Payment,
  PaymentAllocation,
  PaymentStatus,
  Payout,
  PayoutStatus,
  Refund,
  RefundStatus,
} from '@entities/payments';
import { stayBookingIds } from '@/modules/payments/caution-held';
import { PaystackService } from '@/modules/providers/paystack/paystack.service';

const { CAUTION_DEPOSIT_LIABILITY, LANDLORD_PAYABLE, TU_CASA_COMMISSION_REVENUE, REFUND_PAYABLE, PAYSTACK_CLEARING } = LedgerAccountCode;

/**
 * Sends part of a payment back: the caution fee TuCasa holds (or the part a
 * landlord keeps), or a part refund when a home wasn't as listed. The payment
 * stays paid and the booking is left alone, so this is kept apart from
 * refunding a whole payment.
 */
@Injectable()
export class CautionService {
  private readonly logger = new Logger(CautionService.name);

  constructor(
    private readonly ds: DataSource,
    private readonly paystack: PaystackService,
  ) {}

  /** Records money going back to the tenant. Once the caller's transaction is saved, pass each refund to `send`. */
  async giveBackIn(em: EntityManager, bookingId: string, amountKobo: number, by: string, reason: string): Promise<string[]> {
    const refunds: string[] = [];
    for (const { share, kobo } of await this.takeIn(em, bookingId, amountKobo)) {
      const now = new Date();
      const refund = await em.save(
        em.create(Refund, {
          paymentId: share.paymentId,
          bookingId,
          reference: `RF-${randomBytes(5).toString('hex').toUpperCase()}`,
          amountKobo: kobo,
          forCaution: true,
          reason,
          status: RefundStatus.PROCESSING,
          requestedBy: by,
          gatewayResponse: { method: 'paystack' },
        }),
      );
      await this.partIn(em, share, kobo, { status: AllocationStatus.REFUNDED, refundedAt: now, beneficiaryType: BeneficiaryType.TENANT });
      await this.moveIn(em, refund, CAUTION_DEPOSIT_LIABILITY, REFUND_PAYABLE, `Caution fee to go back to the tenant (${refund.reference})`);
      refunds.push(refund.id);
    }
    return refunds;
  }

  /** Part of the money back while the stay goes on, out of TuCasa's fee or out of rent we haven't sent yet. */
  async partBack(p: { paymentId: string; kobo: number; from: 'fee' | 'rent'; by: string; approvedBy: string; reason: string }): Promise<Refund> {
    const refund = await this.ds.transaction(async (em) => {
      const lock = { mode: 'pessimistic_write' } as const;
      const payment = await em.findOne(Payment, { where: { id: p.paymentId }, lock });
      if (payment?.status !== PaymentStatus.SUCCESS) throw new ConflictException('This payment has already been refunded');
      if (!payment.paystackReference) throw new BadRequestException('This payment has no Paystack transaction to refund part of');
      const share = await em.findOne(PaymentAllocation, {
        where: { paymentId: p.paymentId, type: p.from === 'fee' ? AllocationType.COMMISSION : AllocationType.RENT, status: AllocationStatus.HELD },
        lock,
      });
      if (!share) throw new ConflictException(p.from === 'fee' ? 'There is no service fee left to give back' : "The landlord's money has already gone out, so part of it can't be refunded from here");
      if (await em.exists(Payout, { where: { allocationId: share.id, status: PayoutStatus.PROCESSING } })) throw new ConflictException('A transfer to the landlord is still on its way. Wait for it to finish.');
      if (p.kobo <= 0 || p.kobo > Number(share.amountKobo)) throw new BadRequestException(p.from === 'fee' ? "That's more than the service fee" : "That's more than the landlord's payout");
      const saved = await em.save(
        em.create(Refund, {
          paymentId: p.paymentId,
          bookingId: payment.bookingId,
          reference: `RF-${randomBytes(5).toString('hex').toUpperCase()}`,
          amountKobo: p.kobo,
          forCaution: true,
          takenFrom: p.from,
          reason: p.reason,
          status: RefundStatus.PROCESSING,
          requestedBy: p.by,
          approvedBy: p.approvedBy,
          gatewayResponse: { method: 'paystack' },
        }),
      );
      await this.partIn(em, share, p.kobo, { status: AllocationStatus.REFUNDED, refundedAt: new Date(), beneficiaryType: share.beneficiaryType, beneficiaryId: share.beneficiaryId, availableAt: share.availableAt });
      await this.moveIn(em, saved, p.from === 'fee' ? TU_CASA_COMMISSION_REVENUE : LANDLORD_PAYABLE, REFUND_PAYABLE, `Part refund ${saved.reference}`);
      return saved;
    });
    await this.send(refund.id);
    return refund;
  }

  /** Turns part of it into money owed to the landlord. It goes out with the next payouts. */
  async keepIn(em: EntityManager, bookingId: string, amountKobo: number, landlordId: string): Promise<void> {
    for (const { share, kobo } of await this.takeIn(em, bookingId, amountKobo)) {
      await this.partIn(em, share, kobo, { status: AllocationStatus.HELD, beneficiaryType: BeneficiaryType.LANDLORD, beneficiaryId: landlordId, availableAt: new Date() });
    }
  }

  /** Asks Paystack to send it. If it can't, staff send it by hand. */
  async send(refundId: string): Promise<void> {
    const refund = await this.ds.getRepository(Refund).findOneOrFail({ where: { id: refundId }, relations: ['payment'] });
    if (refund.status !== RefundStatus.PROCESSING || refund.paystackRefundReference) return;
    try {
      if (!refund.payment.paystackReference) throw new Error('the payment has no Paystack transaction');
      const sent = await this.paystack.refund(refund.payment.paystackReference, Number(refund.amountKobo));
      await this.ds.getRepository(Refund).update(refund.id, { paystackRefundReference: sent.refundId });
      await this.leftUs(refund.id);
    } catch (err) {
      this.logger.error(`Refund ${refund.reference} not sent: ${(err as Error).message}`);
      await this.failed(refund.id, `Paystack didn't take the refund: ${(err as Error).message}.`);
    }
  }

  /**
   * The part refund a Paystack message is about. Null only if this payment never
   * had one: the whole payment can't be refunded once part of it has gone back.
   */
  async awaiting(paymentId: string, gatewayId: string | null, amountKobo: number | null): Promise<Refund | null> {
    const rows = await this.ds.getRepository(Refund).find({ where: { paymentId, forCaution: true }, order: { createdAt: 'ASC' } });
    const known = gatewayId ? rows.find((r) => r.paystackRefundReference === gatewayId) : undefined;
    const open = rows.filter((r) => r.status === RefundStatus.PROCESSING);
    return known ?? open.find((r) => Number(r.amountKobo) === amountKobo) ?? open[0] ?? rows.at(-1) ?? null;
  }

  async arrived(refundId: string): Promise<void> {
    await this.leftUs(refundId);
    await this.ds.getRepository(Refund).update(refundId, { status: RefundStatus.SUCCESS, processedAt: new Date(), failureReason: null! });
  }

  /** The money is still with us, and staff see it in their list. */
  async failed(refundId: string, reason: string): Promise<void> {
    await this.ds.transaction(async (em) => {
      const refund = await em.findOneOrFail(Refund, { where: { id: refundId }, lock: { mode: 'pessimistic_write' } });
      if (refund.status !== RefundStatus.PROCESSING) return;
      if (await this.isOutIn(em, refund)) await this.moveIn(em, refund, PAYSTACK_CLEARING, REFUND_PAYABLE, `Refund ${refund.reference} came back`);
      await em.update(Refund, refund.id, { status: RefundStatus.FAILED, failureReason: reason, processedAt: new Date() });
    });
  }

  /** Staff sent it by bank transfer after Paystack couldn't. */
  async sentByHand(refundId: string, adminId: string, transferReference: string): Promise<void> {
    await this.ds.transaction(async (em) => {
      const refund = await em.findOne(Refund, { where: { id: refundId, forCaution: true }, lock: { mode: 'pessimistic_write' } });
      if (!refund) throw new NotFoundException('Refund not found');
      if (refund.status !== RefundStatus.FAILED) throw new ConflictException('Paystack is still sending this, or it has already been sent');
      await this.moveIn(em, refund, REFUND_PAYABLE, PAYSTACK_CLEARING, `Refund ${refund.reference} sent by bank transfer`);
      Object.assign(refund, {
        status: RefundStatus.SUCCESS,
        paystackRefundReference: transferReference,
        approvedBy: adminId,
        processedAt: new Date(),
        gatewayResponse: { method: 'manual' },
      });
      await em.save(refund);
    });
  }

  // ─── Helpers ─────────────────────────────────────────────

  /** Which held shares an amount comes out of, locked so it can't be spent twice. */
  private async takeIn(em: EntityManager, bookingId: string, amountKobo: number) {
    const held = await em
      .createQueryBuilder(PaymentAllocation, 'a')
      .setLock('pessimistic_write')
      .where('a.bookingId IN (:...stay)', { stay: await stayBookingIds(em, bookingId) })
      .andWhere('a.type = :type AND a.status = :held AND a.beneficiaryType = :tenant', {
        type: AllocationType.CAUTION_FEE,
        held: AllocationStatus.HELD,
        tenant: BeneficiaryType.TENANT,
      })
      .andWhere(`EXISTS (SELECT 1 FROM payments p WHERE p.id = a."paymentId" AND p.status = 'SUCCESS')`)
      .orderBy('a.createdAt', 'ASC')
      .getMany();
    const taken: { share: PaymentAllocation; kobo: number }[] = [];
    let left = amountKobo;
    for (const share of held) {
      if (left <= 0) break;
      const kobo = Math.min(left, Number(share.amountKobo));
      taken.push({ share, kobo });
      left -= kobo;
    }
    if (left > 0) throw new BadRequestException('That is more than the caution fee TuCasa holds');
    return taken;
  }

  /** Splits `kobo` off a share, so the shares still add up to what was paid. */
  private async partIn(em: EntityManager, share: PaymentAllocation, kobo: number, part: Partial<PaymentAllocation>) {
    const rest = Number(share.amountKobo) - kobo;
    if (rest === 0) {
      await em.update(PaymentAllocation, share.id, part);
      return;
    }
    await em.update(PaymentAllocation, share.id, { amountKobo: rest });
    await em.save(em.create(PaymentAllocation, { paymentId: share.paymentId, bookingId: share.bookingId, type: share.type, amountKobo: kobo, ...part }));
  }

  private async leftUs(refundId: string) {
    await this.ds.transaction(async (em) => {
      const refund = await em.findOneOrFail(Refund, { where: { id: refundId }, lock: { mode: 'pessimistic_write' } });
      if (!(await this.isOutIn(em, refund))) await this.moveIn(em, refund, REFUND_PAYABLE, PAYSTACK_CLEARING, `Refund ${refund.reference} sent to the tenant`);
    });
  }

  /** Whether the ledger already shows this money as gone. */
  private async isOutIn(em: EntityManager, refund: Refund): Promise<boolean> {
    const rows = await em.find(LedgerEntry, { where: { refundId: refund.id, accountCode: PAYSTACK_CLEARING } });
    return rows.reduce((t, r) => t + (r.entryType === LedgerEntryType.CREDIT ? 1 : -1), 0) > 0;
  }

  private async moveIn(em: EntityManager, refund: Refund, from: LedgerAccountCode, to: LedgerAccountCode, description: string) {
    const base = { paymentId: refund.paymentId, bookingId: refund.bookingId, refundId: refund.id, amountKobo: refund.amountKobo, description, metadata: { refund: refund.reference } };
    await em.save(
      em.create(LedgerEntry, [
        { ...base, accountCode: from, entryType: LedgerEntryType.DEBIT },
        { ...base, accountCode: to, entryType: LedgerEntryType.CREDIT },
      ]),
    );
  }
}
