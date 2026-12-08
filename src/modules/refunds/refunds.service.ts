import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, In, Not, Repository } from 'typeorm';
import { randomBytes } from 'crypto';
import {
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
import { Property, PropertyStatus } from '@entities/property/property.entity';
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
  ) {}

  /** Payments that lost the race for a property and must go back to the tenant. */
  async listPendingRefunds(): Promise<Payment[]> {
    return this.paymentRepo.find({
      where: { status: PaymentStatus.REQUIRES_REVIEW },
      order: { paidAt: 'DESC' },
    });
  }

  /** Kept for the old route: refund a lost-race payment through Paystack. */
  async refundLostRacePayment(paymentId: string, adminId: string) {
    return this.refundPayment(paymentId, adminId, {
      method: 'paystack',
      reason: 'Another tenant paid for this property first',
    });
  }

  /**
   * Give a tenant their money back, by Paystack or by a transfer made
   * outside the app. Every share of the payment is reversed (landlord rent,
   * TuCasa's commission, fees, agent share), and if the tenant had won the
   * property the booking is cancelled and the property reopened.
   */
  async refundPayment(paymentId: string, adminId: string, dto: RefundPaymentDto) {
    const payment = await this.paymentRepo.findOne({ where: { id: paymentId } });
    if (!payment) throw new NotFoundException('Payment not found');
    if (![PaymentStatus.SUCCESS, PaymentStatus.REQUIRES_REVIEW].includes(payment.status)) {
      throw new BadRequestException(`A ${payment.status.toLowerCase()} payment can't be refunded`);
    }
    if (await this.refundRepo.exists({ where: { paymentId, status: In(LIVE_REFUND) } })) {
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

    const shareIds = (
      await this.dataSource.getRepository(PaymentAllocation).find({ where: { paymentId }, select: ['id'] })
    ).map((a) => a.id);
    await this.payouts.assertNoTransferInFlight(shareIds);

    const wasWinner = payment.status === PaymentStatus.SUCCESS;
    let paystackRefundId: string | null = null;
    if (dto.method === 'paystack') {
      try {
        paystackRefundId = (await this.paystack.refund(payment.paystackReference)).refundId;
      } catch (err) {
        this.logger.error(`Refund failed for ${payment.reference}: ${err.message}`);
        throw new BadRequestException(`Paystack refused the refund: ${err.message}`);
      }
    }

    const refund = await this.refundRepo.save(
      this.refundRepo.create({
        paymentId,
        bookingId: payment.bookingId,
        reference: `RF-${randomBytes(5).toString('hex').toUpperCase()}`,
        paystackRefundReference:
          dto.method === 'paystack' ? paystackRefundId! : dto.reference!.trim(),
        amountKobo: payment.amountKobo,
        reason: dto.reason.trim(),
        // Paystack confirms by webhook; a manual transfer is already done.
        status: dto.method === 'paystack' ? RefundStatus.PROCESSING : RefundStatus.SUCCESS,
        requestedBy: adminId,
        approvedBy: adminId,
        gatewayResponse: { method: dto.method },
        processedAt: dto.method === 'manual' ? new Date() : null!,
      }),
    );

    payment.status = PaymentStatus.REVERSED;
    payment.failureReason = `Refunded (${refund.reference}): ${dto.reason.trim()}`;
    await this.paymentRepo.save(payment);
    await this.payments.reverseAllocations(payment.id, dto.reason.trim());
    await this.settleRefundLedger(payment.id, refund);
    if (wasWinner) await this.releaseProperty(payment.bookingId, dto.reason.trim());

    this.logger.log(`Refund ${refund.reference} for payment ${payment.reference} by ${adminId}`);
    return refund;
  }

  /**
   * reverseAllocations moved each earned share into REFUND_PAYABLE; the
   * money leaving to the tenant clears it against the Paystack balance.
   */
  private async settleRefundLedger(paymentId: string, refund: Refund) {
    const rows = await this.dataSource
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
    await this.dataSource.getRepository(LedgerEntry).save([
      { ...base, accountCode: LedgerAccountCode.REFUND_PAYABLE, entryType: LedgerEntryType.DEBIT },
      { ...base, accountCode: LedgerAccountCode.PAYSTACK_CLEARING, entryType: LedgerEntryType.CREDIT },
    ]);
  }

  /** The refunded tenant no longer has the property: cancel and reopen it. */
  private async releaseProperty(bookingId: string, reason: string) {
    await this.dataSource.transaction(async (em) => {
      const booking = await em.findOne(Booking, { where: { id: bookingId } });
      if (!booking) return;
      booking.status = BookingStatus.CANCELLED;
      booking.cancelledAt = new Date();
      booking.cancellationReason = `Refunded: ${reason}`;
      await em.save(booking);
      const stillLet = await em.count(Booking, {
        where: { propertyId: booking.propertyId, id: Not(booking.id), status: BookingStatus.COMPLETED },
      });
      if (!stillLet) {
        await em.update(Property, booking.propertyId, { status: PropertyStatus.PUBLISHED });
      }
    });
  }

  /** Paystack webhook: the refund reached the tenant, or failed. */
  async markGatewayResult(paymentId: string, ok: boolean, reason?: string) {
    const refund = await this.refundRepo.findOne({
      where: { paymentId, status: RefundStatus.PROCESSING },
      order: { createdAt: 'DESC' },
    });
    if (!refund) return;
    refund.status = ok ? RefundStatus.SUCCESS : RefundStatus.FAILED;
    refund.processedAt = new Date();
    if (!ok) refund.failureReason = reason ?? 'Paystack refund failed';
    await this.refundRepo.save(refund);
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
