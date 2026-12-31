import {
  BadRequestException,
  ForbiddenException,
  HttpException,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, Repository, Not, In } from 'typeorm';
import { PricingService } from '@/modules/pricing/pricing.service';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'crypto';

import {
  Payment,
  PaymentStatus,
  PaymentChannel,
  PaymentAllocation,
  AllocationType,
  AllocationStatus,
  BeneficiaryType,
  PaymentEvent,
  PaymentEventProcessingStatus,
  PaymentEventSource,
  LedgerEntry,
  LedgerEntryType,
  LedgerAccountCode,
  Payout,
  PayoutStatus,
  Refund,
} from '@entities/payments';
import { Booking, BookingStatus } from '@entities/booking/booking.entity';
import { Property, PropertyStatus } from '@entities/property/property.entity';
import { RentalConditions } from '@entities/property/rental-conditions.entity';
import { Users } from '@database/entities';
import { accountWaitsUntil } from '@/modules/payouts/payout-holds';
import { PaystackService } from '@/modules/providers/paystack/paystack.service';
import { AgreementsService } from '@/modules/agreements/agreements.service';
import { AgentNoticesService } from '@/modules/agents/agent-notices.service';
import { AgentsService } from '@/modules/agents/agents.service';
import { IdentityCheckService } from '@/modules/identity-check/identity-check.service';
import { TenantNewsService } from '@/modules/notifications/tenant-news.service';
import { takenDownHomes } from '@/modules/viewings/taken-down';
import { ViewingMoneyService } from '@/modules/viewings/viewing-money.service';
import { personName } from '@/common/utils/format';
import { bankProblem } from '@/modules/payouts/bank-problem';
import { inspectionEarnings, newestMoneyFirst } from '@/modules/payouts/inspection-earnings';
import { payoutAvailableAt, shareStage } from '@/common/utils/working-days';
import { Landlord } from '@entities/landlord/landlord.entity';
import { approvalCovers, newBookingReference, RENTED_TO_ANOTHER } from '@/modules/booking/booking-rules';
import { monthsOf, nextStay, startOfDay, stayMonths } from '@/modules/booking/tenancy';
import { Renewal } from '@entities/renewal/renewal.entity';
import { feesTotal, homeFees } from './home-fees';
import { mustAddUp } from './must-add-up';
import { isKeptCaution } from './landlord-share';
import { RenewalNoticesService } from '@/modules/renewals/renewal-notices.service';

/** An agent's share taken back by a refund, and whether they already had it. */
export type ReversedAgentShare = { id: string; paidOut: boolean };

/** Why money that reached Paystack didn't get the tenant the home. */
export type NotWonCause = 'rented' | 'approval_ended' | 'duplicate' | 'refunded' | 'offer_changed' | 'taken_down';

/** Still waiting to be settled. A payment that got the home or was refunded is never written over. */
const UNSETTLED = [PaymentStatus.PENDING, PaymentStatus.FAILED, PaymentStatus.REQUIRES_REVIEW];
const LOOKING_INTO_IT = "You can't pay for this home right now. We're looking into it and will be in touch.";

type Outcome = { won: boolean; reason?: string; cause?: NotWonCause };

export interface PaymentResult {
  status: string;
  paymentId?: string;
  /** For another year that went through, the new year's booking. */
  bookingId?: string;
  /** Set when this paid for another year: the booking for the year that is ending. */
  renewalOf?: string;
  reason?: string;
  cause?: NotWonCause;
}

/** What a tenant pays, in kobo. */
interface Breakdown {
  rentKobo: number;
  commissionKobo: number;
  /** The landlord's own fees. */
  additionalFeesKobo: number;
  /** Held by TuCasa and given back when they move out. */
  cautionKobo: number;
  total: number;
}

@Injectable()
export class PaymentsService {
  private readonly logger = new Logger(PaymentsService.name);

  constructor(
    @InjectRepository(Payment)
    private readonly paymentRepo: Repository<Payment>,
    @InjectRepository(PaymentEvent)
    private readonly eventRepo: Repository<PaymentEvent>,
    @InjectRepository(LedgerEntry)
    private readonly ledgerRepo: Repository<LedgerEntry>,
    @InjectRepository(RentalConditions)
    private readonly rentalConditionsRepo: Repository<RentalConditions>,
    private readonly paystack: PaystackService,
    private readonly agents: AgentsService,
    private readonly dataSource: DataSource,
    private readonly config: ConfigService,
    private readonly pricing: PricingService,
    private readonly viewings: ViewingMoneyService,
    private readonly identity: IdentityCheckService,
    private readonly news: TenantNewsService,
    private readonly renewalNotices: RenewalNoticesService,
    private readonly agreements: AgreementsService,
    private readonly agentNotices: AgentNoticesService,
  ) {}

  // ═════════════════════════════════════════════════════════════
  // INITIALIZE
  // ═════════════════════════════════════════════════════════════

