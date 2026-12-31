import { Payout, PayoutStatus } from '@entities/payments';
import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, In, Repository } from 'typeorm';
import { AgentProfile } from '@entities/agent/agent-profile.entity';
import { AllocationStatus, AllocationType, LedgerAccountCode, LedgerEntry, LedgerEntryType, Payment, PaymentAllocation, PaymentStatus } from '@entities/payments';
import { MarkCommissionPaidDto } from '@/common/dto/agent.dto';
import { shareStage } from '@/common/utils/working-days';
import { bankProblem } from '@/modules/payouts/bank-problem';
import { accountWaitsUntil } from '@/modules/payouts/payout-holds';
import { inspectionEarnings, newestMoneyFirst } from '@/modules/payouts/inspection-earnings';
import { propertyCard, toPublicUser } from './agent-words';

/** What agents earn from the rent: owed, paid, and paid back. */
@Injectable()
export class AgentCommissionsService {
  constructor(
    @InjectRepository(AgentProfile) private readonly agentRepo: Repository<AgentProfile>,
    @InjectRepository(PaymentAllocation) private readonly allocationRepo: Repository<PaymentAllocation>,
    private readonly dataSource: DataSource,
  ) {}

  private commissionView(a: PaymentAllocation & { payment?: Payment }) {
    const booking = a.booking;
    return {
      id: a.id,
      amountKobo: Number(a.amountKobo),
      status: a.status,
      releasedAt: a.releasedAt,
      releaseReference: a.releaseReference,
      refundedAt: a.refundedAt,
      ...shareStage(a, a.payment?.paidAt),
      /** Refunded after TuCasa had already paid the agent: to win back. */
      toRecover: !!a.refundedAt && !!a.releasedAt && !a.recoveredAt,
      paidByTenantAt: a.payment?.paidAt ?? null,
      currency: a.payment?.currency ?? 'NGN',
      agentAssignmentId: a.agentAssignmentId,
      booking: booking
        ? {
            id: booking.id,
            bookingReference: booking.bookingReference,
            moveInDate: booking.moveInDate,
            tenant: toPublicUser(booking.user),
            property: booking.property ? propertyCard(booking.property) : null,
          }
        : null,
    };
  }

  /** Commission rows the tenant has actually paid for. */
  private paidCommissions() {
    return this.allocationRepo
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
      .leftJoinAndSelect('property.media', 'media')
      .where('a.type = :type', { type: AllocationType.AGENT_COMMISSION })
      .orderBy('payment.paidAt', 'DESC');
  }

  /** The signed-in agent's earnings: owed, paid, and payout details. */
  async myEarnings(userId: string) {
    const agent = await this.agentRepo.findOne({ where: { userId } });
    if (!agent) throw new NotFoundException('Agent profile not found');
    const rows = await this.paidCommissions()
      .andWhere('a.agentId = :agentId', { agentId: agent.id })
      .getMany();
    const transfers = await this.latestTransfers(rows.map((r) => r.id));
    const shares = rows.map((r) => {
      const view = this.commissionView(r);
      const last = transfers.get(r.id);
      const failed = view.stage === 'available' && !!last && [PayoutStatus.FAILED, PayoutStatus.REVERSED].includes(last.status);
      return { ...view, kind: 'rent' as const, payoutFailure: failed ? bankProblem(last.failureReason) : null };
    });
    const inspections = (await inspectionEarnings(this.dataSource, userId)).map((e) => ({
      id: e.id,
      kind: 'inspection' as const,
      amountKobo: e.amountKobo,
      stage: e.stage,
      availableAt: null,
      releasedAt: e.releasedAt,
      refundedAt: null,
      toRecover: false,
      paidByTenantAt: null,
      currency: 'NGN',
      payoutFailure: e.failure,
      booking: {
        id: e.id,
        bookingReference: null,
        moveInDate: null,
        tenant: null,
        property: e.property ? propertyCard(e.property) : null,
      },
    }));
    const items = [...shares, ...inspections].sort(newestMoneyFirst);
    const sum = (stage: string) =>
      items.filter((i) => i.stage === stage).reduce((t, i) => t + i.amountKobo, 0);
    return {
      /** Inspections at a home we're checking. */
      heldKobo: sum('held'),
      /** Tenant paid less than two working days ago: not approved yet. */
      pendingKobo: sum('pending'),
      owedKobo: sum('available'),
      paidKobo: sum('paid'),
      /** Paid out, then the tenant was refunded: TuCasa may take it back. */
      toRecoverKobo: items.filter((i) => i.toRecover).reduce((t, i) => t + i.amountKobo, 0),
      items,
      payoutDetails: {
        bankName: agent.payoutBankName,
        bankCode: agent.payoutBankCode,
        accountNumber: agent.payoutAccountNumber,
        accountName: agent.payoutAccountName,
        checked: !!agent.payoutBankCode,
        waitsUntil: await accountWaitsUntil(this.dataSource.manager, userId),
      },
    };
  }

