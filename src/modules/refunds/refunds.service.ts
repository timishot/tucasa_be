import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, In, Not, Repository } from 'typeorm';
import { randomBytes } from 'crypto';
import {
  AllocationType,
  LedgerAccountCode,
  LedgerEntry,
  LedgerEntryType,
  Payment,
  PaymentAllocation,
  PaymentStatus,
  Refund,
  RefundStatus,
} from '@entities/payments';
import { Booking, BookingStatus } from '@entities/booking/booking.entity';
import { statusOnceEmpty } from '@/modules/viewings/taken-down';
import { Property } from '@entities/property/property.entity';
import { TenantNewsService } from '@/modules/notifications/tenant-news.service';
import { PaystackService } from '@/modules/providers/paystack/paystack.service';
import { PaymentsService } from '@/modules/payments/payments.service';
import { PayoutsService } from '@/modules/payouts/payouts.service';
import { RefundPaymentDto } from '@/common/dto/finance.dto';

/** Refunds still on their way, or already back with the tenant. */
const LIVE_REFUND = [RefundStatus.PROCESSING, RefundStatus.SUCCESS];

@Injectable()
export class RefundsService {
  private readonly logger = new Logger(RefundsService.name);

  constructor(
    @InjectRepository(Payment)
    private readonly paymentRepo: Repository<Payment>,
    @InjectRepository(Refund)
    private readonly refundRepo: Repository<Refund>,
    private readonly dataSource: DataSource,
    private readonly paystack: PaystackService,
    private readonly payments: PaymentsService,
    private readonly payouts: PayoutsService,
    private readonly news: TenantNewsService,
  ) {}

  /**
   * Give a tenant their money back, by Paystack or by a transfer made
   * outside the app. Every share of the payment is reversed (landlord rent,
   * TuCasa's commission, fees, agent share), and if the tenant had won the
   * property the booking is cancelled and the property reopened.
   *
   * All of that is saved together before Paystack is asked, so a payout or a
   * second refund at the same moment can't also move the money. If Paystack
   * then says no, it goes on the staff's "Waiting for a refund" list.
   */
  async refundPayment(paymentId: string, adminId: string, dto: RefundPaymentDto, opts: { approvedBy?: string; keepServiceFee?: boolean } = {}) {
    const { refund, payment, agentShares } = await this.dataSource.transaction((em) => this.claim(em, paymentId, adminId, dto, opts));
    this.logger.log(`Refund ${refund.reference} for payment ${payment.reference} by ${adminId}`);
    if (dto.method === 'paystack') await this.sendToPaystack(refund, payment);
    else void this.news.refundSent(refund);
    this.payments.tellAgentsReversed(agentShares);
    return this.refundRepo.findOneByOrFail({ id: refund.id });
  }

