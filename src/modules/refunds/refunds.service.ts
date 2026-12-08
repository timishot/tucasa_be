import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Payment, PaymentStatus } from '@entities/payments';
import { PaystackService } from '@/modules/providers/paystack/paystack.service';
import { PaymentsService } from '@/modules/payments/payments.service';

@Injectable()
export class RefundsService {
  private readonly logger = new Logger(RefundsService.name);

  constructor(
    @InjectRepository(Payment)
    private readonly paymentRepo: Repository<Payment>,
    private readonly paystack: PaystackService,
    private readonly payments: PaymentsService,
  ) {}

  /** List all payments needing manual refund */
  async listPendingRefunds(): Promise<Payment[]> {
    return this.paymentRepo.find({
      where: { status: PaymentStatus.REQUIRES_REVIEW },
      order: { paidAt: 'DESC' },
    });
  }

  /**
   * Refund a payment that lost the race.
   * Calls Paystack refund API. Does NOT change status here — webhook handles that.
   */
  async refundLostRacePayment(paymentId: string): Promise<{ message: string }> {
    const payment = await this.paymentRepo.findOne({
      where: { id: paymentId },
    });

    if (!payment) throw new NotFoundException('Payment not found');
    if (payment.status !== PaymentStatus.REQUIRES_REVIEW) {
      throw new Error(
        `Payment ${paymentId} is ${payment.status}, not REQUIRES_REVIEW`,
      );
    }

    this.logger.log(
      `Refunding payment ${payment.reference} — amount ${payment.amountKobo} kobo`,
    );

    try {
      const refund = await this.paystack.refund(payment.paystackReference);
      this.logger.log(
        `Refund initiated for ${payment.reference} — Paystack refund ID ${refund.refundId}`,
      );

      // Mark as refunded; webhook will confirm
      payment.status = PaymentStatus.REVERSED;
      payment.failureReason = `Refunded via Paystack (refund ID ${refund.refundId}). Reason: lost race.`;
      await this.paymentRepo.save(payment);
      await this.payments.reverseAllocations(payment.id, 'Lost-race refund');

      return {
        message: `Refund initiated for ${payment.reference}`,
      };
    } catch (err) {
      this.logger.error(
        `Refund failed for ${payment.reference}: ${err.message}`,
      );
      throw new Error(`Refund failed: ${err.message}`);
    }
  }
}