  /** Admin: every agent commission tenants have paid for. */
  async listCommissions(status?: AllocationStatus) {
    const qb = this.paidCommissions();
    if (status) qb.andWhere('a.status = :status', { status });
    const rows = await qb.getMany();
    const agentIds = [...new Set(rows.map((r) => r.agentId).filter((v): v is string => !!v))];
    const agents = agentIds.length
      ? await this.agentRepo.find({ where: { id: In(agentIds) }, relations: ['user'] })
      : [];
    const byId = new Map(agents.map((a) => [a.id, a]));
    const transfers = await this.latestTransfers(rows.map((r) => r.id));
    return rows.map((r) => {
      const agent = r.agentId ? byId.get(r.agentId) : undefined;
      return {
        ...this.commissionView(r),
        agent: agent
          ? {
              id: agent.id,
              kind: agent.kind,
              user: toPublicUser(agent.user),
              payoutDetails: {
                bankName: agent.payoutBankName,
                bankCode: agent.payoutBankCode,
                accountNumber: agent.payoutAccountNumber,
                accountName: agent.payoutAccountName,
                checked: !!agent.payoutBankCode,
              },
            }
          : null,
        transfer: transferView(transfers.get(r.id)),
      };
    });
  }

  /** Latest Paystack/manual payout attempt per share, for the admin list. */
  private async latestTransfers(allocationIds: string[]) {
    const map = new Map<string, Payout>();
    if (!allocationIds.length) return map;
    const rows = await this.dataSource.getRepository(Payout).find({
      where: { allocationId: In(allocationIds) },
      order: { createdAt: 'DESC' },
    });
    for (const p of rows) if (p.allocationId && !map.has(p.allocationId)) map.set(p.allocationId, p);
    return map;
  }

  /**
   * Admin records that TuCasa sent an agent their commission (outside the
   * app, e.g. a bank transfer). Moves it from payable to paid in the ledger.
   */
  async markCommissionPaid(id: string, adminId: string, dto: MarkCommissionPaidDto) {
    await this.dataSource.transaction(async (em) => {
      const a = await em.findOne(PaymentAllocation, {
        where: { id, type: AllocationType.AGENT_COMMISSION },
        lock: { mode: 'pessimistic_write' },
      });
      if (!a) throw new NotFoundException('Commission not found');
      if (a.status !== AllocationStatus.HELD) {
        throw new ConflictException('This commission has already been settled');
      }
      if (await em.exists(Payout, { where: { allocationId: a.id, status: PayoutStatus.PROCESSING } })) {
        throw new ConflictException('A Paystack transfer for this is on its way. Wait for it to finish.');
      }
      // Settled by hand: it no longer waits for approval.
      await em.delete(Payout, { allocationId: a.id, status: PayoutStatus.ELIGIBLE });
      const payment = await em.findOne(Payment, { where: { id: a.paymentId } });
      const { stage, availableAt } = shareStage(a, payment?.paidAt);
      if (stage === 'pending') {
        throw new BadRequestException(
          `This commission is on hold until ${availableAt?.toDateString()}, two working days after the tenant paid.`,
        );
      }
      a.status = AllocationStatus.RELEASED;
      a.releasedAt = new Date();
      a.releaseReference = dto.reference.trim();
      a.releasedById = adminId;
      await em.save(a);
      const base = {
        bookingId: a.bookingId,
        paymentId: a.paymentId,
        amountKobo: a.amountKobo,
        metadata: { allocationId: a.id, agentId: a.agentId, reference: a.releaseReference },
      };
      await em.save(
        em.create(LedgerEntry, [
          {
            ...base,
            accountCode: LedgerAccountCode.AGENT_COMMISSION_PAYABLE,
            entryType: LedgerEntryType.DEBIT,
            description: `Agent commission paid out for booking ${a.bookingId}`,
          },
          {
            ...base,
            accountCode: LedgerAccountCode.AGENT_PAYOUT_PAID,
            entryType: LedgerEntryType.CREDIT,
            description: `Agent commission paid out for booking ${a.bookingId}`,
          },
        ]),
      );
    });
    const [row] = await this.paidCommissions().andWhere('a.id = :id', { id }).getMany();
    return this.commissionView(row);
  }

  /** Landlord view: what each of their agents has earned from their rent. */
  async earnedByAssignment(assignmentIds: string[], since?: Date) {
    if (!assignmentIds.length) return new Map<string, number>();
    const qb = this.paidCommissions().andWhere('a.agentAssignmentId IN (:...ids)', { ids: assignmentIds });
    if (since) qb.andWhere('payment.paidAt >= :since', { since });
    const rows = await qb.getMany();
    const totals = new Map<string, number>();
    rows.forEach((r) =>
      totals.set(r.agentAssignmentId!, (totals.get(r.agentAssignmentId!) ?? 0) + Number(r.amountKobo)),
    );
    return totals;
  }
}

/** How the admin lists show a share's latest payout attempt. */
export function transferView(p?: Payout | null) {
  if (!p) return null;
  return {
    status: p.status,
    method: p.method,
    reference: p.reference,
    failureReason: p.failureReason ?? null,
    createdAt: p.createdAt,
    processedAt: p.processedAt ?? null,
  };
}
