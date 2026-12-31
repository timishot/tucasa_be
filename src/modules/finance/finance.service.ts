import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { DataSource, In } from 'typeorm';
import { randomBytes } from 'crypto';
import { PaymentDispute,
  AllocationStatus,
  AllocationType,
  LedgerAccountCode,
  LedgerEntry,
  LedgerEntryType,
  Payment,
  PaymentAllocation,
  PaymentEvent,
  PaymentStatus,
  Payout,
  PayoutStatus,
  Refund,
  RefundStatus,
} from '@entities/payments';
import { Booking } from '@entities/booking/booking.entity';
import { Landlord } from '@entities/landlord/landlord.entity';
import { Property } from '@entities/property/property.entity';
import { AgentProfile } from '@entities/agent/agent-profile.entity';
import { Users } from '@database/entities';
import { nairaFromKobo, personName } from '@/common/utils/format';
import { shareStage } from '@/common/utils/working-days';
import {
  AdminLedgerQueryDto,
  AdminPaymentsQueryDto,
  AdminPayoutsQueryDto,
  RecordTransferDto,
} from '@/common/dto/finance.dto';
import { MailService } from '@/modules/mail/mail.service';
import { isKeptCaution, isLandlordShare, isPayable } from '@/modules/payments/landlord-share';
import { PayoutsService } from '@/modules/payouts/payouts.service';
import { transferView } from '@/modules/agents/agent-commissions.service';
import { getAllowedOrigins } from '@/config/origins.config';
import { Role } from '@/common/enums/role.enum';

const propertyLabel = (p?: Property | null) =>
  p ? p.address || [p.street, p.lga, p.state].filter(Boolean).join(', ') || 'Property' : null;

/** What each ledger account means, for the admin ledger page. */
export const ACCOUNT_INFO: Record<LedgerAccountCode, { label: string; kind: 'asset' | 'liability' | 'revenue' | 'expense' | 'settled' }> = {
  PAYSTACK_CLEARING: { label: 'Money held with Paystack', kind: 'asset' },
  LANDLORD_PAYABLE: { label: 'Rent owed to landlords', kind: 'liability' },
  AGREEMENT_FEE_PAYABLE: { label: 'Agreement fees owed', kind: 'liability' },
  CAUTION_DEPOSIT_LIABILITY: { label: 'Caution fees held', kind: 'liability' },
  TU_CASA_COMMISSION_REVENUE: { label: "TuCasa's service fee", kind: 'revenue' },
  REFUND_PAYABLE: { label: 'Refunds owed to tenants', kind: 'liability' },
  PAYSTACK_FEES_EXPENSE: { label: 'Paystack fees', kind: 'expense' },
  LANDLORD_PAYOUT_PAID: { label: 'Rent paid out to landlords', kind: 'settled' },
  AGENT_COMMISSION_PAYABLE: { label: 'Agent shares owed', kind: 'liability' },
  AGENT_PAYOUT_PAID: { label: 'Agent shares paid out', kind: 'settled' },
  AGENT_COMMISSION_RECOVERABLE: { label: 'Agent shares to recover', kind: 'asset' },
  LANDLORD_PAYOUT_RECOVERABLE: { label: 'Landlord rent to recover', kind: 'asset' },
};

/** Debit-normal accounts grow with debits; the rest grow with credits. */
const DEBIT_NORMAL = new Set(['asset', 'expense']);

const TENANT_LINE: Record<AllocationType, string> = {
  RENT: 'Rent',
  AGENT_COMMISSION: 'Rent',
  COMMISSION: 'TuCasa service fee',
  AGREEMENT_FEE: 'Agreement fee',
  CAUTION_FEE: 'Caution fee',
};

const LIVE_REFUND = [RefundStatus.PROCESSING, RefundStatus.SUCCESS];

/**
 * The admin's view of TuCasa's money: payments in, how each one was split,
 * rent owed to landlords and when it was sent, refunds and the ledger.
 */
