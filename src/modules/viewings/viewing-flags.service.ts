import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, IsNull, MoreThanOrEqual, Not, Repository } from 'typeorm';
import { Users } from '@database/entities';
import { Booking } from '@entities/booking/booking.entity';
import { Property, PropertyStatus } from '@entities/property/property.entity';
import { Payment, PaymentStatus } from '@entities/payments';
import { FlagReason, FlagStatus, HostPayout, PropertyFlag, Viewing, ViewingStatus } from '@entities/viewing/viewing.entity';
import { ChargeReport, ReportStatus } from '@entities/viewing/charge-report.entity';
import { addWorkingDays } from '@/common/utils/working-days';
import { MailService } from '@/modules/mail/mail.service';
import { tellLeads } from '@/modules/staff/tell-staff';
import { theHome } from '@/modules/notifications/notification-words';
import { TenantNewsService } from '@/modules/notifications/tenant-news.service';
import { PaystackService } from '@/modules/providers/paystack/paystack.service';
import { FLAG_DAYS, LOOK_AGAIN_DAYS, shouldFlag } from './viewing-rules';
import { takenDownHomes } from './taken-down';
import { homeLabel, DAY } from './viewing-words';
import { AdminFlagDecisionDto } from '@/common/dto/viewing.dto';
import { ViewingHostsService } from './viewing-hosts.service';
import { ViewingMoneyService } from './viewing-money.service';

/** Homes something may be wrong with: raising a flag, and what staff decide. */
@Injectable()
export class ViewingFlagsService {
  constructor(
    @InjectRepository(Viewing) private readonly viewings: Repository<Viewing>,
    @InjectRepository(PropertyFlag) private readonly flags: Repository<PropertyFlag>,
    @InjectRepository(Property) private readonly properties: Repository<Property>,
    @InjectRepository(Payment) private readonly payments: Repository<Payment>,
    private readonly paystack: PaystackService,
    private readonly mail: MailService,
    private readonly news: TenantNewsService,
    private readonly hosts: ViewingHostsService,
    private readonly money: ViewingMoneyService,
  ) {}

  /** The home's flag while it's open, or for 30 days after the decision. One that found nothing doesn't hide one that keeps the home down. */
  async latestFlag(propertyId: string) {
    const flags = await this.flags.find({ where: { propertyId }, order: { createdAt: 'DESC' } });
    const shown = flags.filter((f) => f.status === FlagStatus.OPEN || f.status === FlagStatus.UNDER_REVIEW || (f.decidedAt && Date.now() - f.decidedAt.getTime() < 30 * DAY));
    return shown.find((f) => f.status !== FlagStatus.CLEARED) ?? shown[0] ?? null;
  }

  /** What the landlord and agent may know about it: never who reported them, or the staff's notes. */
  async flagForHost(flag: PropertyFlag, userId: string) {
    const { propertyId } = flag;
    const [held, paidCount, reports] = await Promise.all([
      this.viewings.find({ where: { propertyId, hostPayout: HostPayout.HELD }, select: { id: true, hostShareKobo: true } }),
      this.viewings.count({ where: { propertyId, paidAt: MoreThanOrEqual(new Date(Date.now() - FLAG_DAYS * DAY)) } }),
      this.flags.manager.count(ChargeReport, { where: { propertyId, createdAt: MoreThanOrEqual(new Date(flag.createdAt.getTime() - DAY)) } }),
    ]);
    return {
      status: flag.status,
      reason: flag.reason,
      decideBy: flag.decideBy,
      decidedAt: flag.decidedAt,
      createdAt: flag.createdAt,
      reports,
      paidCount,
      heldKobo: held.reduce((sum, v) => sum + v.hostShareKobo, 0),
      settledKobo: flag.settledKobo,
      settledCount: flag.settledCount,
      askedAgainAt: flag.askedAgainAt,
      lookedAgainAt: flag.lookedAgainAt,
      askAgainBy: flag.status === FlagStatus.UPHELD && !flag.askedAgainAt && flag.decidedAt ? new Date(flag.decidedAt.getTime() + LOOK_AGAIN_DAYS * DAY) : null,
      answers: flag.answers.map((a) => ({ name: a.name, isYou: a.userId === userId, text: a.text, at: a.at })),
    };
  }

  async checkFlag(propertyId: string) {
    const since = new Date(Date.now() - FLAG_DAYS * DAY);
    const paidCount = await this.viewings.count({ where: { propertyId, paidAt: MoreThanOrEqual(since) } });
    const rented = await this.payments
      .createQueryBuilder('p')
      .innerJoin(Booking, 'b', 'b.id = p.bookingId')
      .where('b.propertyId = :propertyId', { propertyId })
      .andWhere('p.status = :s', { s: PaymentStatus.SUCCESS })
      .andWhere('p.paidAt >= :since', { since })
      .getCount();
    if (shouldFlag(paidCount, rented > 0)) await this.raiseFlag(propertyId, FlagReason.MANY_VIEWINGS, null);
  }

