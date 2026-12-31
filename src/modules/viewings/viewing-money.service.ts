import { ConflictException, Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, FindOptionsWhere, In, IsNull, MoreThan, MoreThanOrEqual, Not, Repository } from 'typeorm';
import { Payment, PaymentStatus, Refund } from '@entities/payments';
import { FlagStatus, HostPayout, PropertyFlag, Viewing, ViewingStatus } from '@entities/viewing/viewing.entity';
import { TenantNewsService } from '@/modules/notifications/tenant-news.service';
import { PaystackService } from '@/modules/providers/paystack/paystack.service';
import { CREDIT_DAYS, MAX_FEE_KOBO, tenantCancelRefunds, viewingCredit } from './viewing-rules';
import { highestFeeFor } from '@/modules/staff/area-fee';
import { DAY, JUST_CHANGED, olderThan, visitView } from './viewing-words';

/** Inspection fees: what the host earns, what goes back to the tenant, and what comes off a service fee. */
@Injectable()
export class ViewingMoneyService {
  private readonly logger = new Logger(ViewingMoneyService.name);

  constructor(
    @InjectRepository(Viewing) private readonly viewings: Repository<Viewing>,
    @InjectRepository(PropertyFlag) private readonly flags: Repository<PropertyFlag>,
    @InjectRepository(Payment) private readonly payments: Repository<Payment>,
    private readonly paystack: PaystackService,
    private readonly news: TenantNewsService,
  ) {}

  /** The visit happened: the host's 90% is earned, or held if the home is flagged. */
  async earn(v: Viewing) {
    // A fee already sent back (a confirmed extra-charge report) isn't earned.
    if (!(v.feeKobo > 0) || v.refundedAt) return;
    const hostPayout = (await this.openFlag(v.propertyId)) ? HostPayout.HELD : HostPayout.DUE;
    const { affected } = await this.viewings.update(
      { id: v.id, status: v.status, refundedAt: IsNull(), hostPayout: In([HostPayout.NONE, HostPayout.PENDING, HostPayout.HELD]) },
      { hostPayout },
    );
    if (affected) v.hostPayout = hostPayout;
  }

  openFlag(propertyId: string) {
    return this.flags.findOne({ where: { propertyId, status: In([FlagStatus.OPEN, FlagStatus.UNDER_REVIEW]) } });
  }

  /**
   * They paid the fee and haven't had it back, or had it taken off a rent
   * payment that stands. Every refund of a fee asks this first.
   */
  async feeOwed(v: Viewing): Promise<boolean> {
    if (!v.paidAt || v.refundedAt) return false;
    if (!v.creditUsedByPaymentId) return true;
    const rent = await this.payments.findOne({ where: { id: v.creditUsedByPaymentId } });
    // The rent they paid went back less this fee, so they're still out by it, unless TuCasa kept its service fee.
    if (!rent || ![PaymentStatus.REVERSED, PaymentStatus.REQUIRES_REVIEW].includes(rent.status)) return false;
    return !(await this.payments.manager.exists(Refund, { where: { paymentId: rent.id, forCaution: false, serviceFeeKeptKobo: MoreThan(0) } }));
  }

  /** Closed first, so only one caller sends the fee back. If Paystack is down, the sweep tries again. */
  async cancelAndRefund(v: Viewing, reason: string, refund: boolean) {
    const owed = refund && (await this.feeOwed(v));
    const now = new Date();
    const send = owed && !!v.paystackTransactionId;
    const to = {
      status: ViewingStatus.CANCELLED,
      cancelledAt: now,
      cancelReason: reason,
      cancelledBy: v.cancelledBy ?? null,
      ...(send ? { paidAt: null } : owed && { refundedAt: now, hostPayout: HostPayout.REFUNDED }),
    };
    const { affected } = await this.viewings.update({ id: v.id, status: v.status, creditUsedByPaymentId: v.creditUsedByPaymentId ?? IsNull() }, to);
    if (!affected) throw new ConflictException(JUST_CHANGED);
    Object.assign(v, to);
    if (!send) return;
    await this.sendRefund(v.id, v.paystackTransactionId!, false);
    const { paidAt, refundedAt, hostPayout } = await this.viewings.findOneOrFail({ where: { id: v.id } });
    Object.assign(v, { paidAt, refundedAt, hostPayout });
  }