@Injectable()
export class FinanceService {
  private readonly logger = new Logger(FinanceService.name);

  constructor(
    private readonly ds: DataSource,
    private readonly mail: MailService,
    private readonly payouts: PayoutsService,
  ) {}

  // ─── Summary ─────────────────────────────────────────────────

  async summary() {
    const byStatus = await this.ds
      .getRepository(Payment)
      .createQueryBuilder('p')
      .select('p.status', 'status')
      .addSelect('COUNT(*)', 'count')
      .addSelect('COALESCE(SUM(p.amountKobo), 0)', 'amount')
      .groupBy('p.status')
      .getRawMany<{ status: PaymentStatus; count: string; amount: string }>();
    const status = (s: PaymentStatus) => byStatus.find((r) => r.status === s);

    const balances = await this.balances();
    const balance = (code: LedgerAccountCode) => balances.find((b) => b.account === code)?.balanceKobo ?? 0;

    const shares = await this.earnedShares();
    const sum = (whose: 'landlord' | 'agent', pick: (r: ShareRow) => boolean) =>
      shares.filter((r) => isLandlordShare(r.a) === (whose === 'landlord') && pick(r)).reduce((t, r) => t + Number(r.a.amountKobo), 0);

    const refunded = await this.ds
      .getRepository(Refund)
      .createQueryBuilder('r')
      .select('COALESCE(SUM(r.amountKobo), 0)', 'amount')
      .addSelect('COUNT(*)', 'count')
      .where('r.status IN (:...s)', { s: LIVE_REFUND })
      .getRawOne<{ amount: string; count: string }>();

    const due = await this.ds
      .getRepository(Payment)
      .find({ where: { status: PaymentStatus.REQUIRES_REVIEW }, select: { id: true } });
    const keptFromDue = [...(await this.feesKept(due.map((p) => p.id))).values()].reduce((t, k) => t + k, 0);

    return {
      collectedKobo: Number(status(PaymentStatus.SUCCESS)?.amount ?? 0),
      paidCount: Number(status(PaymentStatus.SUCCESS)?.count ?? 0),
      commissionKobo: balance(LedgerAccountCode.TU_CASA_COMMISSION_REVENUE),
      landlord: {
        pendingKobo: sum('landlord', (r) => r.stage === 'pending'),
        availableKobo: sum('landlord', (r) => r.stage === 'available'),
        paidKobo: sum('landlord', (r) => r.stage === 'paid'),
        toRecoverKobo: sum('landlord', (r) => r.toRecover),
      },
      agent: {
        pendingKobo: sum('agent', (r) => r.stage === 'pending'),
        availableKobo: sum('agent', (r) => r.stage === 'available'),
        paidKobo: sum('agent', (r) => r.stage === 'paid'),
        toRecoverKobo: sum('agent', (r) => r.toRecover),
      },
      refunds: {
        dueCount: Number(status(PaymentStatus.REQUIRES_REVIEW)?.count ?? 0),
        dueKobo: Number(status(PaymentStatus.REQUIRES_REVIEW)?.amount ?? 0) - keptFromDue,
        refundedCount: Number(refunded?.count ?? 0),
        refundedKobo: Number(refunded?.amount ?? 0),
      },
      counts: Object.fromEntries(byStatus.map((r) => [r.status, Number(r.count)])),
    };
  }

  // ─── Payments ────────────────────────────────────────────────

  private paymentQuery() {
    return this.ds
      .getRepository(Payment)
      .createQueryBuilder('p')
      .leftJoinAndSelect('p.tenant', 'tenant')
      .leftJoinAndSelect('p.booking', 'booking')
      .leftJoinAndSelect('booking.property', 'property')
      .leftJoinAndSelect('property.landlord', 'landlord')
      .leftJoinAndSelect('landlord.user', 'landlordUser');
  }