  async initializePayment(
    bookingId: string,
    user: Users,
  ): Promise<{ authorizationUrl: string; reference: string }> {
    const booking = await this.dataSource.getRepository(Booking).findOne({
      where: { id: bookingId },
      relations: ['property', 'property.landlord', 'property.landlord.user'],
    });

    if (!booking) throw new NotFoundException('Booking not found');
    if (booking.property.landlord?.user?.banned || (await takenDownHomes(this.dataSource.manager, [booking.propertyId])).size)
      throw new BadRequestException(LOOKING_INTO_IT);
    if (booking.userId !== user.id)
      throw new ForbiddenException('You cannot pay for this booking');
    await this.identity.assertReady(user.id, 'pay');

    // ── 1. Only CONFIRMED bookings can be paid ─────────────────
    if (booking.status !== BookingStatus.CONFIRMED) {
      throw new BadRequestException(
        `Only confirmed bookings can be paid. This booking is ${booking.status}.`,
      );
    }

    // ── 2. Payment window must be valid ────────────────────────
    if (
      booking.paymentWindowExpiresAt &&
      new Date(booking.paymentWindowExpiresAt) < new Date()
    ) {
      throw new BadRequestException(
        'Payment window has expired. Please rebook this property.',
      );
    }

    // ── 3. This booking hasn't already been paid ───────────────
    const existingSuccess = await this.paymentRepo.findOne({
      where: { bookingId: booking.id, status: PaymentStatus.SUCCESS },
    });
    if (existingSuccess) {
      throw new BadRequestException('This booking has already been paid');
    }

    // ── 4. Nobody is renting the home now ──────────────────────
    // Only a tenancy that is still running blocks it: once a lease ends its
    // booking expires, and the old payment must not stop the next tenant.
    const winningPayment = await this.paymentRepo
      .createQueryBuilder('payment')
      .innerJoin(Booking, 'booking', 'booking.id = payment.bookingId')
      .where('booking.propertyId = :propertyId', {
        propertyId: booking.propertyId,
      })
      .andWhere('payment.status = :status', {
        status: PaymentStatus.SUCCESS,
      })
      .andWhere('booking.status = :tenancy', {
        tenancy: BookingStatus.COMPLETED,
      })
      .getOne();

    if (winningPayment || booking.property.status === PropertyStatus.RENTED) {
      this.logger.warn(
        `Blocking initialize — property ${booking.propertyId} is rented (${winningPayment?.reference ?? 'no payment found'})`,
      );
      throw new BadRequestException(
        'This property has already been rented to another tenant.',
      );
    }

    // ── 5. Work out the shares ─────────────────────────────────
    const breakdown = await this.calculateBookingBreakdown(booking);
    // Up to ₦5,000 (more in some areas) of what the tenant paid for viewings in the last 30 days
    // comes off TuCasa's service fee (never more than half of it).
    const credit = await this.viewings.creditFor(user.id, breakdown.commissionKobo, booking.propertyId);
    breakdown.commissionKobo -= credit.creditKobo;
    breakdown.total -= credit.creditKobo;

    // ── 6. Go back to a payment they started, unless the price has changed ──
    const existingPending = await this.paymentRepo.findOne({
      where: { bookingId: booking.id, status: PaymentStatus.PENDING },
      order: { createdAt: 'DESC' },
    });
    if (existingPending?.authorizationUrl && Number(existingPending.amountKobo) === breakdown.total && Number(existingPending.creditKobo) === credit.creditKobo) {
      // They may have started paying for another home with the same fees since.
      await this.viewings.holdCredit(this.dataSource.manager, credit, existingPending.id);
      return {
        authorizationUrl: existingPending.authorizationUrl,
        reference: existingPending.reference,
      };
    }
    await this.supersede(existingPending);

    // An agent who accepted this booking earns their share of the rent,
    // paid out of the landlord's part. The tenant pays the same either way.
    const agentCut = await this.agents.agentCutForBooking(booking);
    return this.startPayment(user, booking, breakdown, agentCut, null, credit);
  }

  /** Pays for another year. RenewalsService has checked that the offer still stands. */
  async initializeRenewal(
    renewal: Renewal,
    booking: Booking,
    user: Users,
  ): Promise<{ authorizationUrl: string; reference: string }> {
    await this.identity.assertReady(user.id, 'pay');
    const landlord = await this.dataSource.getRepository(Landlord).findOne({ where: { id: booking.property.landlordId }, relations: ['user'] });
    if (landlord?.user?.banned) throw new BadRequestException(LOOKING_INTO_IT);
    const rentKobo = renewal.rent! * 100;
    const commissionKobo = Math.round(rentKobo * (await this.pricing.serviceFeeRate(booking.propertyId)));
    const total = rentKobo + commissionKobo;

    const pending = await this.paymentRepo.findOne({
      where: { renewalId: renewal.id, status: PaymentStatus.PENDING },
      order: { createdAt: 'DESC' },
      relations: ['allocations'],
    });
    if (pending?.authorizationUrl && this.rentIn(pending) === rentKobo && Number(pending.amountKobo) === total) {
      return { authorizationUrl: pending.authorizationUrl, reference: pending.reference };
    }
    await this.supersede(pending);

    // The agent looking after the home now earns on the new year.
    const agent = await this.agents.agentLookingAfter(booking.propertyId);
    const agentCut = agent
      ? await this.agents.agentCutForBooking({
          confirmedBy: agent.userId,
          confirmedAt: new Date(),
          propertyId: booking.propertyId,
        })
      : null;
    return this.startPayment(user, booking, { rentKobo, commissionKobo, additionalFeesKobo: 0, cautionKobo: 0, total }, agentCut, renewal.id);
  }

  private async supersede(pending: Payment | null) {
    if (!pending) return;
    await this.paymentRepo.update(
      { id: pending.id, status: PaymentStatus.PENDING },
      { status: PaymentStatus.FAILED, failureReason: 'Superseded by new attempt' },
    );
  }

  /** The rent in a payment, before the agent's share comes off. Only for payments with no landlord fees in them. */
  private rentIn(payment: Payment): number {
    return payment.allocations
      .filter((a) => a.type === AllocationType.RENT || a.type === AllocationType.AGENT_COMMISSION)
      .reduce((t, a) => t + Number(a.amountKobo), 0);
  }