  /** Holds payouts and tells the landlord and agent; the home stays live. */
  async raiseFlag(propertyId: string, reason: FlagReason, viewingId: string | null) {
    if (await this.money.openFlag(propertyId)) return;
    const flag = await this.flags.save(this.flags.create({ propertyId, reason, viewingId }));
    await this.viewings.update({ propertyId, hostPayout: HostPayout.DUE }, { hostPayout: HostPayout.HELD });
    const why =
      reason === FlagReason.EXTRA_CHARGE
        ? 'A tenant reported being asked for money at an inspection.'
        : 'This home has had 8 or more paid inspections in 30 days without being rented.';
    void this.hosts.tellOwners(propertyId, 'A home on your account has been flagged', [
      why,
      'Inspection payouts for this home are on hold while TuCasa looks into it. The home stays live.',
    ]);
    void this.tellStaffOfFlag(propertyId, flag.id, why);
  }

  private async tellStaffOfFlag(propertyId: string, flagId: string, why: string) {
    const home = await this.properties.findOne({ where: { id: propertyId } }).catch(() => null);
    if (home) await tellLeads(this.flags.manager, this.mail, home.zoneId, `Flag raised: ${theHome(home)}`, [why, 'Give it to someone in your zone.'], `/flagged/${flagId}`, 'staff_flag');
  }

  // ─── What staff do ───────────────────────────────────────

  async adminFlags(status?: FlagStatus) {
    const rows = await this.flags.find({
      where: status ? { status } : {},
      relations: ['property'],
      order: { createdAt: 'DESC' },
    });
    const out: any[] = [];
    for (const f of rows) {
      const held = await this.viewings.find({ where: { propertyId: f.propertyId, hostPayout: HostPayout.HELD } });
      out.push({
        ...f,
        property: { id: f.property.id, label: homeLabel(f.property), status: f.property.status },
        heldKobo: held.reduce((a, v) => a + v.hostShareKobo, 0),
        heldCount: held.length,
      });
    }
    return out;
  }

  /** Staff take a home down themselves, whether or not it was already flagged. */
  async takeDown(admin: Users, propertyId: string, note: string): Promise<void> {
    const latest = await this.latestFlag(propertyId);
    if (latest?.status === FlagStatus.UNDER_REVIEW || latest?.status === FlagStatus.UPHELD) return;
    const open = latest?.status === FlagStatus.OPEN ? latest : await this.flags.save(this.flags.create({ propertyId, reason: FlagReason.NOT_AS_LISTED, status: FlagStatus.OPEN }));
    await this.adminDecide(admin, open.id, { action: 'take_down', note });
  }

  /** The home is being removed from TuCasa: upcoming inspections close and tenants get held fees back. */
  async closeForGood(admin: Users, propertyId: string, note: string): Promise<void> {
    await this.money.closeAll({ propertyId }, 'This home is no longer on TuCasa', () => true, 'host');
    const latest = await this.latestFlag(propertyId);
    const flag = latest && latest.status !== FlagStatus.CLEARED ? latest : this.flags.create({ propertyId, reason: FlagReason.NOT_AS_LISTED, settledCount: 0, settledKobo: 0 });
    await this.giveHeldFeesBack(flag);
    await this.flags.save(Object.assign(flag, { status: FlagStatus.UPHELD, adminNote: note, decidedBy: admin.id, decidedAt: new Date() }));
  }