  /** Service fees TuCasa keeps because the tenant cancelled, by payment. */
  private async feesKept(paymentIds: string[]) {
    const rows = paymentIds.length
      ? await this.ds.getRepository(Refund).find({ where: { paymentId: In(paymentIds) } })
      : [];
    const kept = new Map<string, number>();
    for (const r of rows) kept.set(r.paymentId, Math.max(kept.get(r.paymentId) ?? 0, Number(r.serviceFeeKeptKobo)));
    return kept;
  }

  private paymentRow(p: Payment, feeKeptKobo = 0) {
    return {
      id: p.id,
      reference: p.reference,
      gatewayReference: p.paystackReference ?? null,
      amountKobo: Number(p.amountKobo),
      /** What a refund would send: less than was paid if the tenant cancelled. */
      refundableKobo: Number(p.amountKobo) - feeKeptKobo,
      currency: p.currency,
      status: p.status,
      channel: p.channel,
      paidAt: p.paidAt,
      createdAt: p.createdAt,
      failureReason: p.failureReason ?? null,
      tenant: p.tenant ? { id: p.tenant.id, name: personName(p.tenant), email: p.tenant.email } : null,
      booking: p.booking
        ? { id: p.booking.id, bookingReference: p.booking.bookingReference, status: p.booking.status }
        : null,
      property: p.booking?.property
        ? { id: p.booking.property.id, label: propertyLabel(p.booking.property) }
        : null,
      landlord: p.booking?.property?.landlord
        ? { id: p.booking.property.landlord.id, name: personName(p.booking.property.landlord.user) }
        : null,
    };
  }

  async listPayments(q: AdminPaymentsQueryDto) {
    const page = q.page ?? 1;
    const limit = q.limit ?? 20;
    const qb = this.paymentQuery()
      .orderBy('p.paidAt', 'DESC', 'NULLS LAST')
      .addOrderBy('p.createdAt', 'DESC');
    if (q.status) qb.andWhere('p.status = :status', { status: q.status });
    const search = q.search?.trim();
    if (search) {
      qb.andWhere(
        `(p.reference ILIKE :s OR p.paystackReference ILIKE :s OR booking.bookingReference ILIKE :s
          OR tenant.email ILIKE :s OR CONCAT_WS(' ', tenant.firstName, tenant.lastName) ILIKE :s)`,
        { s: `%${search}%` },
      );
    }
    const [rows, total] = await qb.skip((page - 1) * limit).take(limit).getManyAndCount();
    const kept = await this.feesKept(rows.map((p) => p.id));
    return { items: rows.map((p) => this.paymentRow(p, kept.get(p.id))), total, page, limit };
  }