  /**
   * The tenant paid for a time that was already let go: send it straight back.
   * Noting the transaction first means only one caller refunds, and if
   * Paystack refuses, the sweep finds it (transaction but no paidAt) and
   * tries again.
   */
  async refundLatePayment(id: string, transactionId: string) {
    const { affected } = await this.viewings.update(
      { id, status: ViewingStatus.CANCELLED, paidAt: IsNull(), paystackTransactionId: IsNull() },
      { paystackTransactionId: transactionId },
    );
    if (affected) await this.sendRefund(id, transactionId);
    return visitView(await this.viewings.findOneOrFail({ where: { id } }));
  }

  /** A refund that fails leaves the "transaction but no paidAt" mark for the sweep. */
  async sendRefund(id: string, transactionId: string, tell = true) {
    try {
      await this.paystack.refund(transactionId);
    } catch (err) {
      this.logger.error(`Viewing ${id} not refunded yet, the sweep will try again: ${err.message}`);
      return;
    }
    const now = new Date();
    await this.viewings.update({ id }, { paidAt: now, refundedAt: now, hostPayout: HostPayout.REFUNDED });
    this.logger.log(`Refunded viewing ${id}`);
    if (tell) void this.news.inspectionFeeBack(id);
  }

  /** Refunds Paystack turned down or never answered. */
  async retryRefunds() {
    const owed = await this.viewings.find({
      where: {
        status: ViewingStatus.CANCELLED,
        paidAt: IsNull(),
        paystackTransactionId: Not(IsNull()),
        updatedAt: olderThan(10),
      },
    });
    for (const v of owed) await this.sendRefund(v.id, v.paystackTransactionId!);
  }

  // ─── Closing inspections ─────────────────────────────────

  /** 12 hours or more before, or whenever the host asked them to move. */
  cancelsFree(v: Viewing, now = new Date()) {
    return !!v.suggestedStartsAt || tenantCancelRefunds(v.startsAt, now);
  }

  /**
   * The request ended before anyone paid rent, so its open viewings close.
   * If the landlord's side ended it the tenant gets the whole fee back; if
   * the tenant did, the usual rule applies: only 12 hours or more before,
   * and not if the fee already came off a service fee they paid.
   */
  async cancelForBooking(bookingId: string, endedBy: 'landlord' | 'tenant') {
    const now = new Date();
    if (endedBy === 'landlord') await this.closeAll({ bookingId }, 'The landlord decided not to go ahead', () => true, 'host');
    else await this.closeAll({ bookingId }, 'Cancelled by the tenant', (v) => this.cancelsFree(v, now), 'tenant');
  }

  /** They're suspended: nothing they booked or host goes ahead, and every tenant gets their fee back. */
  async cancelForPerson(userId: string) {
    await this.closeAll({ tenantId: userId }, 'The account was suspended', () => true);
    await this.closeAll({ hostUserId: userId }, 'TuCasa cancelled this inspection', () => true);
  }

  /** Someone paid rent: everyone else's upcoming viewings close and are refunded. */
  async onRented(propertyId: string, winningBookingId: string) {
    await this.closeAll({ propertyId, bookingId: Not(winningBookingId) }, 'The home was rented', () => true);
  }