  /** Records the payment and who gets what from it, then opens Paystack. */
  private async startPayment(
    user: Users,
    booking: Booking,
    breakdown: Breakdown,
    agentCut: Awaited<ReturnType<AgentsService['agentCutForBooking']>>,
    renewalId: string | null,
    credit: Awaited<ReturnType<ViewingMoneyService['creditFor']>> = { creditKobo: 0, viewingIds: [] },
  ): Promise<{ authorizationUrl: string; reference: string }> {
    const totalKobo = breakdown.total;
    const agentKobo = agentCut
      ? Math.round((breakdown.rentKobo * agentCut.commissionPct) / 100)
      : 0;
    const reference = `TC_${randomUUID()
      .replace(/-/g, '')
      .slice(0, 20)
      .toUpperCase()}`;

    const payment = this.paymentRepo.create({
      bookingId: booking.id,
      renewalId,
      tenantId: user.id,
      reference,
      amountKobo: totalKobo,
      creditKobo: credit.creditKobo,
      currency: booking.property.currency || 'NGN',
      status: PaymentStatus.PENDING,
      channel: PaymentChannel.UNKNOWN,
      attempts: 1,
      allocations: [
        {
          bookingId: booking.id,
          type: AllocationType.RENT,
          amountKobo: breakdown.rentKobo - agentKobo + breakdown.additionalFeesKobo,
          beneficiaryType: BeneficiaryType.LANDLORD,
          beneficiaryId: booking.property.landlordId,
        },
        ...(agentCut && agentKobo > 0
          ? [
              {
                bookingId: booking.id,
                type: AllocationType.AGENT_COMMISSION,
                amountKobo: agentKobo,
                beneficiaryType: BeneficiaryType.AGENT,
                agentId: agentCut.agentId,
                agentAssignmentId: agentCut.assignmentId,
              },
            ]
          : []),
        {
          bookingId: booking.id,
          type: AllocationType.COMMISSION,
          amountKobo: breakdown.commissionKobo,
          beneficiaryType: BeneficiaryType.TU_CASA,
        },
        // TuCasa holds it until they move out.
        ...(breakdown.cautionKobo > 0
          ? [
              {
                bookingId: booking.id,
                type: AllocationType.CAUTION_FEE,
                amountKobo: breakdown.cautionKobo,
                beneficiaryType: BeneficiaryType.TENANT,
              },
            ]
          : []),
      ],
    });
    mustAddUp(totalKobo, payment.allocations.map((a) => Number(a.amountKobo)));
    await this.dataSource.transaction(async (em) => {
      await em.save(payment);
      await this.viewings.holdCredit(em, credit, payment.id);
    });

    // ── 7. Call Paystack ───────────────────────────────────────
    try {
      const frontendUrl =
        this.config.get<string>('FRONTEND_URL') || 'http://localhost:3000';

      const init = await this.paystack.initialize({
        email: user.email,
        amountKobo: totalKobo,
        currency: payment.currency,
        reference,
        callbackUrl: `${frontendUrl}/tenant/payment/callback`,
        metadata: {
          bookingId: booking.id,
          paymentId: payment.id,
          tenantId: user.id,
        },
      });

      // Only the link: the payment may have been replaced while Paystack answered.
      await this.paymentRepo.update(payment.id, { authorizationUrl: init.authorizationUrl });

      this.logger.log(
        `Payment ${reference} initialized for booking ${booking.bookingReference}`,
      );
      return { authorizationUrl: init.authorizationUrl, reference };
    } catch (err) {
      await this.paymentRepo.update({ id: payment.id, status: PaymentStatus.PENDING }, { status: PaymentStatus.FAILED, failureReason: err.message });
      throw new BadRequestException('Failed to initialize payment');
    }
  }

  // ═════════════════════════════════════════════════════════════
  // VERIFY + CONFIRM — race condition arbiter
  // ═════════════════════════════════════════════════════════════