  async paymentDetail(id: string) {
    const payment = await this.paymentQuery().where('p.id = :id', { id }).getOne();
    if (!payment) throw new NotFoundException('Payment not found');

    const [dispute, allocations, ledger, events, refunds] = await Promise.all([
      this.ds.getRepository(PaymentDispute).findOne({ where: { paymentId: id }, order: { createdAt: 'DESC' } }),
      this.ds.getRepository(PaymentAllocation).find({ where: { paymentId: id }, order: { createdAt: 'ASC' } }),
      this.ds.getRepository(LedgerEntry).find({ where: { paymentId: id }, order: { createdAt: 'ASC' } }),
      this.ds.getRepository(PaymentEvent).find({ where: { paymentId: id }, order: { createdAt: 'ASC' } }),
      this.ds.getRepository(Refund).find({ where: { paymentId: id }, order: { createdAt: 'DESC' } }),
    ]);

    const agentIds = allocations.map((a) => a.agentId).filter(Boolean) as string[];
    const agents = agentIds.length
      ? await this.ds.getRepository(AgentProfile).find({ where: { id: In(agentIds) }, relations: ['user'] })
      : [];
    const landlordName = personName(payment.booking?.property?.landlord?.user);

    const liveRefund = refunds.find((r) => r.forCaution || LIVE_REFUND.includes(r.status));
    return {
      ...this.paymentRow(payment, (await this.feesKept([id])).get(id)),
      feesKobo: typeof payment.gatewayResponse?.fees === 'number' ? payment.gatewayResponse.fees : null,
      last4: ((payment.gatewayResponse?.authorization as { last4?: string } | undefined)?.last4) ?? null,
      canRefund:
        [PaymentStatus.SUCCESS, PaymentStatus.REQUIRES_REVIEW].includes(payment.status) && !liveRefund,
      canRefundByPaystack: !!payment.paystackReference,
      dispute: dispute && { status: dispute.status, dueAt: dispute.dueAt, createdAt: dispute.createdAt, closedAt: dispute.closedAt },
      allocations: allocations.map((a) => {
        const { stage, availableAt } = shareStage(a, payment.paidAt);
        const agent = agents.find((g) => g.id === a.agentId);
        return {
          id: a.id,
          type: a.type,
          status: a.status,
          amountKobo: Number(a.amountKobo),
          stage,
          availableAt,
          releasedAt: a.releasedAt,
          releaseReference: a.releaseReference,
          refundedAt: a.refundedAt,
          recoveredAt: a.recoveredAt,
          beneficiary:
            isLandlordShare(a)
              ? landlordName ?? 'Landlord'
              : a.type === AllocationType.AGENT_COMMISSION
                ? personName(agent?.user) ?? 'Agent'
                : a.type === AllocationType.CAUTION_FEE
                  ? personName(payment.tenant) ?? 'Tenant'
                  : 'TuCasa',
        };
      }),
      ledger: ledger.map((l) => this.ledgerRow(l)),
      events: events.map((e) => ({
        id: e.id,
        type: e.eventType,
        source: e.source,
        status: e.processingStatus,
        createdAt: e.createdAt,
      })),
      refunds: refunds.map((r) => ({
        id: r.id,
        reference: r.reference,
        method: (r.gatewayResponse?.method as string) ?? 'paystack',
        gatewayReference: r.paystackRefundReference,
        amountKobo: Number(r.amountKobo),
        reason: r.reason,
        forCaution: r.forCaution && !r.takenFrom,
        takenFrom: r.takenFrom,
        status: r.status,
        failureReason: r.failureReason,
        createdAt: r.createdAt,
        processedAt: r.processedAt,
      })),
    };
  }

  /** The invoice for the payment that settled a booking. */
  async invoiceForBooking(bookingId: string, user: Users) {
    const payments = await this.ds.getRepository(Payment).find({
      where: { bookingId, status: In([PaymentStatus.SUCCESS, PaymentStatus.REVERSED, PaymentStatus.REQUIRES_REVIEW]) },
      order: { paidAt: 'DESC' },
    });
    // A second, accidental one never hides the one that got them the home.
    const payment = payments.find((p) => p.status === PaymentStatus.SUCCESS) ?? payments[0];
    if (!payment) throw new NotFoundException('This booking has not been paid for');
    return this.invoice(payment.id, user);
  }

