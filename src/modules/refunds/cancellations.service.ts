import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { DataSource, EntityManager, In, IsNull, Not, Raw } from 'typeorm';
import { Cron, CronExpression } from '@nestjs/schedule';
import { ConfigService } from '@nestjs/config';
import {
  AllocationStatus,
  AllocationType,
  Payment,
  PaymentAllocation,
  PaymentStatus,
  Refund,
  RefundStatus,
} from '@entities/payments';
import { Booking, BookingStatus } from '@entities/booking/booking.entity';
import { statusOnceEmpty } from '@/modules/viewings/taken-down';
import { Property, PropertyStatus } from '@entities/property/property.entity';
import { nairaFromKobo, personName } from '@/common/utils/format';
import { MailService } from '@/modules/mail/mail.service';
import { PaymentsService, ReversedAgentShare } from '@/modules/payments/payments.service';
import { PayoutsService } from '@/modules/payouts/payouts.service';
import { ViewingMoneyService } from '@/modules/viewings/viewing-money.service';
import { refundWaiting } from '@/modules/payouts/payout-holds';
import { RefundsService } from './refunds.service';
import { CautionService } from './caution.service';
import { canStillCancel, cancelUntil, cancellationAmounts } from './cancellation-rules';

/** Where the tenant's money is: with Paystack, back with them, or waiting for a person at TuCasa. */
export type RefundState = 'on_its_way' | 'sent' | 'being_sorted';

export interface CancellationView {
  canCancel: boolean;
  cancelUntil: Date | null;
  paidKobo: number;
  serviceFeeKobo: number;
  refundKobo: number;
  refund: { state: RefundState; reference: string | null; at: Date | null } | null;
}

const REASON = 'Cancelled by the tenant within 48 hours of paying';

/** A tenant cancelling a home they've paid for. Before payment, see BookingsService.cancelBooking. */
@Injectable()
export class CancellationsService {
  private readonly logger = new Logger(CancellationsService.name);

  constructor(
    private readonly ds: DataSource,
    private readonly refunds: RefundsService,
    private readonly caution: CautionService,
    private readonly payments: PaymentsService,
    private readonly payouts: PayoutsService,
    private readonly viewings: ViewingMoneyService,
    private readonly mail: MailService,
    private readonly config: ConfigService,
  ) {}

  /** What cancelling would give back, or where the refund has got to. Null if nothing was paid. */
  async view(bookingId: string, userId: string): Promise<CancellationView | null> {
    const booking = await this.ds.getRepository(Booking).findOne({ where: { id: bookingId } });
    this.assertOwner(booking, userId);

    const payments = await this.ds.getRepository(Payment).find({
      where: {
        bookingId,
        status: In([PaymentStatus.SUCCESS, PaymentStatus.REVERSED, PaymentStatus.REQUIRES_REVIEW]),
      },
      order: { paidAt: 'DESC' },
    });
    // The payment that got them the home; a second, accidental one never hides it.
    const payment = payments.find((p) => p.status === PaymentStatus.SUCCESS) ?? payments[0];
    if (!payment) return null;

    if (payment.status === PaymentStatus.SUCCESS) {
      return {
        canCancel:
          booking.status === BookingStatus.COMPLETED &&
          canStillCancel(payment.paidAt) &&
          !(await this.ds.getRepository(Refund).exists({ where: { paymentId: payment.id, forCaution: true } })) &&
          !(await refundWaiting(this.ds.manager, bookingId)),
        cancelUntil: cancelUntil(payment.paidAt),
        ...cancellationAmounts(Number(payment.amountKobo), await this.serviceFee(payment.id)),
        refund: null,
      };
    }

    const refund = await this.ds
      .getRepository(Refund)
      .findOne({ where: { paymentId: payment.id, forCaution: false }, order: { createdAt: 'DESC' } });
    const state: RefundState =
      refund?.status === RefundStatus.SUCCESS
        ? 'sent'
        : refund?.status === RefundStatus.PROCESSING
          ? 'on_its_way'
          : 'being_sorted';
    return {
      canCancel: false,
      cancelUntil: null,
      ...cancellationAmounts(Number(payment.amountKobo), Number(refund?.serviceFeeKeptKobo ?? 0)),
      refund: {
        state,
        reference: refund?.reference ?? null,
        at: refund?.processedAt ?? refund?.createdAt ?? null,
      },
    };
  }