  /** Locks in the same order as a payment being confirmed: home, booking, payment, shares. */
  private async claim(em: EntityManager, paymentId: string, adminId: string, dto: RefundPaymentDto, opts: { approvedBy?: string; keepServiceFee?: boolean }) {
    const lock = { mode: 'pessimistic_write' } as const;
    const found = await em.findOne(Payment, { where: { id: paymentId } });
    if (!found) throw new NotFoundException('Payment not found');
    const stay = await em.findOne(Booking, { where: { id: found.bookingId } });
    if (stay) await em.findOne(Property, { where: { id: stay.propertyId }, lock });
    const booking = stay && (await em.findOne(Booking, { where: { id: stay.id }, lock }));
    const payment = await em.findOneOrFail(Payment, { where: { id: paymentId }, lock });
    if (![PaymentStatus.SUCCESS, PaymentStatus.REQUIRES_REVIEW].includes(payment.status)) {
      throw new BadRequestException(`A ${payment.status.toLowerCase()} payment can't be refunded`);
    }
    if (await em.exists(Refund, { where: { paymentId, forCaution: true } })) {
      throw new ConflictException('Part of this payment has already gone back, so the whole payment can\'t be refunded');
    }
    if (await em.exists(Refund, { where: { paymentId, status: In(LIVE_REFUND) } })) {
      throw new ConflictException('This payment has already been refunded');
    }
    if (dto.method === 'manual' && !dto.reference?.trim()) {
      throw new BadRequestException('Add the transfer reference for a refund sent outside Paystack');
    }
    if (dto.method === 'paystack' && !payment.paystackReference) {
      throw new BadRequestException(
        "This payment has no Paystack transaction to refund. Send it by bank transfer and record it as a manual refund.",
      );
    }
    const shares = await em.find(PaymentAllocation, { where: { paymentId }, lock });
    await this.payouts.assertNoTransferInFlight(shares.map((a) => a.id), em);

    // Sending again a refund for a tenant who cancelled: TuCasa still keeps its fee.
    const fee = shares.find((a) => a.type === AllocationType.COMMISSION);
    const keptKobo = opts.keepServiceFee ? Number(fee?.amountKobo ?? 0) : await this.serviceFeeKept(paymentId);
    const reason = dto.reason.trim();
    const wasWinner = payment.status === PaymentStatus.SUCCESS;
    const manual = dto.method === 'manual';
    const refund = await em.save(
      em.create(Refund, {
        paymentId,
        bookingId: payment.bookingId,
        reference: this.newReference(),
        ...(manual && { paystackRefundReference: dto.reference!.trim(), processedAt: new Date() }),
        amountKobo: Number(payment.amountKobo) - keptKobo,
        serviceFeeKeptKobo: keptKobo,
        reason,
        // Paystack confirms by webhook; a manual transfer is already done.
        status: manual ? RefundStatus.SUCCESS : RefundStatus.PROCESSING,
        requestedBy: adminId,
        approvedBy: opts.approvedBy ?? adminId,
        gatewayResponse: { method: dto.method },
      }),
    );
    await em.update(Payment, paymentId, { status: PaymentStatus.REVERSED, failureReason: `Refunded (${refund.reference}): ${reason}` });
    const agentShares = await this.payments.reverseAllocationsIn(em, paymentId, reason, keptKobo > 0);
    if (manual) await this.settleRefundLedgerIn(em, paymentId, refund);
    if (wasWinner && booking) await this.releaseProperty(em, booking, reason);
    return { refund, payment, agentShares };
  }

  newReference() {
    return `RF-${randomBytes(5).toString('hex').toUpperCase()}`;
  }

  /** What TuCasa keeps of this payment because the tenant cancelled; 0 for every other refund. */
  async serviceFeeKept(paymentId: string): Promise<number> {
    const latest = await this.latest(paymentId);
    return Number(latest?.serviceFeeKeptKobo ?? 0);
  }

  private latest(paymentId: string) {
    return this.refundRepo.findOne({ where: { paymentId, forCaution: false }, order: { createdAt: 'DESC' } });
  }

  /** Ask Paystack to send a refund we've already recorded. If it can't, an admin takes over. */
  async sendToPaystack(refund: Refund, payment: Payment) {
    let refundId: string;
    try {
      ({ refundId } = await this.paystack.refund(payment.paystackReference, Number(refund.amountKobo)));
    } catch (err) {
      this.logger.error(`Refund ${refund.reference} not sent: ${err.message}`);
      await this.needsAttention(refund, `Paystack didn't take the refund: ${err.message}.`);
      return;
    }
    // Only the reference: Paystack's webhook may already have set the status.
    await this.refundRepo.update(refund.id, { paystackRefundReference: refundId });
    await this.settleRefundLedger(payment.id, refund);
    void this.news.refundSent(refund);
  }

  /** Puts a refund that didn't go out on the admin's "Waiting for a refund" list. */
  async needsAttention(refund: Refund, reason: string) {
    const { affected } = await this.refundRepo.update(
      { id: refund.id, status: RefundStatus.PROCESSING },
      { status: RefundStatus.FAILED, failureReason: reason, processedAt: new Date() },
    );
    if (!affected) return;
    await this.paymentRepo.update(
      { id: refund.paymentId, status: PaymentStatus.REVERSED },
      { status: PaymentStatus.REQUIRES_REVIEW, failureReason: `${reason} Refund required.` },
    );
  }

  /**
   * reverseAllocations moved each earned share into REFUND_PAYABLE; the
   * money leaving to the tenant clears it against the Paystack balance.
   */
  private settleRefundLedger(paymentId: string, refund: Refund) {
    return this.dataSource.transaction(async (em) => {
      // One at a time per payment, so Paystack's webhook and our own call never both write it.
      await em.findOne(Payment, { where: { id: paymentId }, lock: { mode: 'pessimistic_write' } });
      await this.settleRefundLedgerIn(em, paymentId, refund);
    });
  }