  /** Take down for review, put back live (send payouts), or keep down (refund tenants). */
  async adminDecide(admin: Users, flagId: string, dto: AdminFlagDecisionDto) {
    const flag = await this.flags.findOne({ where: { id: flagId }, relations: ['property'] });
    if (!flag) throw new NotFoundException('Flag not found');
    const property = flag.property;
    if (flag.status === FlagStatus.CLEARED) throw new BadRequestException('This one is already decided');
    if (flag.status === FlagStatus.UPHELD) return this.lookAgain(flag, dto);
    if (dto.action !== 'take_down' && (await this.flags.manager.existsBy(ChargeReport, { propertyId: property.id, status: ReportStatus.OPEN })))
      throw new BadRequestException('Decide on the reports from tenants first');
    // Someone living there keeps their home, whatever happens to the listing.
    const list = (status: PropertyStatus) => {
      if (property.status !== PropertyStatus.RENTED) property.status = status;
    };
    flag.adminNote = dto.note ?? flag.adminNote;
    if (dto.action === 'take_down') {
      if (flag.status !== FlagStatus.OPEN) throw new BadRequestException('Only open flags can be taken down');
      flag.status = FlagStatus.UNDER_REVIEW;
      flag.decideBy = addWorkingDays(new Date(), 5);
      list(PropertyStatus.INACTIVE);
      await this.closeBooked(property.id);
    } else if (dto.action === 'restore') {
      // Only a home we took down goes back up; a landlord may have hidden it themselves.
      if (flag.status === FlagStatus.UNDER_REVIEW) {
        list(PropertyStatus.PUBLISHED);
        // Staff put it back up, so an older decision to keep it down is over too.
        await this.flags.update({ propertyId: property.id, status: FlagStatus.UPHELD }, { status: FlagStatus.CLEARED });
      }
      flag.status = FlagStatus.CLEARED;
      // A missed visit staff are still looking into stays on hold.
      const settled = { propertyId: property.id, hostPayout: HostPayout.HELD };
      const free = await this.viewings.find({ where: [{ ...settled, disputedAt: IsNull() }, { ...settled, disputeClosedAt: Not(IsNull()) }], select: { id: true, hostShareKobo: true } });
      if (free.length) await this.viewings.update({ id: In(free.map((v) => v.id)) }, { hostPayout: HostPayout.DUE });
      flag.settledCount = free.length;
      flag.settledKobo = free.reduce((sum, v) => sum + v.hostShareKobo, 0);
    } else {
      flag.status = FlagStatus.UPHELD;
      list(PropertyStatus.INACTIVE);
      await this.giveHeldFeesBack(flag);
    }
    if (dto.action !== 'take_down') {
      flag.decidedAt = new Date();
      flag.decidedBy = admin.id;
    }
    await this.properties.save(property);
    const saved = await this.flags.save(flag);
    const home = homeLabel(property);
    const said = dto.message?.trim() ? [dto.message.trim()] : [];
    if (dto.action === 'take_down')
      void this.hosts.tellOwners(property.id, `We've taken ${home} down for review`, [
        "Tenants can't find or book it while we look into it, and its payouts stay on hold. Your other homes aren't affected.",
        'Inspections still to come are cancelled, and tenants get their fees back.',
        ...said,
        "Tell us your side on the home's page. We decide within 5 working days.",
      ]);
    else if (dto.action === 'restore')
      void this.hosts.tellOwners(property.id, `We've finished looking into ${home}`, ["We found nothing wrong. Any payouts that were on hold are on their way.", ...said]);
    else
      void this.hosts.tellOwners(property.id, `${home} stays down`, [
        'We confirmed that something was wrong with its inspections, so tenants got their inspection fees back.',
        ...said,
        `If you think we got this wrong, ask us to look again within ${LOOK_AGAIN_DAYS} days on the home's page.`,
      ]);
    return saved;
  }

  /** The second look its landlord or agent asked for: back live, or down for good. The refunds stand either way. */
  private async lookAgain(flag: PropertyFlag, dto: AdminFlagDecisionDto) {
    if (!flag.askedAgainAt || flag.lookedAgainAt || dto.action === 'take_down') throw new BadRequestException('This one is already decided');
    const { property } = flag;
    const home = homeLabel(property);
    flag.lookedAgainAt = new Date();
    flag.adminNote = dto.note ?? flag.adminNote;
    if (dto.action === 'restore') {
      flag.status = FlagStatus.CLEARED;
      flag.decidedAt = new Date();
      flag.settledKobo = flag.settledCount = 0;
    }
    const saved = await this.flags.save(flag);
    // Something else may still be keeping it down.
    const stillDown = dto.action === 'restore' && (await takenDownHomes(this.flags.manager, [property.id])).size > 0;
    if (dto.action === 'restore' && !stillDown && property.status === PropertyStatus.INACTIVE) await this.properties.update({ id: property.id }, { status: PropertyStatus.PUBLISHED });
    if (stillDown) void this.hosts.tellOwners(property.id, `We've looked at ${home} again`, ['We agree with you about this one, but the home stays down while we look into something else.']);
    else if (dto.action === 'restore') void this.hosts.tellOwners(property.id, `${home} is live again`, ["We looked again and agree with you. Tenants can find and book it."]);
    else void this.hosts.tellOwners(property.id, `${home} stays down`, ["We looked again and our decision hasn't changed."]);
    return saved;
  }

  /** Nobody travels to a home we've taken down: visits still to come close, and paid ones are refunded. */
  private async closeBooked(propertyId: string) {
    const ahead = { propertyId, startsAt: MoreThanOrEqual(new Date()) };
    const expecting = await this.viewings.find({ where: { ...ahead, status: In([ViewingStatus.REQUESTED, ViewingStatus.CONFIRMED]) }, select: { id: true } });
    await this.money.closeAll(ahead, 'TuCasa took this home down', () => true);
    for (const v of expecting) void this.news.inspectionCancelledByTuCasa(v.id);
  }

  private async giveHeldFeesBack(flag: PropertyFlag) {
    const held = await this.viewings.find({ where: { propertyId: flag.propertyId, hostPayout: HostPayout.HELD } });
    for (const v of held) {
      const owed = await this.money.feeOwed(v);
      // Marked first, so the same fee can't go back twice.
      const { affected } = await this.viewings.update(
        { id: v.id, hostPayout: HostPayout.HELD, creditUsedByPaymentId: v.creditUsedByPaymentId ?? IsNull() },
        owed ? { hostPayout: HostPayout.REFUNDED, refundedAt: new Date() } : { hostPayout: HostPayout.NONE },
      );
      if (!affected || !owed) continue;
      if (v.paystackTransactionId)
        await this.paystack.refund(v.paystackTransactionId).catch(async (err) => {
          await this.viewings.update({ id: v.id }, { hostPayout: HostPayout.HELD, refundedAt: null });
          throw err;
        });
      void this.news.inspectionFeeBack(v.id);
      flag.settledCount += 1;
      flag.settledKobo += v.feeKobo;
    }
  }
}