  /**
   * Cancel a paid booking inside 48 hours. Everything on our side changes
   * together first, so a second click or a payout at the same moment can't
   * also move the money; only then is Paystack asked to send it back.
   */
  async cancel(bookingId: string, userId: string): Promise<CancellationView | null> {
    const { refund, payment, agentShares } = await this.ds.transaction((em) =>
      this.close(em, bookingId, userId),
    );
    this.logger.log(`Booking ${bookingId} cancelled by its tenant; refund ${refund.reference}`);

    await this.refunds.sendToPaystack(refund, payment);

    this.payments.tellAgentsReversed(agentShares);
    await this.viewings
      .cancelForBooking(bookingId, 'tenant')
      .catch((err) => this.logger.error(`Closing viewings of ${bookingId} failed: ${err.message}`));
    void this.notify(bookingId, Number(refund.amountKobo));
    return this.view(bookingId, userId);
  }

  /** Locks in the same order as a payment being confirmed: home, booking, payment, shares. */
  private async close(em: EntityManager, bookingId: string, userId: string) {
    const lock = { mode: 'pessimistic_write' } as const;
    const found = await em.findOne(Booking, { where: { id: bookingId } });
    this.assertOwner(found, userId);
    await em.findOne(Property, { where: { id: found.propertyId }, lock });
    const booking = await em.findOneOrFail(Booking, { where: { id: bookingId }, lock });
    if (booking.status !== BookingStatus.COMPLETED) {
      throw new BadRequestException(
        booking.status === BookingStatus.CANCELLED
          ? 'This booking is already cancelled.'
          : "This booking hasn't been paid for, so there's nothing to refund.",
      );
    }
    const payment = await em.findOne(Payment, {
      where: { bookingId, status: PaymentStatus.SUCCESS },
      lock,
    });
    if (!payment?.paystackReference) {
      throw new BadRequestException("We can't refund this payment online. Contact TuCasa and we'll do it with you.");
    }
    if (await em.exists(Refund, { where: { paymentId: payment.id, forCaution: true } }))
      throw new ConflictException('Part of this payment has already gone back to you. Contact TuCasa to cancel.');
    if (await refundWaiting(em, bookingId)) throw new ConflictException('TuCasa is already working on giving you this money back. Contact us if you have a question.');
    if (!canStillCancel(payment.paidAt)) {
      throw new BadRequestException(
        "It's been more than 48 hours since you paid, so this booking can't be cancelled online.",
      );
    }
    const shares = await em.find(PaymentAllocation, { where: { paymentId: payment.id }, lock });
    await this.payouts.assertNoTransferInFlight(shares.map((a) => a.id), em);
    if (shares.some((a) => a.status !== AllocationStatus.HELD)) {
      throw new ConflictException('This money has already moved. Contact TuCasa to cancel.');
    }

    const fee = shares.find((a) => a.type === AllocationType.COMMISSION);
    const { serviceFeeKobo, refundKobo } = cancellationAmounts(
      Number(payment.amountKobo),
      Number(fee?.amountKobo ?? 0),
    );
    const refund = await em.save(
      em.create(Refund, {
        paymentId: payment.id,
        bookingId,
        reference: this.refunds.newReference(),
        amountKobo: refundKobo,
        serviceFeeKeptKobo: serviceFeeKobo,
        reason: REASON,
        status: RefundStatus.PROCESSING,
        requestedBy: userId,
        gatewayResponse: { method: 'paystack' },
      }),
    );
    await em.update(Payment, payment.id, {
      status: PaymentStatus.REVERSED,
      failureReason: `Refunded (${refund.reference}): ${REASON}`,
    });
    const agentShares: ReversedAgentShare[] = await this.payments.reverseAllocationsIn(em, payment.id, REASON, true);
    await em.update(Booking, bookingId, {
      status: BookingStatus.CANCELLED,
      cancelledAt: new Date(),
      cancellationReason: REASON,
    });
    await this.payments.reopenRenewalIn(em, bookingId);
    const stillLet = await em.exists(Booking, {
      where: { propertyId: booking.propertyId, id: Not(bookingId), status: BookingStatus.COMPLETED },
    });
    if (!stillLet) {
      await em.update(
        Property,
        { id: booking.propertyId, status: PropertyStatus.RENTED },
        { status: await statusOnceEmpty(em, booking.propertyId) },
      );
    }
    return { refund, payment, agentShares };
  }

