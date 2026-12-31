// modules/viewings/charge-reports.service.ts
import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, In, MoreThanOrEqual, Repository } from 'typeorm';
import { Users } from '@database/entities';
import { Booking } from '@entities/booking/booking.entity';
import { Payment, PaymentStatus } from '@entities/payments';
import { ChargeReport, ReportStatus } from '@entities/viewing/charge-report.entity';
import { FlagReason, HostPayout, PropertyFlag, Viewing, ViewingStatus } from '@entities/viewing/viewing.entity';
import { ReportChargeDto, ReportStepDto } from '@/common/dto/viewing.dto';
import { personName } from '@/common/utils/format';
import { addWorkingDays } from '@/common/utils/working-days';
import { AgentsService } from '@/modules/agents/agents.service';
import { TenantNewsService } from '@/modules/notifications/tenant-news.service';
import { PaystackService } from '@/modules/providers/paystack/paystack.service';
import { FLAG_DAYS, REPORT_WORKING_DAYS } from './viewing-rules';
import { homeLabel } from './viewing-words';
import { ViewingFlagsService } from './viewing-flags.service';
import { ViewingHostsService } from './viewing-hosts.service';
import { ViewingTimesService } from './viewing-times.service';

const MAX_ADDITIONS = 10;
const LATEST = 10;
const DUPLICATE = '23505';

const isDuplicate = (err: unknown) => (err as { driverError?: { code?: string } })?.driverError?.code === DUPLICATE;

/**
 * Extra-charge reports: a tenant says someone asked them for money at an
 * inspection, staff hear both sides, then decide. The landlord and agent are
 * never told who reported.
 */
@Injectable()
export class ChargeReportsService {
  private readonly logger = new Logger(ChargeReportsService.name);

  constructor(
    @InjectRepository(ChargeReport) private readonly reports: Repository<ChargeReport>,
    private readonly ds: DataSource,
    private readonly times: ViewingTimesService,
    private readonly hosts: ViewingHostsService,
    private readonly flagged: ViewingFlagsService,
    private readonly agents: AgentsService,
    private readonly paystack: PaystackService,
    private readonly news: TenantNewsService,
  ) {}

  // ─── The tenant ──────────────────────────────────────────

  async send(user: Users, viewingId: string, dto: ReportChargeDto) {
    const v = await this.ds.getRepository(Viewing).findOneBy({ id: viewingId, tenantId: user.id });
    if (!v) throw new NotFoundException('Inspection not found');
    if (!v.confirmedAt) throw new BadRequestException('You can report this once your inspection is confirmed');
    const again = new BadRequestException("You've already reported this inspection. Add more details to that report instead.");
    if (await this.reports.existsBy({ viewingId })) throw again;
    // The flag first: staff find reports through it.
    await this.flagged.raiseFlag(v.propertyId, FlagReason.EXTRA_CHARGE, v.id);
    try {
      const r = await this.reports.save({
        viewingId,
        propertyId: v.propertyId,
        tenantId: user.id,
        askedBy: dto.askedBy,
        amountKobo: dto.amountKobo,
        paid: dto.paid,
        details: dto.details.trim(),
        decideBy: addWorkingDays(new Date(), REPORT_WORKING_DAYS),
      });
      return this.forTenant(await this.reports.findOneByOrFail({ id: r.id }));
    } catch (err) {
      throw isDuplicate(err) ? again : err;
    }
  }

  async mine(user: Users, viewingId: string) {
    return this.forTenant(await this.own(user, viewingId));
  }

  async addDetails(user: Users, viewingId: string, text: string) {
    const r = await this.own(user, viewingId);
    if (r.status !== ReportStatus.OPEN) throw new BadRequestException("We've already decided on this report");
    if (r.additions.length >= MAX_ADDITIONS) throw new BadRequestException("That's as much as we can add here. Tell us the rest when we call.");
    const more = JSON.stringify([{ text: text.trim(), at: new Date().toISOString() }]);
    await this.reports
      .createQueryBuilder()
      .update()
      .set({ additions: () => '"additions" || CAST(:more AS jsonb)' })
      .setParameter('more', more)
      .where({ id: r.id, status: ReportStatus.OPEN })
      .execute();
    return this.mine(user, viewingId);
  }