  /**
   * Closes open viewings, then refunds the ones that are owed. One refund
   * failing doesn't stop the others; the sweep tries it again.
   */
  async closeAll(
    where: FindOptionsWhere<Viewing>,
    reason: string,
    refundDue: (v: Viewing) => boolean,
    cancelledBy: 'tenant' | 'host' | null = null,
  ) {
    const open = { status: In([ViewingStatus.REQUESTED, ViewingStatus.CONFIRMED, ViewingStatus.AWAITING_PAYMENT]) };
    // Twice, so a viewing that was being paid for or confirmed at this moment is caught.
    for (let pass = 0; pass < 2; pass++) {
      for (const v of await this.viewings.find({ where: { ...where, ...open } })) {
        const owed = refundDue(v) && !!v.paystackTransactionId && (await this.feeOwed(v));
        const { affected } = await this.viewings.update(
          { id: v.id, status: v.status, creditUsedByPaymentId: v.creditUsedByPaymentId ?? IsNull() },
          {
            status: ViewingStatus.CANCELLED,
            cancelledAt: new Date(),
            cancelReason: reason,
            cancelledBy,
            ...(owed && { paidAt: null }),
          },
        );
        if (affected && owed) await this.sendRefund(v.id, v.paystackTransactionId!);
      }
    }
  }

  // ─── Off the service fee ─────────────────────────────────

  /**
   * What comes off this tenant's service fee: viewing fees they paid in the
   * 30 days before, up to the highest inspection fee where the home is, and half the service fee.
   */
  async creditFor(tenantId: string, serviceFeeKobo: number, propertyId?: string) {
    const paid = await this.viewings.find({
      where: {
        tenantId,
        paidAt: MoreThanOrEqual(new Date(Date.now() - CREDIT_DAYS * DAY)),
      },
      select: { id: true, feeKobo: true, refundedAt: true, creditUsedByPaymentId: true },
    });
    const usable = paid.filter((v) => !v.refundedAt && !v.creditUsedByPaymentId && v.feeKobo > 0);
    const most = propertyId ? (await highestFeeFor(this.viewings.manager, propertyId)) * 100 : MAX_FEE_KOBO;
    return { creditKobo: viewingCredit(usable.map((v) => v.feeKobo), serviceFeeKobo, most), viewingIds: usable.map((v) => v.id) };
  }

  /** For the payment screen: what the tenant paid for viewings that can still come off. */
  async creditSummary(tenantId: string, propertyId?: string) {
    const { viewingIds } = await this.creditFor(tenantId, Number.MAX_SAFE_INTEGER);
    const rows = viewingIds.length ? await this.viewings.find({ where: { id: In(viewingIds) } }) : [];
    return { paidKobo: rows.reduce((a, v) => a + v.feeKobo, 0), maxKobo: propertyId ? (await highestFeeFor(this.viewings.manager, propertyId)) * 100 : MAX_FEE_KOBO, days: CREDIT_DAYS };
  }

  /** Notes which payment these fees come off. The newest one to ask has them; spendCredit checks again when it's paid. */
  async holdCredit(em: EntityManager, credit: { creditKobo: number; viewingIds: string[] }, paymentId: string) {
    if (!credit.creditKobo) return;
    const { affected } = await em.update(
      Viewing,
      { id: In(credit.viewingIds), paidAt: Not(IsNull()), refundedAt: IsNull(), creditUsedByPaymentId: IsNull() },
      { creditHeldByPaymentId: paymentId },
    );
    if (affected !== credit.viewingIds.length) throw new ConflictException('What you pay has just changed. Try again.');
  }

  /**
   * The rent went through, so the fees taken off it are used up. False if they
   * no longer cover what came off: one was refunded, or went on another home.
   */
  async spendCredit(em: EntityManager, payment: Pick<Payment, 'id' | 'creditKobo'>): Promise<boolean> {
    if (!payment.creditKobo) return true;
    const held = await em.find(Viewing, {
      where: { creditHeldByPaymentId: payment.id, paidAt: Not(IsNull()), refundedAt: IsNull(), creditUsedByPaymentId: IsNull() },
      lock: { mode: 'pessimistic_write' },
    });
    if (held.reduce((t, v) => t + v.feeKobo, 0) < payment.creditKobo) return false;
    await em.update(Viewing, { id: In(held.map((v) => v.id)) }, { creditUsedByPaymentId: payment.id });
    return true;
  }
}
