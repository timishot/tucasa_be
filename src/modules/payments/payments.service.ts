import { PayoutDetailsDto } from '@/common/dto/agent.dto';
import {
  BadRequestException,
  ForbiddenException,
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
} from '@entities/payments';
import { Booking, BookingStatus } from '@entities/booking/booking.entity';
import { Property, PropertyStatus } from '@entities/property/property.entity';
import { RentalConditions } from '@entities/property/rental-conditions.entity';
import { Users } from '@database/entities';
import { PaystackService } from '@/modules/providers/paystack/paystack.service';
import { AgentsService } from '@/modules/agents/agents.service';
import { ViewingsService } from '@/modules/viewings/viewings.service';
import { payoutAvailableAt, shareStage } from '@/common/utils/working-days';
import { Landlord } from '@entities/landlord/landlord.entity';
import { approvalCovers } from '@/modules/booking/booking-rules';

/** An agent's share taken back by a refund, and whether they already had it. */
export type ReversedAgentShare = { id: string; paidOut: boolean };

/** Why money that reached Paystack didn't get the tenant the home. */
export type NotWonCause = 'rented' | 'approval_ended' | 'duplicate' | 'refunded';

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
    private readonly viewings: ViewingsService,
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
      relations: ['property', 'property.landlord'],
    });

    if (!booking) throw new NotFoundException('Booking not found');
    if (booking.userId !== user.id)
      throw new ForbiddenException('You cannot pay for this booking');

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

    // ── 5. Reuse existing pending payment if valid ─────────────
    const existingPending = await this.paymentRepo.findOne({
      where: { bookingId: booking.id, status: PaymentStatus.PENDING },
      order: { createdAt: 'DESC' },
    });
    if (existingPending?.authorizationUrl) {
      return {
        authorizationUrl: existingPending.authorizationUrl,
        reference: existingPending.reference,
      };
    }
    if (existingPending) {
      existingPending.status = PaymentStatus.FAILED;
      existingPending.failureReason = 'Superseded by new attempt';
      await this.paymentRepo.save(existingPending);
    }

    // ── 6. Create payment record ───────────────────────────────
    const breakdown = await this.calculateBookingBreakdown(booking);
    // Up to ₦5,000 of what the tenant paid for viewings in the last 30 days
    // comes off TuCasa's service fee (never more than half of it).
    const { creditKobo } = await this.viewings.creditFor(user.id, breakdown.commissionKobo);
    breakdown.commissionKobo -= creditKobo;
    breakdown.total -= creditKobo;
    const totalKobo = breakdown.total;

    // An agent who accepted this booking earns their share of the rent,
    // paid out of the landlord's part. The tenant pays the same either way.
    const agentCut = await this.agents.agentCutForBooking(booking);
    const agentKobo = agentCut
      ? Math.round((breakdown.rentKobo * agentCut.commissionPct) / 100)
      : 0;
    const reference = `TC_${randomUUID()
      .replace(/-/g, '')
      .slice(0, 20)
      .toUpperCase()}`;

    const payment = this.paymentRepo.create({
      bookingId: booking.id,
      tenantId: user.id,
      reference,
      amountKobo: totalKobo,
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
      ],
    });
    await this.paymentRepo.save(payment);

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

      payment.authorizationUrl = init.authorizationUrl;
      await this.paymentRepo.save(payment);

      this.logger.log(
        `Payment ${reference} initialized for booking ${booking.bookingReference}`,
      );
      return { authorizationUrl: init.authorizationUrl, reference };
    } catch (err) {
      payment.status = PaymentStatus.FAILED;
      payment.failureReason = err.message;
      await this.paymentRepo.save(payment);
      throw new BadRequestException('Failed to initialize payment');
    }
  }

  // ═════════════════════════════════════════════════════════════
  // VERIFY + CONFIRM — race condition arbiter
  // ═════════════════════════════════════════════════════════════

  async verifyAndConfirm(
    reference: string,
    source: PaymentEventSource,
  ): Promise<{ status: string; paymentId?: string; bookingId?: string; reason?: string; cause?: NotWonCause }> {
    const payment = await this.paymentRepo.findOne({ where: { reference } });
    if (!payment) throw new NotFoundException('Payment reference not found');

    if (payment.status === PaymentStatus.SUCCESS) {
      this.logger.log(
        `Payment ${reference} already SUCCESS, skipping re-processing`,
      );
      return { status: 'already_processed', paymentId: payment.id, bookingId: payment.bookingId };
    }

    // Already given back: checking it again must never win the home.
    if (payment.status === PaymentStatus.REVERSED) {
      return {
        status: 'lost_race',
        cause: 'refunded',
        paymentId: payment.id,
        bookingId: payment.bookingId,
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
        payment.status = PaymentStatus.FAILED;
        payment.failureReason = 'Paystack reported failure';
        await this.paymentRepo.save(payment);
      }
      return { status: verifyResult.status, paymentId: payment.id, bookingId: payment.bookingId };
    }

    if (verifyResult.amountKobo !== Number(payment.amountKobo)) {
      payment.status = PaymentStatus.REQUIRES_REVIEW;
      payment.failureReason = `Amount mismatch: expected ${payment.amountKobo}, got ${verifyResult.amountKobo}`;
      await this.paymentRepo.save(payment);
      throw new BadRequestException(
        'Payment amount mismatch — flagged for review',
      );
    }

    if (verifyResult.currency !== payment.currency) {
      payment.status = PaymentStatus.REQUIRES_REVIEW;
      payment.failureReason = `Currency mismatch: expected ${payment.currency}, got ${verifyResult.currency}`;
      await this.paymentRepo.save(payment);
      throw new BadRequestException(
        'Payment currency mismatch — flagged for review',
      );
    }

    // ── Atomic winner determination ────────────────────────────
    let outcome: { won: boolean; reason?: string; cause?: NotWonCause } = { won: false };

    await this.dataSource.transaction(async (manager) => {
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

      const allocations = await manager.find(PaymentAllocation, {
        where: { paymentId: lockedPayment.id },
      });
      lockedPayment.allocations = allocations;

      // ── WIN PATH ──────────────────────────────────────────
      lockedPayment.status = PaymentStatus.SUCCESS;
      lockedPayment.paystackReference = verifyResult.transactionId;
      lockedPayment.paidAt = verifyResult.paidAt || new Date();
      lockedPayment.channel = this.mapChannel(verifyResult.channel);
      lockedPayment.gatewayResponse = verifyResult.gatewayResponse;
      await manager.save(lockedPayment);

      // Shares are held two working days before they can be paid out.
      const availableAt = payoutAvailableAt(lockedPayment.paidAt);
      await manager.update(
        PaymentAllocation,
        { paymentId: lockedPayment.id },
        { availableAt },
      );
      allocations.forEach((a) => (a.availableAt = availableAt));

      await manager.update(Booking, booking.id, {
        status: BookingStatus.COMPLETED,
        confirmedAt: booking.confirmedAt || new Date(),
        completedAt: new Date(),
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
        loser.cancellationReason = 'Property has been rented to another tenant';
      }
      if (losers.length > 0) {
        await manager.save(losers);
        this.logger.log(
          `Cancelled ${losers.length} losing booking(s) for property ${booking.propertyId}`,
        );
      }

      await this.writeLedgerEntries(manager, lockedPayment);
      outcome = { won: true };
    });

    // ── WIN: return success ────────────────────────────────────
    if (outcome.won) {
      try {
        const booking = await this.dataSource.getRepository(Booking).findOne({ where: { id: payment.bookingId } });
        if (booking) {
          // Viewing fees counted against this service fee can't be used again,
          // and everyone else's upcoming viewings close with a refund.
          const { viewingIds } = await this.viewings.creditFor(payment.tenantId, Number.MAX_SAFE_INTEGER);
          await this.viewings.markCreditUsed(viewingIds, payment.id);
          await this.viewings.onRented(booking.propertyId, booking.id);
        }
      } catch (err) {
        this.logger.error(`Viewing follow-up after ${reference} failed: ${err.message}`);
      }
      this.logger.log(`Payment ${reference} confirmed SUCCESS — WON`);
      return { status: 'success', paymentId: payment.id, bookingId: payment.bookingId };
    }

    // ── LOSE: payment succeeded at Paystack, needs refund ──────
    this.logger.warn(
      `Payment ${reference} not accepted — ${outcome.reason}. Waiting for an admin to refund it.`,
    );

    payment.status = PaymentStatus.REQUIRES_REVIEW;
    payment.paystackReference = verifyResult.transactionId;
    payment.paidAt = verifyResult.paidAt || new Date();
    payment.failureReason = `${outcome.reason}. Refund required.`;
    await this.paymentRepo.save(payment);

    // Close the request if it is still open. One that was already closed
    // keeps its own reason, and a paid one (a duplicate payment) stays paid.
    const ended = outcome.cause === 'approval_ended';
    await this.dataSource.getRepository(Booking).update(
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
            cancellationReason: 'Property has been rented to another tenant',
          },
    );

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

  private async calculateBookingBreakdown(booking: Booking): Promise<{
    rentKobo: number;
    commissionKobo: number;
    additionalFeesKobo: number;
    total: number;
  }> {
    const property = booking.property;
    if (!property?.price)
      throw new BadRequestException('Property price is not set');

    const rentKobo = Math.round(Number(property.price) * 100);
    const commissionKobo = Math.round(rentKobo * (await this.pricing.serviceFeeRate()));

    const rentalConditions = await this.rentalConditionsRepo.findOne({
      where: { propertyId: property.id },
      relations: ['customFees'],
    });

    let additionalFeesKobo = 0;
    if (rentalConditions) {
      if (
        rentalConditions.hasDamageFee &&
        rentalConditions.damageType === 'non_refundable' &&
        rentalConditions.damageFee
      )
        additionalFeesKobo += Math.round(
          Number(rentalConditions.damageFee) * 100,
        );

      if (
        rentalConditions.hasMiscellaneousFee &&
        rentalConditions.miscellaneousType === 'separate' &&
        rentalConditions.miscellaneousFee
      )
        additionalFeesKobo += Math.round(
          Number(rentalConditions.miscellaneousFee) * 100,
        );

      if (rentalConditions.customFees && rentalConditions.customFees.length > 0)
        for (const fee of rentalConditions.customFees)
          if (fee.type === 'separate' && fee.amount)
            additionalFeesKobo += Math.round(Number(fee.amount) * 100);

      if (
        rentalConditions.electricityType === 'separate' &&
        rentalConditions.electricityFee
      )
        additionalFeesKobo += Math.round(
          Number(rentalConditions.electricityFee) * 100,
        );

      if (
        rentalConditions.waterType === 'separate' &&
        rentalConditions.waterFee
      )
        additionalFeesKobo += Math.round(
          Number(rentalConditions.waterFee) * 100,
        );

      if (
        rentalConditions.wasteDisposalType === 'separate' &&
        rentalConditions.wasteDisposalFee
      )
        additionalFeesKobo += Math.round(
          Number(rentalConditions.wasteDisposalFee) * 100,
        );

      if (
        rentalConditions.internetType === 'separate' &&
        rentalConditions.internetFee
      )
        additionalFeesKobo += Math.round(
          Number(rentalConditions.internetFee) * 100,
        );
    }

    return {
      rentKobo,
      commissionKobo,
      additionalFeesKobo,
      total: rentKobo + commissionKobo + additionalFeesKobo,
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
    const existing = await this.eventRepo.findOne({
      where: { eventKey: params.eventKey },
    });
    if (existing) return;

    await this.eventRepo.save(
      this.eventRepo.create({
        paymentId: params.paymentId || undefined,
        eventKey: params.eventKey,
        eventType: params.eventType,
        source: params.source,
        payload: params.payload,
        signatureValid: params.signatureValid,
        processingStatus: PaymentEventProcessingStatus.PROCESSED,
        processedAt: new Date(),
      }),
    );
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
    for (const s of shares) void this.agents.notifyCommissionReversed(s.id, s.paidOut);
  }

  // ═════════════════════════════════════════════════════════════
  // LANDLORD EARNINGS
  // ═════════════════════════════════════════════════════════════

  /** The signed-in landlord's rent from paid bookings, by stage. */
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
      .where('a.type = :type', { type: AllocationType.RENT })
      .andWhere('a.beneficiaryId = :landlordId', { landlordId: landlord.id })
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
        amountKobo: Number(r.amountKobo),
        agentShareKobo: agentByPayment.get(r.paymentId) ?? 0,
        currency: r.payment?.currency ?? 'NGN',
        stage,
        availableAt,
        paidByTenantAt: r.payment?.paidAt ?? null,
        releasedAt: r.releasedAt,
        refundedAt: r.refundedAt,
        /** Why the last transfer to the landlord's bank didn't go through. */
        payoutFailure: failed ? payout!.failureReason || 'Your bank returned the payment.' : null,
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
    const total = (stage: string) =>
      items.filter((i) => i.stage === stage).reduce((t, i) => t + i.amountKobo, 0);
    return {
      pendingKobo: total('pending'),
      availableKobo: total('available'),
      paidKobo: total('paid'),
      payoutDetails: this.payoutDetailsOf(landlord),
      items,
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

  /** Where TuCasa sends the signed-in landlord's rent. */
  async updateLandlordPayoutDetails(userId: string, dto: PayoutDetailsDto) {
    const repo = this.dataSource.getRepository(Landlord);
    const landlord = await repo.findOne({ where: { userId } });
    if (!landlord) throw new NotFoundException('Landlord profile not found');
    const checked = dto.bankCode
      ? await this.paystack
          .verifyBankAccount(dto.accountNumber, dto.bankCode)
          .catch((err) => {
            throw new BadRequestException(
              `We couldn't check that account with the bank: ${String(err.message).replace(/\.+$/, '')}. Check the number and bank.`,
            );
          })
      : { bankName: dto.bankName!.trim(), bankCode: null, accountNumber: dto.accountNumber, accountName: dto.accountName!.trim() };
    const changed =
      landlord.payoutAccountNumber !== checked.accountNumber || landlord.payoutBankCode !== checked.bankCode;
    landlord.payoutBankName = checked.bankName;
    landlord.payoutBankCode = checked.bankCode;
    landlord.payoutAccountNumber = checked.accountNumber;
    landlord.payoutAccountName = checked.accountName;
    // A new account needs a new Paystack recipient.
    if (changed) landlord.payoutRecipientCode = null;
    await repo.save(landlord);
    return this.payoutDetailsOf(landlord);
  }
}