  /** A receipt for a payment: the admin, or the tenant who paid. */
  async invoice(id: string, user: Users) {
    const payment = await this.paymentQuery().where('p.id = :id', { id }).getOne();
    if (!payment) throw new NotFoundException('Payment not found');
    if (user.role !== Role.ADMIN && payment.tenantId !== user.id) {
      throw new ForbiddenException('This is not your payment');
    }
    if (![PaymentStatus.SUCCESS, PaymentStatus.REVERSED, PaymentStatus.REQUIRES_REVIEW].includes(payment.status)) {
      throw new BadRequestException('There is no invoice for an unpaid payment');
    }
    const allocations = await this.ds.getRepository(PaymentAllocation).find({ where: { paymentId: id } });
    const lines = new Map<string, number>();
    for (const a of allocations) {
      const label = TENANT_LINE[a.type];
      lines.set(label, (lines.get(label) ?? 0) + Number(a.amountKobo));
    }
    const refund = await this.ds.getRepository(Refund).findOne({
      where: { paymentId: id, forCaution: false, status: In(LIVE_REFUND) },
      order: { createdAt: 'DESC' },
    });
    const property = payment.booking?.property;
    return {
      number: `INV-${payment.reference}`,
      issuedAt: payment.paidAt ?? payment.createdAt,
      status: refund ? 'refunded' : payment.status === PaymentStatus.SUCCESS ? 'paid' : 'under review',
      currency: payment.currency,
      totalKobo: Number(payment.amountKobo),
      paymentReference: payment.reference,
      gatewayReference: payment.paystackReference ?? null,
      channel: payment.channel,
      billedTo: { name: personName(payment.tenant), email: payment.tenant?.email ?? null },
      booking: payment.booking
        ? {
            bookingReference: payment.booking.bookingReference,
            moveInDate: payment.booking.moveInDate ?? null,
          }
        : null,
      property: property
        ? { label: propertyLabel(property), periodMonths: payment.booking?.stayMonths ?? property.period, landlord: personName(property.landlord?.user) }
        : null,
      lines: [...lines.entries()].map(([label, amountKobo]) => ({ label, amountKobo })),
      refund: refund
        ? { reference: refund.reference, amountKobo: Number(refund.amountKobo), at: refund.processedAt ?? refund.createdAt }
        : null,
    };
  }

  // ─── Landlord payouts ────────────────────────────────────────

  /** Landlords' and agents' shares of payments that went through (or were refunded after). */
  private async earnedShares(landlordId?: string) {
    const qb = this.ds
      .getRepository(PaymentAllocation)
      .createQueryBuilder('a')
      .innerJoinAndSelect('a.payment', 'payment', '(payment.status = :paid OR a.refundedAt IS NOT NULL)', {
        paid: PaymentStatus.SUCCESS,
      })
      .leftJoinAndSelect('a.booking', 'booking')
      .leftJoinAndSelect('booking.user', 'tenant')
      .leftJoinAndSelect('booking.property', 'property')
      .orderBy('payment.paidAt', 'DESC');
    if (landlordId) qb.andWhere('a.beneficiaryId = :landlordId', { landlordId });
    const rows = await qb.getMany();
    return rows.filter(isPayable).map((a) => {
      const { stage, availableAt } = shareStage(a, a.payment?.paidAt);
      return { a, stage, availableAt, toRecover: !!a.refundedAt && !!a.releasedAt && !a.recoveredAt };
    });
  }