  /**
   * If the server stopped between cancelling and asking Paystack, nobody
   * knows whether the money left. An admin looks rather than us sending twice.
   */
  @Cron(CronExpression.EVERY_10_MINUTES)
  async flagUnsentRefunds() {
    const stuck = await this.ds.getRepository(Refund).find({
      where: {
        status: RefundStatus.PROCESSING,
        paystackRefundReference: IsNull(),
        createdAt: Raw((at) => `${at} < now() - interval '10 minutes'`),
      },
    });
    for (const r of stuck) {
      const reason = "We don't know if this refund was sent. Check Paystack before sending it again.";
      if (r.forCaution) await this.caution.failed(r.id, reason);
      else await this.refunds.needsAttention(r, reason);
    }
  }

  private async serviceFee(paymentId: string) {
    const fee = await this.ds
      .getRepository(PaymentAllocation)
      .findOne({ where: { paymentId, type: AllocationType.COMMISSION } });
    return Number(fee?.amountKobo ?? 0);
  }

  private assertOwner(booking: Booking | null, userId: string): asserts booking is Booking {
    if (!booking) throw new NotFoundException('Booking not found');
    if (booking.userId !== userId) throw new ForbiddenException('You can only cancel your own bookings');
  }

  private async notify(bookingId: string, refundKobo: number) {
    try {
      const b = await this.ds.getRepository(Booking).findOne({
        where: { id: bookingId },
        relations: ['user', 'property', 'property.landlord', 'property.landlord.user'],
      });
      if (!b) return;
      const site = this.config.get<string>('FRONTEND_URL') ?? 'http://localhost:3000';
      const home = b.property?.address ?? 'your home';
      const tenant = personName(b.user) ?? 'The tenant';
      const landlord = b.property?.landlord?.user;
      if (landlord?.email) {
        await this.mail.sendAgentNotice(
          landlord.email,
          `${tenant} cancelled booking ${b.bookingReference}`,
          [
            `${tenant} cancelled within 48 hours of paying for ${home}, so the rent goes back to them and won't be paid to you.`,
            'Your home is back on TuCasa and open to new requests.',
          ],
          { url: `${site}/landlord/bookings/${b.id}/manage`, label: 'See the booking' },
        );
      }
      if (b.user?.email) {
        await this.mail.sendAgentNotice(
          b.user.email,
          `Your booking ${b.bookingReference} is cancelled`,
          [
            `You get ${nairaFromKobo(refundKobo)} back, the way you paid. TuCasa's service fee isn't refunded.`,
            'It usually reaches your account 3 to 5 working days after we send it.',
          ],
          { url: `${site}/tenant/booking/confirmation/${b.id}`, label: 'See your refund' },
        );
      }
    } catch (err) {
      this.logger.warn(`Couldn't email about cancelled booking ${bookingId}: ${err.message}`);
    }
  }
}
