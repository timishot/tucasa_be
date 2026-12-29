import { DisputesService } from '@/modules/payouts/disputes.service';
import { PayoutsService } from '@/modules/payouts/payouts.service';
import { CautionService } from '@/modules/refunds/caution.service';
import { RefundsService } from '@/modules/refunds/refunds.service';
import { HttpException, Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { QueryFailedError, Repository } from 'typeorm';
import { ConfigService } from '@nestjs/config';
import * as crypto from 'crypto';

import {
  Payment,
  PaymentEvent,
  PaymentEventProcessingStatus,
  PaymentEventSource,
  PaymentStatus,
} from '@entities/payments';
import { PaymentsService } from '@/modules/payments/payments.service';
import { VIEWING_REF_PREFIX, ViewingsService } from '@/modules/viewings/viewings.service';

interface RefundMessage {
  id?: string | number;
  amount?: string | number;
  transaction?: string | number | { id?: string | number; reference?: string };
  transaction_reference?: string;
}

@Injectable()
export class PaystackWebhookService {
  private readonly logger = new Logger(PaystackWebhookService.name);

  constructor(
    @InjectRepository(PaymentEvent)
    private readonly eventRepo: Repository<PaymentEvent>,
    @InjectRepository(Payment)
    private readonly paymentRepo: Repository<Payment>,
    private readonly paymentsService: PaymentsService,
    private readonly refunds: RefundsService,
    private readonly caution: CautionService,
    private readonly payouts: PayoutsService,
    private readonly viewings: ViewingsService,
    private readonly disputes: DisputesService,
    private readonly config: ConfigService,
  ) {}

  verifySignature(rawBody: Buffer, signature: string): boolean {
    const secret = this.config.get<string>('PAYSTACK_SECRET_KEY');
    if (!secret) {
      this.logger.error('PAYSTACK_SECRET_KEY missing — cannot verify webhooks');
      return false;
    }

    const hash = crypto
      .createHmac('sha512', secret)
      .update(rawBody)
      .digest('hex');

    // Timing-safe comparison
    try {
      return crypto.timingSafeEqual(
        Buffer.from(hash, 'hex'),
        Buffer.from(signature, 'hex'),
      );
    } catch {
      return false;
    }
  }

  async processEvent(payload: any, signature: string): Promise<void> {
    const eventType = payload.event as string;
    const data = payload.data || {};
    const transactionId = data.id ? String(data.id) : data.reference;
    const eventKey = `${eventType}_${transactionId}`;

    // Idempotency: skip events already handled (or being handled right now);
    // reprocess events whose earlier attempt failed or got stuck in PENDING
    // (e.g. the process died mid-way).
    let event = await this.eventRepo.findOne({ where: { eventKey } });

    const STALE_PENDING_MS = 10 * 60 * 1000;
    const isRetryable =
      event?.processingStatus === PaymentEventProcessingStatus.FAILED ||
      (event?.processingStatus === PaymentEventProcessingStatus.PENDING &&
        Date.now() - new Date(event.createdAt).getTime() > STALE_PENDING_MS);

    if (event && !isRetryable) {
      this.logger.log(
        `Webhook event ${eventKey} already ${event.processingStatus.toLowerCase()}, skipping`,
      );
      return;
    }

    if (!event) {
      try {
        event = await this.eventRepo.save(
          this.eventRepo.create({
            eventKey,
            eventType,
            source: PaymentEventSource.WEBHOOK,
            payload,
            signature,
            signatureValid: true,
            processingStatus: PaymentEventProcessingStatus.PENDING,
          }),
        );
      } catch (err) {
        // A concurrent delivery of the same event inserted it first.
        if (
          err instanceof QueryFailedError &&
          (err as any).driverError?.code === '23505'
        ) {
          this.logger.log(
            `Webhook event ${eventKey} is being processed concurrently, skipping`,
          );
          return;
        }
        throw err;
      }
    } else {
      this.logger.log(
        `Retrying webhook event ${eventKey} (attempt ${event.retryCount + 1})`,
      );
      event.processingStatus = PaymentEventProcessingStatus.PENDING;
      event.processingError = null as any;
      await this.eventRepo.save(event);
    }

    try {
      switch (eventType) {
        case 'charge.success': {
          const reference = data.reference;
          if (typeof reference === 'string' && reference.startsWith(VIEWING_REF_PREFIX)) {
            await this.viewings.confirmPayment(reference);
            break;
          }
          await this.paymentsService.verifyAndConfirm(
            reference,
            PaymentEventSource.WEBHOOK,
          );
          break;
        }
        // Other events handled in later phases:
        // case 'transfer.success': ...
        // case 'refund.processed': ...
        // In PaystackWebhookService.processEvent, add cases:
        case 'refund.processed': {
          const refundData = payload.data;
          const payment = await this.refundedPayment(refundData);
          const cautionRefund = payment && (await this.cautionRefund(payment, refundData));
          if (cautionRefund) {
            await this.caution.arrived(cautionRefund.id);
          } else if (payment) {
            payment.status = PaymentStatus.REVERSED;
            payment.failureReason = `Refund confirmed by Paystack at ${new Date().toISOString()}`;
            await this.paymentRepo.save(payment);
            // No share applies any more, except TuCasa's fee when the tenant cancelled.
            await this.paymentsService.reverseAllocations(
              payment.id,
              'Paystack refund processed',
              (await this.refunds.serviceFeeKept(payment.id)) > 0,
            );
            await this.refunds.markGatewayResult(payment.id, true);
          }
          break;
        }

        case 'refund.failed': {
          const refundData = payload.data;
          const payment = await this.refundedPayment(refundData);
          const cautionRefund = payment && (await this.cautionRefund(payment, refundData));
          if (cautionRefund) {
            await this.caution.failed(cautionRefund.id, `Paystack refund failed: ${refundData.reason || 'unknown'}`);
          } else if (payment) {
            payment.status = PaymentStatus.REQUIRES_REVIEW;
            payment.failureReason = `Paystack refund failed: ${refundData.reason || 'unknown'}`;
            await this.paymentRepo.save(payment);
            await this.refunds.markGatewayResult(payment.id, false, refundData.reason);
          }
          break;
        }

        case 'charge.dispute.create':
        case 'charge.dispute.remind':
        case 'charge.dispute.resolve':
          await this.disputes.received(payload.data, eventType === 'charge.dispute.resolve');
          break;

        case 'transfer.success':
        case 'transfer.failed':
        case 'transfer.reversed':
          await this.payouts.handleTransferEvent(eventType, payload.data);
          break;

        default:
          this.logger.log(`Webhook event ${eventType} not handled yet`);
      }

      event.processingStatus = PaymentEventProcessingStatus.PROCESSED;
      event.processedAt = new Date();
      await this.eventRepo.save(event);
    } catch (err) {
      event.processingStatus = PaymentEventProcessingStatus.FAILED;
      event.processingError = err.message;
      event.retryCount += 1;
      await this.eventRepo.save(event);

      // 4xx business outcomes (amount mismatch, unknown reference, ...) won't
      // change on retry: record them and acknowledge. Anything else (Paystack
      // unreachable, DB error) is rethrown so Paystack redelivers the event.
      if (err instanceof HttpException && err.getStatus() < 500) {
        this.logger.warn(`Webhook event ${eventKey} rejected: ${err.message}`);
        return;
      }
      this.logger.error(
        `Webhook event ${eventKey} failed, will be retried: ${err.message}`,
      );
      throw err;
    }
  }

  /** Refund messages name the transaction by Paystack's id or by our own reference. */
  private async refundedPayment(data: RefundMessage): Promise<Payment | null> {
    const id = typeof data.transaction === 'object' ? data.transaction?.id : data.transaction;
    const reference = data.transaction_reference ?? (typeof data.transaction === 'object' ? data.transaction?.reference : undefined);
    if (id) {
      const found = await this.paymentRepo.findOne({ where: { paystackReference: String(id) } });
      if (found) return found;
    }
    return reference ? this.paymentRepo.findOne({ where: { reference } }) : null;
  }

  /** Set when only a caution fee was sent back, not the whole payment. */
  private cautionRefund(payment: Payment, data: RefundMessage) {
    if (payment.status !== PaymentStatus.SUCCESS) return null;
    return this.caution.awaiting(payment.id, data.id ? String(data.id) : null, data.amount ? Number(data.amount) : null);
  }
}