  async listPayouts(q: AdminPayoutsQueryDto) {
    const rows = (await this.earnedShares(q.landlordId)).filter((r) => isLandlordShare(r.a));
    const landlordIds = [...new Set(rows.map((r) => r.a.beneficiaryId).filter(Boolean))] as string[];
    const landlords = landlordIds.length
      ? await this.ds.getRepository(Landlord).find({ where: { id: In(landlordIds) }, relations: ['user'] })
      : [];
    const paymentIds = rows.map((r) => r.a.paymentId);
    const agentShares = paymentIds.length
      ? await this.ds.getRepository(PaymentAllocation).find({
          where: { paymentId: In(paymentIds), type: AllocationType.AGENT_COMMISSION },
        })
      : [];

    const transfers = await this.payouts.latestByAllocation(rows.map((r) => r.a.id));
    const items = rows.map(({ a, stage, availableAt, toRecover }) => {
      const l = landlords.find((x) => x.id === a.beneficiaryId);
      return {
        id: a.id,
        paymentId: a.paymentId,
        amountKobo: Number(a.amountKobo),
        /** Money kept from a caution fee, not rent. */
        forCaution: isKeptCaution(a),
        agentShareKobo: isKeptCaution(a) ? 0 : Number(agentShares.find((s) => s.paymentId === a.paymentId)?.amountKobo ?? 0),
        currency: a.payment?.currency ?? 'NGN',
        status: a.status,
        stage,
        toRecover,
        availableAt,
        paidByTenantAt: a.payment?.paidAt ?? null,
        releasedAt: a.releasedAt,
        releaseReference: a.releaseReference,
        refundedAt: a.refundedAt,
        recoveredAt: a.recoveredAt,
        recoveryReference: a.recoveryReference,
        transfer: transferView(transfers.get(a.id)),
        booking: a.booking
          ? { id: a.booking.id, bookingReference: a.booking.bookingReference, tenantName: personName(a.booking.user) }
          : null,
        property: a.booking?.property ? { id: a.booking.property.id, label: propertyLabel(a.booking.property) } : null,
        landlord: l
          ? {
              id: l.id,
              name: personName(l.user),
              email: l.user?.email ?? null,
              payoutDetails: {
                bankName: l.payoutBankName,
                bankCode: l.payoutBankCode,
                accountNumber: l.payoutAccountNumber,
                accountName: l.payoutAccountName,
                checked: !!l.payoutBankCode,
              },
            }
          : null,
      };
    });

    const total = (pick: (i: (typeof items)[number]) => boolean) =>
      items.filter(pick).reduce((t, i) => t + i.amountKobo, 0);
    const stage = q.stage ?? 'available';
    return {
      totals: {
        pendingKobo: total((i) => i.stage === 'pending'),
        availableKobo: total((i) => i.stage === 'available'),
        paidKobo: total((i) => i.stage === 'paid'),
        toRecoverKobo: total((i) => i.toRecover),
      },
      items: items.filter((i) =>
        stage === 'all' ? true : stage === 'recover' ? i.toRecover : i.stage === stage,
      ),
    };
  }