  private async own(user: Users, viewingId: string) {
    const r = await this.reports.findOneBy({ viewingId, tenantId: user.id });
    if (!r) throw new NotFoundException('Report not found');
    return r;
  }

  private forTenant(r: ChargeReport) {
    const { id, viewingId, askedBy, amountKobo, paid, details, additions, status, decideBy, calledAt, talkedAt, decidedAt, answer, refundedKobo, createdAt } = r;
    return { id, viewingId, askedBy, amountKobo, paid, details, additions, status, decideBy, calledAt, talkedAt, decidedAt, answer, refundedKobo, createdAt };
  }

  // ─── Staff ───────────────────────────────────────────────

  /** Everything staff need to look into a flagged home. */
  async flaggedHome(flagId: string) {
    const flag = await this.ds.getRepository(PropertyFlag).findOne({
      where: { id: flagId },
      relations: ['property', 'property.landlord', 'property.landlord.user'],
    });
    if (!flag) throw new NotFoundException('Flag not found');
    const { property, propertyId } = flag;
    const since = new Date(Date.now() - FLAG_DAYS * 864e5);
    const viewings = this.ds.getRepository(Viewing);

    const [settings, agent, paid, held, reports, latest, rented, booked] = await Promise.all([
      this.times.settings(propertyId),
      this.agents.agentLookingAfter(propertyId),
      viewings.find({ where: { propertyId, paidAt: MoreThanOrEqual(since) }, select: { id: true, feeKobo: true } }),
      viewings.find({ where: { propertyId, hostPayout: HostPayout.HELD }, select: { id: true, hostShareKobo: true, feeKobo: true } }),
      this.reports.find({ where: { propertyId }, relations: ['tenant', 'viewing'], order: { createdAt: 'DESC' } }),
      viewings.find({
        where: [ViewingStatus.CONFIRMED, ViewingStatus.AWAITING_TENANT, ViewingStatus.DONE, ViewingStatus.NO_SHOW].map((status) => ({ propertyId, status })),
        relations: ['tenant'],
        order: { startsAt: 'DESC' },
        take: LATEST,
      }),
      this.ds
        .getRepository(Payment)
        .createQueryBuilder('p')
        .innerJoin(Booking, 'b', 'b.id = p.bookingId')
        .where('b.propertyId = :propertyId AND p.status = :paid AND p.paidAt >= :since', { propertyId, paid: PaymentStatus.SUCCESS, since })
        .getCount(),
      viewings.find({ where: { propertyId, startsAt: MoreThanOrEqual(new Date()), status: In([ViewingStatus.REQUESTED, ViewingStatus.CONFIRMED]) }, select: { id: true, feeKobo: true } }),
    ]);
    const { landlord } = property;
    const agentUser = agent && (await this.ds.getRepository(Users).findOneBy({ id: agent.userId }));
    const total = (rows: { feeKobo?: number; hostShareKobo?: number }[], key: 'feeKobo' | 'hostShareKobo') => rows.reduce((sum, v) => sum + (v[key] ?? 0), 0);

    return {
      id: flag.id,
      propertyId,
      reason: flag.reason,
      status: flag.status,
      decideBy: flag.decideBy,
      adminNote: flag.adminNote,
      decidedAt: flag.decidedAt,
      createdAt: flag.createdAt,
      answers: flag.answers,
      askedAgainAt: flag.askedAgainAt,
      lookedAgainAt: flag.lookedAgainAt,
      property: { id: propertyId, label: homeLabel(property), status: property.status },
      listedAt: property.createdAt,
      feeKobo: settings.feeKobo,
      landlord: { name: personName(landlord.user), phone: landlord.user.phoneNumber || landlord.phoneNumber || null },
      agent: agent && { userId: agent.userId, name: agent.name, phone: agentUser?.phoneNumber || null },
      paidCount: paid.length,
      paidKobo: total(paid, 'feeKobo'),
      rentedCount: rented,
      /** Visits still to come. They're cancelled when the home is taken down. */
      bookedCount: booked.length,
      bookedKobo: total(booked, 'feeKobo'),
      heldCount: held.length,
      heldKobo: total(held, 'hostShareKobo'),
      /** What tenants get back if it's kept down: the whole fee, TuCasa's share too. */
      refundKobo: total(held, 'feeKobo'),
      reports: reports.map((r) => ({
        ...this.forTenant(r),
        visitAt: r.viewing!.startsAt,
        feeKobo: r.viewing!.feeKobo,
        tenant: { userId: r.tenantId, name: personName(r.tenant), phone: r.tenant!.phoneNumber || null },
      })),
      latest: latest.map((v) => ({
        id: v.id,
        startsAt: v.startsAt,
        tenantName: personName(v.tenant),
        feeKobo: v.feeKobo,
        status: v.status,
        hostPayout: v.hostPayout,
        reported: reports.some((r) => r.viewingId === v.id),
      })),
    };
  }

