import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { InjectRepository } from '@nestjs/typeorm';
import { Between, In, IsNull, LessThanOrEqual, Not, Repository } from 'typeorm';
import { Property, PropertyStatus } from '@entities/property/property.entity';
import { OPEN_VISIT, SiteVisit, SiteVisitStatus as S, type CancelReason } from '@entities/site-visit/site-visit.entity';
import { addDays, todayInLagos } from '@/modules/booking/tenancy';
import { ListingVisitService } from './listing-visit.service';
import { ListingFlowService } from '@/modules/properties/listing-flow.service';
import { VisitNoticesService } from './visit-notices.service';
import { at, GIVE_UP_MS, notConfirmed, NUDGE_DAYS, timeIn } from './visit-rules';
import { waitsForVisit } from './site-visits.service';

const DAY = 86_400_000;

/** Reminders around visits, and tidying up the ones that can't happen. */
@Injectable()
export class VisitSweepService {
  private readonly logger = new Logger(VisitSweepService.name);

  constructor(
    @InjectRepository(SiteVisit) private readonly visits: Repository<SiteVisit>,
    @InjectRepository(Property) private readonly homes: Repository<Property>,
    private readonly notices: VisitNoticesService,
    private readonly listings: ListingFlowService,
    private readonly listingVisits: ListingVisitService,
  ) {}

  @Cron('*/10 * * * *', { name: 'site-visits-sweep' })
  async sweep(): Promise<void> {
    for (const step of [this.checked, this.gone, this.giveUp, this.askAgain, this.dayBefore, this.hourBefore, this.nudge]) {
      try {
        await step.call(this);
      } catch (err) {
        this.logger.error(`Site visits: ${(err as Error).message}`);
      }
    }
  }

  private async checked() {
    await this.listings.sendChecked();
    await this.listingVisits.sendPassed();
  }

  /** Marks something as sent before sending it, so it never goes twice. */
  private async once(v: SiteVisit, changes: Partial<SiteVisit>, still: object): Promise<boolean> {
    return !!(await this.visits.update({ id: v.id, status: v.status, ...still }, changes as object)).affected;
  }

  private async end(v: SiteVisit, cancelReason: CancelReason): Promise<boolean> {
    return this.once(v, { status: S.CANCELLED, cancelReason, endedAt: new Date() }, {});
  }

  /** The home was withdrawn, deleted or went live another way. */
  private async gone() {
    const open = await this.visits.find({ where: { status: In([S.SUGGESTED, S.BOOKED]) }, relations: ['property'] });
    for (const v of open) if (!waitsForVisit(v.property!) && (await this.end(v, 'home_gone'))) await this.notices.staffFreed(v, 'The home is no longer waiting for a check.');
  }

  private async giveUp() {
    const soon = new Date(Date.now() + GIVE_UP_MS);
    const [stuck, late, booked] = await Promise.all([
      this.visits.find({ where: { status: S.BOOKED, toMoveSince: Not(IsNull()), startsAt: LessThanOrEqual(soon) } }),
      this.visits.find({ where: { status: S.SUGGESTED, suggestedDay: LessThanOrEqual(todayInLagos()) } }),
      this.visits.find({ where: { status: S.BOOKED, startsAt: LessThanOrEqual(soon) }, relations: ['property'] }),
    ]);
    for (const v of [...stuck, ...late]) if (await this.end(v, 'nobody_free')) await this.notices.nobodyFree(v);
    for (const v of booked) if (v.property!.forLandlordSince && (await this.end(v, 'not_approved'))) await this.notices.notApproved(v);
  }

  private async askAgain() {
    const now = new Date();
    const rows = await this.visits.find({ where: { status: S.BOOKED, gotItAt: IsNull(), nudgedAt: IsNull(), toMoveSince: IsNull() } });
    for (const v of rows) if (notConfirmed(v, now) && (await this.once(v, { nudgedAt: now }, { gotItAt: IsNull(), nudgedAt: IsNull() }))) await this.notices.notConfirmed(v);
  }

  /** From six in the evening. */
  private async dayBefore() {
    const now = new Date();
    if (timeIn(now) < '18:00') return;
    const day = addDays(todayInLagos(), 1);
    const rows = await this.visits.find({ where: { status: S.BOOKED, dayBeforeToldAt: IsNull(), toMoveSince: IsNull(), startsAt: Between(at(day, '00:00'), at(day, '23:59')) } });
    for (const v of rows) if (await this.once(v, { dayBeforeToldAt: now }, { dayBeforeToldAt: IsNull() })) await this.notices.dayBefore(v);
  }

  private async hourBefore() {
    const now = new Date();
    const rows = await this.visits.find({ where: { status: S.BOOKED, hourBeforeToldAt: IsNull(), toMoveSince: IsNull(), startsAt: Between(now, new Date(now.getTime() + 3_600_000)) } });
    for (const v of rows) if (await this.once(v, { hourBeforeToldAt: now }, { hourBeforeToldAt: IsNull() })) await this.notices.hourBefore(v);
  }

  /** Sent, but no visit time, or still waiting for the landlord to look. After 2 days, then 5. */
  private async nudge() {
    const due = (since: Date | null, sent: number) => !!since && sent < NUDGE_DAYS.length && Date.now() - since.getTime() >= NUDGE_DAYS[sent] * DAY;
    const homes = await this.homes.find({
      where: [
        { status: PropertyStatus.DRAFT, listForMe: Not(IsNull()), filledAt: IsNull(), sentAt: LessThanOrEqual(new Date(Date.now() - NUDGE_DAYS[0] * DAY)), removedAt: IsNull() },
        { status: PropertyStatus.PENDING, sentAt: LessThanOrEqual(new Date(Date.now() - NUDGE_DAYS[0] * DAY)), removedAt: IsNull() },
        { status: PropertyStatus.DRAFT, forLandlordSince: LessThanOrEqual(new Date(Date.now() - NUDGE_DAYS[0] * DAY)), removedAt: IsNull() },
      ],
    });
    for (const p of homes) {
      if (p.forLandlordSince) {
        if (!due(p.forLandlordSince, p.landlordNudges)) continue;
        const done = await this.homes.update({ id: p.id, landlordNudges: p.landlordNudges }, { landlordNudges: p.landlordNudges + 1 });
        if (done.affected) await this.listings.remindLandlord(p.id, p.landlordNudges + 1);
        continue;
      }
      if (!due(p.sentAt, p.visitNudges)) continue;
      const last = await this.visits.findOne({ where: { propertyId: p.id }, order: { createdAt: 'DESC' } });
      if (last && (OPEN_VISIT.includes(last.status) || (last.status === S.DONE && !p.changesNeedVisit))) continue;
      const done = await this.homes.update({ id: p.id, visitNudges: p.visitNudges }, { visitNudges: p.visitNudges + 1 });
      if (done.affected) await this.notices.pickATime(p.id, p.visitNudges + 1);
    }
  }
}