  async verifyAndConfirm(
    reference: string,
    source: PaymentEventSource,
  ): Promise<PaymentResult> {
    const payment = await this.paymentRepo.findOne({ where: { reference } });
    if (!payment) throw new NotFoundException('Payment reference not found');
    const renewalOf = payment.renewalId
      ? (await this.dataSource.getRepository(Renewal).findOne({ where: { id: payment.renewalId } }))?.bookingId
      : undefined;

    if (payment.status === PaymentStatus.SUCCESS) {
      this.logger.log(
        `Payment ${reference} already SUCCESS, skipping re-processing`,
      );
      return { status: 'already_processed', paymentId: payment.id, bookingId: payment.bookingId, renewalOf };
    }

    // Already given back: checking it again must never win the home.
    if (payment.status === PaymentStatus.REVERSED) {
      return {
        status: 'lost_race',
        cause: 'refunded',
        paymentId: payment.id,
        bookingId: payment.bookingId,
        renewalOf,
        reason: 'This payment was refunded',
      };
    }

    let verifyResult;
    try {
      verifyResult = await this.paystack.verify(reference);
    } catch (err) {
      this.logger.error(
        `Paystack verify failed for ${reference}: ${err.message}`,
      );
      throw new ServiceUnavailableException(
        'Unable to verify payment with Paystack. Please try again.',
      );
    }

    await this.recordPaymentEvent({
      paymentId: payment.id,
      eventKey: `${source}_${verifyResult.transactionId}`,
      eventType: `verify.${verifyResult.status}`,
      source,
      payload: verifyResult.gatewayResponse,
      signatureValid: true,
    });

    if (verifyResult.status !== 'success') {
      if (verifyResult.status === 'failed') {
        await this.paymentRepo.update({ id: payment.id, status: PaymentStatus.PENDING }, { status: PaymentStatus.FAILED, failureReason: 'Paystack reported failure' });
      }
      return { status: verifyResult.status, paymentId: payment.id, bookingId: payment.bookingId, renewalOf };
    }

    if (verifyResult.amountKobo !== Number(payment.amountKobo)) {
      await this.toReview(payment.id, `Amount mismatch: expected ${payment.amountKobo}, got ${verifyResult.amountKobo}`);
      throw new BadRequestException(
        'Payment amount mismatch — flagged for review',
      );
    }

    if (verifyResult.currency !== payment.currency) {
      await this.toReview(payment.id, `Currency mismatch: expected ${payment.currency}, got ${verifyResult.currency}`);
      throw new BadRequestException(
        'Payment currency mismatch — flagged for review',
      );
    }

    // ── Atomic winner determination ────────────────────────────
    let outcome: Outcome = { won: false };
    /** Other tenants' requests this payment closed. Only set by the call that won the home. */
    let closed: string[] | null = null;
    /** The new year's booking. Only set by the call that made it. */
    let renewedAs: string | null = null;

    const decide = async (manager: EntityManager) => {
      const found = await manager.findOne(Booking, {
        where: { id: payment.bookingId },
      });
      if (!found) throw new NotFoundException('Booking not found');

      // Lock property row — serializes concurrent verifications
      const lockedProperty = await manager.findOne(Property, {
        where: { id: found.propertyId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!lockedProperty) throw new NotFoundException('Property not found');

      // Read again under a lock: the yes may have been taken back meanwhile.
      const booking = await manager.findOne(Booking, {
        where: { id: found.id },
        lock: { mode: 'pessimistic_write' },
      });
      if (!booking) throw new NotFoundException('Booking not found');

      const lockedPayment = await manager.findOne(Payment, {
        where: { id: payment.id },
        lock: { mode: 'pessimistic_write' },
      });
      if (!lockedPayment) throw new NotFoundException('Payment not found');
      if (lockedPayment.status === PaymentStatus.SUCCESS) {
        outcome = { won: true };
        payment.bookingId = lockedPayment.bookingId;
        return;
      }
      // Refunded while we asked Paystack, or a refund for it is on its way or being sorted out.
      if (lockedPayment.status === PaymentStatus.REVERSED || (await manager.exists(Refund, { where: { paymentId: payment.id, forCaution: false } }))) {
        outcome = { won: false, cause: 'refunded', reason: 'This payment was refunded' };
        return;
      }

      if (lockedPayment.renewalId) {
        const made = await this.renewTenancy(manager, booking, lockedProperty, lockedPayment, verifyResult);
        outcome = made.outcome;
        if (made.bookingId) payment.bookingId = renewedAs = made.bookingId;
        return;
      }

      if (booking.status === BookingStatus.COMPLETED) {
        outcome = {
          won: false,
          cause: 'duplicate',
          reason: 'This booking was already paid for',
        };
        return;
      }

      if (lockedProperty.status === PropertyStatus.RENTED) {
        const winner = await manager.findOne(Booking, {
          where: {
            propertyId: booking.propertyId,
            status: BookingStatus.COMPLETED,
            id: Not(booking.id),
          },
        });
        outcome = {
          won: false,
          cause: 'rented',
          reason: `Property already rented to ${
            winner?.bookingReference || 'another tenant'
          }`,
        };
        return;
      }

      if (!approvalCovers(booking, verifyResult.paidAt || new Date())) {
        outcome = {
          won: false,
          cause: 'approval_ended',
          reason: `The approval had ended when the tenant paid (request is ${booking.status})`,
        };
        return;
      }

      const landlord = await manager.findOne(Landlord, { where: { id: lockedProperty.landlordId }, relations: ['user'] });
      if (landlord?.user?.banned || (await takenDownHomes(manager, [lockedProperty.id])).size) {
        outcome = { won: false, cause: 'taken_down', reason: 'TuCasa had taken the home down when the tenant paid' };
        return;
      }

      if (!(await this.viewings.spendCredit(manager, lockedPayment))) {
        outcome = { won: false, cause: 'offer_changed', reason: 'An inspection fee taken off this payment had already gone back or been used' };
        return;
      }

      const allocations = await manager.find(PaymentAllocation, {
        where: { paymentId: lockedPayment.id },
      });
      lockedPayment.allocations = allocations;

      // ── WIN PATH ──────────────────────────────────────────
      this.markPaid(lockedPayment, verifyResult);
      await manager.save(lockedPayment);

      // Shares are held two working days before they can be paid out.
      const availableAt = payoutAvailableAt(lockedPayment.paidAt);
      await manager.update(
        PaymentAllocation,
        { paymentId: lockedPayment.id },
        { availableAt },
      );
      allocations.forEach((a) => (a.availableAt = availableAt));

      const agreed = await this.agreements.start(manager, booking.id, lockedPayment.paidAt);
      const listed = lockedProperty.price ? Math.round(Number(lockedProperty.price)) : null;
      await manager.update(Booking, booking.id, {
        status: BookingStatus.COMPLETED,
        confirmedAt: booking.confirmedAt || new Date(),
        completedAt: new Date(),
        stayMonths: agreed?.months ?? stayMonths(lockedProperty),
        agreedRent: agreed ? Math.round(agreed.rentKobo / 100) : listed,
        paymentWindowExpiresAt: null,
        cancellationReason: null,
      });

      await manager.update(Property, booking.propertyId, {
        status: PropertyStatus.RENTED,
      });

      // Cancel all other CONFIRMED/PENDING bookings for this property
      const losers = await manager.find(Booking, {
        where: {
          propertyId: booking.propertyId,
          id: Not(booking.id),
          status: In([BookingStatus.CONFIRMED, BookingStatus.PENDING]),
        },
      });
      for (const loser of losers) {
        loser.status = BookingStatus.CANCELLED;
        loser.cancelledAt = new Date();
        loser.cancellationReason = RENTED_TO_ANOTHER;
      }
      closed = losers.map((l) => l.id);
      if (losers.length > 0) {
        await manager.save(losers);
        this.logger.log(
          `Cancelled ${losers.length} losing booking(s) for property ${booking.propertyId}`,
        );
      }

      await this.writeLedgerEntries(manager, lockedPayment);
      outcome = { won: true };
    };
    await this.dataSource.transaction(async (manager) => {
      await decide(manager);
      // Saved under the same lock, so a refund at this moment is never written over.
      if (outcome.won || outcome.cause === 'refunded') return;
      await manager.update(Payment, payment.id, {
        status: PaymentStatus.REQUIRES_REVIEW,
        paystackReference: verifyResult.transactionId,
        paidAt: verifyResult.paidAt || new Date(),
        failureReason: `${outcome.reason}. Refund required.`,
      });
    });

    // ── WIN: return success ────────────────────────────────────
    if (outcome.won && payment.renewalId) {
      if (renewedAs) {
        void this.renewalNotices.renewed(payment.renewalId);
        void this.agreements.sendCopies(renewedAs);
      }
      this.logger.log(`Payment ${reference} renewed booking ${renewalOf}`);
      return { status: 'success', paymentId: payment.id, bookingId: payment.bookingId, renewalOf };
    }
    if (outcome.won) {
      if (closed) {
        void this.news.rented(payment.bookingId, closed);
        void this.agreements.sendCopies(payment.bookingId);
      }
      try {
        const booking = await this.dataSource.getRepository(Booking).findOne({ where: { id: payment.bookingId } });
        if (booking) {
          // Everyone else's upcoming viewings close with a refund.
          await this.viewings.onRented(booking.propertyId, booking.id);
        }
      } catch (err) {
        this.logger.error(`Viewing follow-up after ${reference} failed: ${err.message}`);
      }
      this.logger.log(`Payment ${reference} confirmed SUCCESS — WON`);
      return { status: 'success', paymentId: payment.id, bookingId: payment.bookingId };
    }

    if (outcome.cause === 'refunded')
      return { status: 'lost_race', cause: 'refunded', paymentId: payment.id, bookingId: payment.bookingId, renewalOf, reason: outcome.reason };

    // ── LOSE: payment succeeded at Paystack, needs refund ──────
    this.logger.warn(
      `Payment ${reference} not accepted — ${outcome.reason}. Waiting for an admin to refund it.`,
    );

    if (payment.renewalId) {
      void this.renewalNotices.paidTooLate(payment.renewalId, payment.id, Number(payment.amountKobo));
      return { status: 'lost_race', cause: outcome.cause, paymentId: payment.id, bookingId: payment.bookingId, renewalOf, reason: outcome.reason };
    }

    // Close the request if it is still open. One that was already closed
    // keeps its own reason, and a paid one (a duplicate payment) stays paid.
    // After a change of price the yes still stands, and they can pay again.
    const ended = outcome.cause === 'approval_ended';
    if (outcome.cause !== 'offer_changed') await this.dataSource.getRepository(Booking).update(
      {
        id: payment.bookingId,
        status: In([BookingStatus.PENDING, BookingStatus.CONFIRMED]),
      },
      ended
        ? {
            status: BookingStatus.EXPIRED,
            cancellationReason: 'You paid after your approval ended.',
          }
        : {
            status: BookingStatus.CANCELLED,
            cancelledAt: new Date(),
            cancellationReason: outcome.cause === 'taken_down' ? 'TuCasa took this home down.' : RENTED_TO_ANOTHER,
          },
    );

    void this.news.paidTooLate(payment.bookingId, Number(payment.amountKobo), outcome.cause);

    return {
      status: 'lost_race',
      cause: outcome.cause,
      paymentId: payment.id,
      bookingId: payment.bookingId,
      reason: outcome.reason,
    };
  }

  // ═════════════════════════════════════════════════════════════
  // HELPERS
  // ═════════════════════════════════════════════════════════════

  private async toReview(paymentId: string, why: string) {
    await this.paymentRepo.update({ id: paymentId, status: In(UNSETTLED) }, { status: PaymentStatus.REQUIRES_REVIEW, failureReason: why });
  }

  private markPaid(payment: Payment, paid: Awaited<ReturnType<PaystackService['verify']>>) {
    payment.status = PaymentStatus.SUCCESS;
    payment.paystackReference = paid.transactionId;
    payment.paidAt = paid.paidAt || new Date();
    payment.channel = this.mapChannel(paid.channel);
    payment.gatewayResponse = paid.gatewayResponse;
  }

  /**
   * Another year is paid for: it becomes a booking of its own, so its receipt,
   * payout, refund and 48 hours to cancel all work like any other booking's.
   */
  private async renewTenancy(
    manager: EntityManager,
    booking: Booking,
    property: Property,
    payment: Payment,
    paid: Awaited<ReturnType<PaystackService['verify']>>,
  ): Promise<{ outcome: Outcome; bookingId?: string }> {
    const lost = (cause: NotWonCause, reason: string) => ({ outcome: { won: false, cause, reason } });
    const renewal = await manager.findOne(Renewal, {
      where: { id: payment.renewalId! },
      lock: { mode: 'pessimistic_write' },
    });
    const paidAt = paid.paidAt || new Date();
    if (!renewal) return lost('approval_ended', 'The offer of another year is gone');
    if (renewal.status === 'renewed') return lost('duplicate', 'This year was already paid for');
    if (booking.status !== BookingStatus.COMPLETED) return lost('approval_ended', 'The stay had ended when the tenant paid');
    if (!['offered', 'price_asked'].includes(renewal.status) || !renewal.payBy || paidAt > renewal.payBy)
      return lost('approval_ended', `The offer of another year had ended when the tenant paid (${renewal.status})`);

    const allocations = await manager.find(PaymentAllocation, { where: { paymentId: payment.id } });
    payment.allocations = allocations;
    if (this.rentIn(payment) !== renewal.rent! * 100) return lost('offer_changed', 'The rent offered changed before the tenant paid');

    const agentShare = allocations.find((a) => a.type === AllocationType.AGENT_COMMISSION);
    const agentUser = agentShare?.agentId;
    const next = nextStay({ moveInDate: booking.moveInDate, stayMonths: booking.stayMonths, property });
    const year = await manager.save(
      manager.create(Booking, {
        bookingReference: newBookingReference(),
        userId: booking.userId,
        propertyId: booking.propertyId,
        moveInDate: next.from as unknown as Date,
        numberOfPeople: booking.numberOfPeople,
        status: BookingStatus.COMPLETED,
        confirmedAt: renewal.offeredAt ?? new Date(),
        confirmedBy: (agentUser && (await this.agents.userOf(agentUser))) || undefined,
        completedAt: new Date(),
        agreedRent: renewal.rent,
        stayMonths: monthsOf({ stayMonths: booking.stayMonths, property }),
        agentCut:
          agentShare?.agentId && agentShare.agentAssignmentId
            ? { agentId: agentShare.agentId, assignmentId: agentShare.agentAssignmentId, commissionPct: Math.round((Number(agentShare.amountKobo) * 100) / renewal.rent!) / 100 }
            : null,
        renewedFromId: booking.id,
      }),
    );

    this.markPaid(payment, paid);
    payment.bookingId = year.id;
    await manager.update(Payment, payment.id, {
      status: payment.status,
      paystackReference: payment.paystackReference,
      paidAt: payment.paidAt,
      channel: payment.channel,
      gatewayResponse: payment.gatewayResponse,
      bookingId: year.id,
    });
    // The landlord is paid when the new year starts, and never inside the usual hold.
    const held = payoutAvailableAt(payment.paidAt);
    const starts = startOfDay(next.from);
    const availableAt = starts > held ? starts : held;
    await manager.update(PaymentAllocation, { paymentId: payment.id }, { availableAt, bookingId: year.id });
    await manager.update(Renewal, renewal.id, { status: 'renewed', newBookingId: year.id, paidAt: payment.paidAt });
    await this.writeLedgerEntries(manager, payment);
    return { outcome: { won: true }, bookingId: year.id };
  }

  /** A paid year was refunded, so the offer it came from is open again while there's time. */
  async reopenRenewalIn(manager: EntityManager, bookingId: string) {
    await manager.update(Renewal, { newBookingId: bookingId, status: 'renewed' }, { status: 'offered', newBookingId: null, paidAt: null });
  }

  /** From the agreement both sides agreed to; from the listing for a yes given before TuCasa had agreements. */
  /** What a booking costs before it's paid, for staff. Null when it can't be worked out. */
  async quote(bookingId: string): Promise<Breakdown | null> {
    const booking = await this.dataSource.getRepository(Booking).findOne({ where: { id: bookingId }, relations: ['property'] });
    return booking?.property ? this.calculateBookingBreakdown(booking).catch(() => null) : null;
  }

  private async calculateBookingBreakdown(booking: Booking): Promise<Breakdown> {
    const agreed = await this.agreements.toPayFor(booking.id);
    const property = booking.property;
    const rentKobo = agreed?.rentKobo ?? Math.round((Number(property?.price) || 0) * 100);
    if (!(rentKobo > 0)) throw new BadRequestException('Property price is not set');
    const { fees, cautionKobo } =
      agreed ?? homeFees(await this.rentalConditionsRepo.findOne({ where: { propertyId: property.id }, relations: ['customFees'] }));
    const additionalFeesKobo = feesTotal(fees);
    const rate = booking.serviceFeePct != null ? booking.serviceFeePct / 100 : await this.pricing.serviceFeeRate(booking.propertyId);
    const commissionKobo = Math.round(rentKobo * rate);
    const total = rentKobo + commissionKobo + additionalFeesKobo + cautionKobo;
    // Agreements keep the fees they were made with, so an old one is checked here too.
    mustAddUp(total, [rentKobo, commissionKobo, cautionKobo, ...fees.map((f) => f.kobo)]);

    return {
      rentKobo,
      commissionKobo,
      additionalFeesKobo,
      cautionKobo,
      total,
    };
  }

  private async writeLedgerEntries(
    manager: any,
    payment: Payment,
  ): Promise<void> {
    await manager.insert(LedgerEntry, {
      bookingId: payment.bookingId,
      paymentId: payment.id,
      accountCode: LedgerAccountCode.PAYSTACK_CLEARING,
      entryType: LedgerEntryType.DEBIT,
      amountKobo: payment.amountKobo,
      description: `Payment received for booking ${payment.bookingId}`,
    });

    const accountFor = (type: AllocationType) => this.accountFor(type);

    for (const alloc of payment.allocations) {
      if (alloc.amountKobo > 0) {
        await manager.insert(LedgerEntry, {
          bookingId: payment.bookingId,
          paymentId: payment.id,
          accountCode: accountFor(alloc.type),
          entryType: LedgerEntryType.CREDIT,
          amountKobo: alloc.amountKobo,
          description: `${alloc.type} allocation for booking ${payment.bookingId}`,
        });
      }
    }
  }

  private async recordPaymentEvent(params: {
    paymentId: string | null;
    eventKey: string;
    eventType: string;
    source: PaymentEventSource;
    payload: Record<string, any>;
    signatureValid: boolean;
  }): Promise<void> {
    // Paystack's message and the tenant coming back can arrive together.
    await this.eventRepo
      .createQueryBuilder()
      .insert()
      .values({
        paymentId: params.paymentId || undefined,
        eventKey: params.eventKey,
        eventType: params.eventType,
        source: params.source,
        payload: params.payload,
        signatureValid: params.signatureValid,
        processingStatus: PaymentEventProcessingStatus.PROCESSED,
        processedAt: new Date(),
      })
      .orIgnore()
      .execute();
  }

  private mapChannel(channel: string): PaymentChannel {
    const map: Record<string, PaymentChannel> = {
      card: PaymentChannel.CARD,
      bank: PaymentChannel.BANK,
      ussd: PaymentChannel.USSD,
      qr: PaymentChannel.QR,
      mobile_money: PaymentChannel.MOBILE_MONEY,
    };
    return map[channel] || PaymentChannel.UNKNOWN;
  }

  /** The ledger account an allocation of this type is credited to. */
  private accountFor(type: AllocationType): LedgerAccountCode {
    switch (type) {
      case AllocationType.RENT:
        return LedgerAccountCode.LANDLORD_PAYABLE;
      case AllocationType.AGREEMENT_FEE:
        return LedgerAccountCode.AGREEMENT_FEE_PAYABLE;
      case AllocationType.CAUTION_FEE:
        return LedgerAccountCode.CAUTION_DEPOSIT_LIABILITY;
      case AllocationType.COMMISSION:
        return LedgerAccountCode.TU_CASA_COMMISSION_REVENUE;
      case AllocationType.AGENT_COMMISSION:
        return LedgerAccountCode.AGENT_COMMISSION_PAYABLE;
    }
  }

  /** Where money already paid out is booked when a refund claws it back. */
  private recoverableFor(type: AllocationType): LedgerAccountCode {
    if (type === AllocationType.AGENT_COMMISSION) return LedgerAccountCode.AGENT_COMMISSION_RECOVERABLE;
    if (type === AllocationType.RENT) return LedgerAccountCode.LANDLORD_PAYOUT_RECOVERABLE;
    return this.accountFor(type);
  }

  // ═════════════════════════════════════════════════════════════
  // REFUNDS: take every share of the payment back
  // ═════════════════════════════════════════════════════════════

  /**
   * A payment was refunded, so none of its shares apply any more: the
   * landlord's rent, TuCasa's commission, fees and the agent's share. Safe
   * to call more than once. For each share:
   * - never earned (lost-race payment: no ledger credit): marked refunded;
   * - earned, not paid out: its payable/revenue is debited into REFUND_PAYABLE;
   * - already paid out: booked as an amount to recover instead.
   * With `keepServiceFee` (the tenant cancelled) TuCasa's share stays earned.
   */
  async reverseAllocations(paymentId: string, reason: string, keepServiceFee = false): Promise<void> {
    const agentShares = await this.dataSource.transaction((em) =>
      this.reverseAllocationsIn(em, paymentId, reason, keepServiceFee),
    );
    this.tellAgentsReversed(agentShares);
  }

  /** The same inside the caller's transaction; call tellAgentsReversed once it commits. */
  async reverseAllocationsIn(
    manager: EntityManager,
    paymentId: string,
    reason: string,
    keepServiceFee: boolean,
  ): Promise<ReversedAgentShare[]> {
    const agentShares: ReversedAgentShare[] = [];
    const allocations = await manager.find(PaymentAllocation, {
      where: { paymentId },
      lock: { mode: 'pessimistic_write' },
    });
    for (const a of allocations) {
      if (a.status === AllocationStatus.REFUNDED) continue;
      if (keepServiceFee && a.type === AllocationType.COMMISSION) continue;
      const account = this.accountFor(a.type);
      const earned = await manager.exists(LedgerEntry, {
        where: { paymentId, accountCode: account, entryType: LedgerEntryType.CREDIT },
      });
      const paidOut = a.status === AllocationStatus.RELEASED;
      a.status = AllocationStatus.REFUNDED;
      if (earned) {
        a.refundedAt = new Date();
        const base = {
          bookingId: a.bookingId,
          paymentId,
          amountKobo: a.amountKobo,
          metadata: { allocationId: a.id, type: a.type, reason },
        };
        await manager.save(
          manager.create(LedgerEntry, [
            {
              ...base,
              accountCode: paidOut ? this.recoverableFor(a.type) : account,
              entryType: LedgerEntryType.DEBIT,
              description: paidOut
                ? `${a.type} already paid out, to recover after refund of booking ${a.bookingId}`
                : `${a.type} reversed by refund of booking ${a.bookingId}`,
            },
            {
              ...base,
              accountCode: LedgerAccountCode.REFUND_PAYABLE,
              entryType: LedgerEntryType.CREDIT,
              description: `${a.type} returned to the refund of booking ${a.bookingId}`,
            },
          ]),
        );
        if (a.type === AllocationType.AGENT_COMMISSION) {
          agentShares.push({ id: a.id, paidOut });
        }
      }
      await manager.save(a);
    }
    return agentShares;
  }

  tellAgentsReversed(shares: ReversedAgentShare[]) {
    for (const s of shares) void this.agentNotices.notifyCommissionReversed(s.id, s.paidOut);
  }

  // ═════════════════════════════════════════════════════════════
  // LANDLORD EARNINGS
  // ═════════════════════════════════════════════════════════════

  /** The signed-in landlord's rent, and what they kept of caution fees, by stage. */
  async landlordEarnings(userId: string) {
    const landlord = await this.dataSource
      .getRepository(Landlord)
      .findOne({ where: { userId } });
    if (!landlord) throw new NotFoundException('Landlord profile not found');

    const rows = await this.dataSource
      .getRepository(PaymentAllocation)
      .createQueryBuilder('a')
      .innerJoinAndSelect(
        'a.payment',
        'payment',
        '(payment.status = :paid OR a.refundedAt IS NOT NULL)',
        { paid: PaymentStatus.SUCCESS },
      )
      .leftJoinAndSelect('a.booking', 'booking')
      .leftJoinAndSelect('booking.user', 'tenant')
      .leftJoinAndSelect('booking.property', 'property')
      .where('a.beneficiaryId = :landlordId', { landlordId: landlord.id })
      .orderBy('payment.paidAt', 'DESC')
      .getMany();

    // The agent's share of the same payment, so the landlord sees why the
    // rent is lower than the listed price.
    const paymentIds = rows.map((r) => r.paymentId);
    const agentShares = paymentIds.length
      ? await this.dataSource.getRepository(PaymentAllocation).find({
          where: { paymentId: In(paymentIds), type: AllocationType.AGENT_COMMISSION },
        })
      : [];
    const agentByPayment = new Map(agentShares.map((a) => [a.paymentId, Number(a.amountKobo)]));

    // The latest transfer for each share, so a bounced payout can say why.
    const payouts = rows.length
      ? await this.dataSource.getRepository(Payout).find({
          where: { allocationId: In(rows.map((r) => r.id)) },
          order: { createdAt: 'DESC' },
        })
      : [];
    const latestPayout = new Map<string, Payout>();
    for (const p of payouts) if (p.allocationId && !latestPayout.has(p.allocationId)) latestPayout.set(p.allocationId, p);

    const items = rows.map((r) => {
      const { stage, availableAt } = shareStage(r, r.payment?.paidAt);
      const tenant = r.booking?.user;
      const payout = latestPayout.get(r.id);
      const failed =
        stage !== 'paid' &&
        stage !== 'refunded' &&
        !!payout &&
        [PayoutStatus.FAILED, PayoutStatus.REVERSED].includes(payout.status);
      return {
        id: r.id,
        kind: 'rent' as const,
        amountKobo: Number(r.amountKobo),
        /** Money they kept from a caution fee, not rent. */
        forCaution: isKeptCaution(r),
        agentShareKobo: isKeptCaution(r) ? 0 : agentByPayment.get(r.paymentId) ?? 0,
        currency: r.payment?.currency ?? 'NGN',
        stage,
        availableAt,
        paidByTenantAt: r.payment?.paidAt ?? null,
        releasedAt: r.releasedAt,
        refundedAt: r.refundedAt,
        /** Why the last transfer to the landlord's bank didn't go through. */
        payoutFailure: failed ? bankProblem(payout!.failureReason) : null,
        payoutFailedAt: failed ? payout!.updatedAt : null,
        booking: r.booking
          ? {
              id: r.booking.id,
              bookingReference: r.booking.bookingReference,
              propertyId: r.booking.propertyId,
              propertyAddress: r.booking.property?.address ?? null,
              propertyListingType: r.booking.property?.listingType ?? null,
              propertyLga: r.booking.property?.lga ?? null,
              tenantName:
                [tenant?.firstName, tenant?.lastName].filter(Boolean).join(' ') ||
                tenant?.name ||
                null,
            }
          : null,
      };
    });
    const inspections = (await inspectionEarnings(this.dataSource, userId)).map((e) => ({
      id: e.id,
      kind: 'inspection' as const,
      amountKobo: e.amountKobo,
      forCaution: false,
      agentShareKobo: 0,
      currency: 'NGN',
      stage: e.stage,
      availableAt: null,
      paidByTenantAt: null,
      releasedAt: e.releasedAt,
      refundedAt: null,
      payoutFailure: e.failure,
      payoutFailedAt: e.failedAt,
      booking: {
        id: e.id,
        bookingReference: null,
        propertyId: e.propertyId,
        propertyAddress: e.property?.address ?? null,
        propertyListingType: e.property?.listingType ?? null,
        propertyLga: e.property?.lga ?? null,
        tenantName: null,
      },
    }));
    const all = [...items, ...inspections].sort(newestMoneyFirst);
    const total = (stage: string) =>
      all.filter((i) => i.stage === stage).reduce((t, i) => t + i.amountKobo, 0);
    return {
      heldKobo: total('held'),
      pendingKobo: total('pending'),
      availableKobo: total('available'),
      paidKobo: total('paid'),
      payoutDetails: { ...this.payoutDetailsOf(landlord), waitsUntil: await accountWaitsUntil(this.dataSource.manager, userId) },
      items: all,
    };
  }

  private payoutDetailsOf(l: Landlord) {
    return {
      bankName: l.payoutBankName,
      bankCode: l.payoutBankCode,
      accountNumber: l.payoutAccountNumber,
      accountName: l.payoutAccountName,
      checked: !!l.payoutBankCode,
    };
  }

}