  /** Staff note what they've done on a report, then decide. */
  async step(admin: Users, id: string, dto: ReportStepDto) {
    if (dto.step === 'confirm' || dto.step === 'not_confirmed') return this.decide(admin, id, dto.step === 'confirm', dto.answer?.trim() || null);
    const done = dto.step === 'called' ? 'calledAt' : 'talkedAt';
    const r = await this.reports.findOneBy({ id });
    if (!r) throw new NotFoundException('Report not found');
    if (r.status !== ReportStatus.OPEN) throw new BadRequestException('This report is already decided');
    if (!r[done]) await this.reports.update({ id, status: ReportStatus.OPEN }, { [done]: new Date() });
    return { ok: true };
  }

  private async decide(admin: Users, id: string, confirmed: boolean, answer: string | null) {
    if (!confirmed && !answer) throw new BadRequestException('Tell the tenant why');
    // Locked until it's saved, so two people deciding at once can't refund twice.
    const { report, viewing } = await this.ds.transaction(async (m) => {
      const lock = { mode: 'pessimistic_write' } as const;
      const r = await m.findOne(ChargeReport, { where: { id }, lock });
      if (!r) throw new NotFoundException('Report not found');
      if (r.status !== ReportStatus.OPEN) throw new BadRequestException('This report is already decided');
      if (!r.calledAt || !r.talkedAt) throw new BadRequestException('Talk to the tenant, and to the landlord or agent, before you decide');
      const v = await m.findOneOrFail(Viewing, { where: { id: r.viewingId }, lock });
      if (confirmed && this.canRefund(v)) {
        await this.refund(v);
        v.refundedAt = new Date();
        if (v.hostPayout !== HostPayout.PAID) v.hostPayout = HostPayout.REFUNDED;
        await m.save(Viewing, v);
        r.refundedKobo = v.feeKobo;
      }
      r.status = confirmed ? ReportStatus.CONFIRMED : ReportStatus.NOT_CONFIRMED;
      r.answer = answer;
      r.decidedAt = new Date();
      r.decidedBy = admin.id;
      return { report: await m.save(ChargeReport, r), viewing: v };
    });
    void this.news.chargeReportDecided(viewing.id, confirmed, report.refundedKobo);
    if (confirmed) void this.warnOwners(report.propertyId, viewing.hostPayout === HostPayout.REFUNDED);
    return { ok: true };
  }

  /** Not if it's already gone back to them, or came off a service fee they paid. */
  private canRefund(v: Viewing) {
    return v.feeKobo > 0 && !!v.paidAt && !v.refundedAt && !v.creditUsedByPaymentId;
  }

  private async refund(v: Viewing) {
    if (!v.paystackTransactionId) return;
    try {
      await this.paystack.refund(v.paystackTransactionId);
    } catch (err) {
      this.logger.error(`Refund failed for viewing ${v.id}: ${(err as Error).message}`);
      throw new BadRequestException('The refund could not be started, so nothing was decided. Try again.');
    }
  }

  private async warnOwners(propertyId: string, feeBack: boolean) {
    try {
      await this.hosts.tellOwners(propertyId, 'A warning about money at inspections', [
        "We looked into a report that a tenant was asked for money at an inspection of your home, and we've confirmed it.",
        "Tenants only ever pay for inspections on TuCasa. Nobody at the home, including a caretaker or gateman, can ask them for money. If it happens again, we may take the home down.",
        ...(feeBack ? ['That inspection fee went back to the tenant, so it is not in your payouts.'] : []),
      ]);
    } catch (err) {
      this.logger.error(`Could not warn the landlord of ${propertyId}: ${(err as Error).message}`);
    }
  }
}