  /** Admin sent a landlord their rent outside the app; record it. */
  async recordPayout(allocationId: string, adminId: string, dto: RecordTransferDto) {
    let landlordId = '';
    let amountKobo = 0;
    let what = '';
    await this.ds.transaction(async (em) => {
      const a = await em.findOne(PaymentAllocation, {
        where: { id: allocationId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!a || !isLandlordShare(a)) throw new NotFoundException('Landlord share not found');
      if (a.status !== AllocationStatus.HELD) throw new ConflictException('This money has already been settled');
      await this.payouts.assertNoTransferInFlight([a.id], em);
      // Settled by hand: it no longer waits for approval.
      await em.delete(Payout, { allocationId: a.id, status: PayoutStatus.ELIGIBLE });
      const payment = await em.findOne(Payment, { where: { id: a.paymentId } });
      if (payment?.status !== PaymentStatus.SUCCESS) {
        throw new BadRequestException("This payment didn't go through, so there's nothing to send");
      }
      const { stage, availableAt } = shareStage(a, payment.paidAt);
      if (stage === 'pending') {
        throw new BadRequestException(
          `This money is on hold until ${availableAt?.toDateString()}, two working days after the tenant paid.`,
        );
      }
      const reference = dto.reference.trim();
      const payout = await em.save(
        em.create(Payout, {
          bookingId: a.bookingId,
          landlordId: a.beneficiaryId!,
          allocationId: a.id,
          method: 'manual',
          requestedBy: adminId,
          amountKobo: a.amountKobo,
          reference: `PO-${randomBytes(5).toString('hex').toUpperCase()}`,
          status: PayoutStatus.SUCCESS,
          approvedBy: adminId,
          processedAt: new Date(),
          gatewayResponse: { method: 'manual', transferReference: reference, allocationId: a.id },
        }),
      );
      a.status = AllocationStatus.RELEASED;
      a.releasedAt = new Date();
      a.releaseReference = reference;
      a.releasedById = adminId;
      await em.save(a);
      const base = {
        bookingId: a.bookingId,
        paymentId: a.paymentId,
        payoutId: payout.id,
        amountKobo: a.amountKobo,
        metadata: { allocationId: a.id, landlordId: a.beneficiaryId, reference },
        description: `${isKeptCaution(a) ? 'Kept caution fee' : 'Rent'} paid out to landlord for booking ${a.bookingId}`,
      };
      await em.save(
        em.create(LedgerEntry, [
          { ...base, accountCode: isKeptCaution(a) ? LedgerAccountCode.CAUTION_DEPOSIT_LIABILITY : LedgerAccountCode.LANDLORD_PAYABLE, entryType: LedgerEntryType.DEBIT },
          { ...base, accountCode: LedgerAccountCode.LANDLORD_PAYOUT_PAID, entryType: LedgerEntryType.CREDIT },
        ]),
      );
      landlordId = a.beneficiaryId!;
      amountKobo = Number(a.amountKobo);
      what = isKeptCaution(a) ? 'from a caution fee' : 'of rent';
    });
    void this.notifyLandlordPaid(landlordId, amountKobo, what, dto.reference.trim());
    return (await this.listPayouts({ stage: 'all' })).items.find((i) => i.id === allocationId);
  }

  /**
   * A share refunded after it was paid out (landlord rent or agent share),
   * and the money has now come back to TuCasa.
   */
  async markRecovered(allocationId: string, adminId: string, dto: RecordTransferDto) {
    await this.ds.transaction(async (em) => {
      const a = await em.findOne(PaymentAllocation, {
        where: { id: allocationId, type: In([AllocationType.RENT, AllocationType.AGENT_COMMISSION]) },
        lock: { mode: 'pessimistic_write' },
      });
      if (!a) throw new NotFoundException('Share not found');
      if (!(a.status === AllocationStatus.REFUNDED && a.releasedAt)) {
        throw new BadRequestException('Only shares refunded after they were paid out need recovering');
      }
      if (a.recoveredAt) throw new ConflictException('Already marked as recovered');
      a.recoveredAt = new Date();
      a.recoveryReference = dto.reference.trim();
      await em.save(a);
      const recoverable =
        a.type === AllocationType.RENT
          ? LedgerAccountCode.LANDLORD_PAYOUT_RECOVERABLE
          : LedgerAccountCode.AGENT_COMMISSION_RECOVERABLE;
      const base = {
        bookingId: a.bookingId,
        paymentId: a.paymentId,
        amountKobo: a.amountKobo,
        metadata: { allocationId: a.id, reference: a.recoveryReference, by: adminId },
        description: `${a.type === AllocationType.RENT ? 'Landlord rent' : 'Agent share'} recovered after refund`,
      };
      await em.save(
        em.create(LedgerEntry, [
          { ...base, accountCode: LedgerAccountCode.PAYSTACK_CLEARING, entryType: LedgerEntryType.DEBIT },
          { ...base, accountCode: recoverable, entryType: LedgerEntryType.CREDIT },
        ]),
      );
    });
    return { id: allocationId, recovered: true };
  }

  private async notifyLandlordPaid(landlordId: string, amountKobo: number, what: string, reference: string) {
    try {
      const landlord = await this.ds.getRepository(Landlord).findOne({ where: { id: landlordId }, relations: ['user'] });
      if (!landlord?.user?.email) return;
      const amount = nairaFromKobo(amountKobo);
      const site = process.env.FRONTEND_URL ?? getAllowedOrigins()[0];
      await this.mail.sendAgentNotice(
        landlord.user.email,
        `TuCasa sent you ${amount}`,
        [
          `Hi ${personName(landlord.user) ?? 'there'},`,
          `TuCasa has sent ${amount} ${what} to your bank account${
            landlord.payoutAccountNumber ? ` ending ${landlord.payoutAccountNumber.slice(-4)}` : ''
          }. Transfer reference: ${reference}.`,
        ],
        { url: `${site}/landlord/dashboard`, label: 'See your rent' },
        undefined,
        false,
        'payout',
      );
    } catch (err) {
      this.logger.warn(`Couldn't email landlord ${landlordId} about a payout: ${err.message}`);
    }
  }

  // ─── Ledger ──────────────────────────────────────────────────

  private ledgerRow(l: LedgerEntry, bookingRef?: string | null) {
    return {
      id: l.id,
      account: l.accountCode,
      accountLabel: ACCOUNT_INFO[l.accountCode]?.label ?? l.accountCode,
      entryType: l.entryType,
      amountKobo: Number(l.amountKobo),
      description: l.description,
      paymentId: l.paymentId,
      bookingId: l.bookingId,
      bookingReference: bookingRef ?? null,
      refundId: l.refundId,
      payoutId: l.payoutId,
      createdAt: l.createdAt,
    };
  }

  async balances() {
    const rows = await this.ds
      .getRepository(LedgerEntry)
      .createQueryBuilder('l')
      .select('l.accountCode', 'account')
      .addSelect("COALESCE(SUM(CASE WHEN l.entryType = 'DEBIT' THEN l.amountKobo ELSE 0 END), 0)", 'debit')
      .addSelect("COALESCE(SUM(CASE WHEN l.entryType = 'CREDIT' THEN l.amountKobo ELSE 0 END), 0)", 'credit')
      .addSelect('COUNT(*)', 'count')
      .groupBy('l.accountCode')
      .getRawMany<{ account: LedgerAccountCode; debit: string; credit: string; count: string }>();
    return (Object.keys(ACCOUNT_INFO) as LedgerAccountCode[]).map((account) => {
      const r = rows.find((x) => x.account === account);
      const debit = Number(r?.debit ?? 0);
      const credit = Number(r?.credit ?? 0);
      const info = ACCOUNT_INFO[account];
      return {
        account,
        label: info.label,
        kind: info.kind,
        debitKobo: debit,
        creditKobo: credit,
        balanceKobo: DEBIT_NORMAL.has(info.kind) ? debit - credit : credit - debit,
        entries: Number(r?.count ?? 0),
      };
    });
  }

  async ledger(q: AdminLedgerQueryDto) {
    const page = q.page ?? 1;
    const limit = q.limit ?? 50;
    const where: Record<string, unknown> = {};
    if (q.account) where.accountCode = q.account;
    if (q.paymentId) where.paymentId = q.paymentId;
    const [rows, total] = await this.ds.getRepository(LedgerEntry).findAndCount({
      where,
      order: { createdAt: 'DESC' },
      skip: (page - 1) * limit,
      take: limit,
    });
    const bookingIds = [...new Set(rows.map((r) => r.bookingId).filter(Boolean))];
    const bookings = bookingIds.length
      ? await this.ds.getRepository(Booking).find({ where: { id: In(bookingIds) }, select: ['id', 'bookingReference'] })
      : [];
    const totals = await this.ds
      .getRepository(LedgerEntry)
      .createQueryBuilder('l')
      .select("COALESCE(SUM(CASE WHEN l.entryType = 'DEBIT' THEN l.amountKobo ELSE 0 END), 0)", 'debit')
      .addSelect("COALESCE(SUM(CASE WHEN l.entryType = 'CREDIT' THEN l.amountKobo ELSE 0 END), 0)", 'credit')
      .getRawOne<{ debit: string; credit: string }>();
    return {
      items: rows.map((l) => this.ledgerRow(l, bookings.find((b) => b.id === l.bookingId)?.bookingReference)),
      total,
      page,
      limit,
      // Every movement is booked twice, so these should always match.
      debitKobo: Number(totals?.debit ?? 0),
      creditKobo: Number(totals?.credit ?? 0),
    };
  }
}

type ShareRow = Awaited<ReturnType<FinanceService['earnedShares']>>[number];