  private async settleRefundLedgerIn(em: EntityManager, paymentId: string, refund: Refund) {
    const rows = await em
      .getRepository(LedgerEntry)
      .createQueryBuilder('l')
      .select(
        "COALESCE(SUM(CASE WHEN l.entryType = 'CREDIT' THEN l.amountKobo ELSE 0 - l.amountKobo END), 0)",
        'balance',
      )
      .where('l.paymentId = :paymentId', { paymentId })
      .andWhere('l.accountCode = :code', { code: LedgerAccountCode.REFUND_PAYABLE })
      .getRawOne<{ balance: string }>();
    const owed = Number(rows?.balance ?? 0);
    if (owed <= 0) return;
    const base = {
      paymentId,
      bookingId: refund.bookingId,
      refundId: refund.id,
      amountKobo: owed,
      metadata: { refund: refund.reference },
      description: `Refund ${refund.reference} sent to the tenant`,
    };
    await em.getRepository(LedgerEntry).save([
      { ...base, accountCode: LedgerAccountCode.REFUND_PAYABLE, entryType: LedgerEntryType.DEBIT },
      { ...base, accountCode: LedgerAccountCode.PAYSTACK_CLEARING, entryType: LedgerEntryType.CREDIT },
    ]);
  }

  /** The refunded tenant no longer has the property: cancel and reopen it. */
  private async releaseProperty(em: EntityManager, booking: Booking, reason: string) {
    await em.update(Booking, booking.id, { status: BookingStatus.CANCELLED, cancelledAt: new Date(), cancellationReason: `Refunded: ${reason}` });
    await this.payments.reopenRenewalIn(em, booking.id);
    const stillLet = await em.count(Booking, {
      where: { propertyId: booking.propertyId, id: Not(booking.id), status: BookingStatus.COMPLETED },
    });
    if (!stillLet) {
      await em.update(Property, booking.propertyId, { status: await statusOnceEmpty(em, booking.propertyId) });
    }
  }

  /** Paystack webhook: the refund reached the tenant, or failed. */
  async markGatewayResult(paymentId: string, ok: boolean, reason?: string) {
    const refund = await this.latest(paymentId);
    // One we gave up on can still arrive: we may have missed Paystack's answer.
    const open = ok ? [RefundStatus.PROCESSING, RefundStatus.FAILED] : [RefundStatus.PROCESSING];
    if (!refund || !open.includes(refund.status)) return;
    await this.refundRepo.update(refund.id, {
      status: ok ? RefundStatus.SUCCESS : RefundStatus.FAILED,
      processedAt: new Date(),
      failureReason: (ok ? null : (reason ?? 'Paystack refund failed')) as string,
    });
    if (ok) await this.settleRefundLedger(paymentId, refund);
  }

  /** Admin list of refunds sent or on their way. */
  async listRefunds() {
    const refunds = await this.refundRepo.find({
      relations: ['payment', 'booking', 'booking.user', 'requestedByUser'],
      order: { createdAt: 'DESC' },
      take: 200,
    });
    return refunds.map((r) => ({
      id: r.id,
      reference: r.reference,
      method: (r.gatewayResponse?.method as string) ?? 'paystack',
      gatewayReference: r.paystackRefundReference,
      amountKobo: Number(r.amountKobo),
      currency: r.payment?.currency ?? 'NGN',
      reason: r.reason,
      forCaution: r.forCaution && !r.takenFrom,
      takenFrom: r.takenFrom,
      status: r.status,
      failureReason: r.failureReason,
      createdAt: r.createdAt,
      processedAt: r.processedAt,
      paymentId: r.paymentId,
      paymentReference: r.payment?.reference ?? null,
      bookingReference: r.booking?.bookingReference ?? null,
      tenant: r.booking?.user
        ? {
            name:
              [r.booking.user.firstName, r.booking.user.lastName].filter(Boolean).join(' ') ||
              r.booking.user.name,
            email: r.booking.user.email,
          }
        : null,
      by: r.requestedByUser
        ? [r.requestedByUser.firstName, r.requestedByUser.lastName].filter(Boolean).join(' ') ||
          r.requestedByUser.name
        : null,
    }));
  }
}
