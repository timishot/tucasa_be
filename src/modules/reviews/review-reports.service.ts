import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { DataSource, In, IsNull, Not, Raw } from 'typeorm';
import { Role, Users } from '@database/entities';
import { Booking } from '@entities/booking/booking.entity';
import { Property } from '@entities/property/property.entity';
import { Review } from '@entities/review/review.entity';
import { ReviewReport, type ReportDecision } from '@entities/review/review-report.entity';
import { Viewing } from '@entities/viewing/viewing.entity';
import type { DecideReviewDto, ReportReviewDto } from '@/common/dto/review.dto';
import { personName } from '@/common/utils/format';
import { siteUrl } from '@/common/utils/site';
import { homeView } from '@/modules/agents/home-people.service';
import { MailService } from '@/modules/mail/mail.service';
import { theHome } from '@/modules/notifications/notification-words';
import { TenantNewsService } from '@/modules/notifications/tenant-news.service';
import { firstNameAndInitial } from './review-words';
import { ReviewsService } from './reviews.service';

const DUPLICATE = '23505';
const ANSWER: Record<ReportDecision, (name: string) => { subject: string; text: string }> = {
  kept: (n) => ({ subject: `Support kept ${n}'s review`, text: "It doesn't break the rules. Low ratings and honest complaints stay up. You can still reply to it." }),
  removed: (n) => ({ subject: `Support removed ${n}'s review`, text: "It broke the rules, so it no longer shows or counts towards your rating." }),
  hidden: (n) => ({ subject: `Support edited ${n}'s review`, text: 'We took out the personal details. The rest of the review stays up.' }),
};

/** Landlords report a review; Support keeps it, removes it or takes out personal details. */
@Injectable()
export class ReviewReportsService {
  private readonly logger = new Logger(ReviewReportsService.name);

  constructor(
    private readonly ds: DataSource,
    private readonly reviews: ReviewsService,
    private readonly news: TenantNewsService,
    private readonly mail: MailService,
  ) {}

  async report(user: Users, reviewId: string, dto: ReportReviewDto) {
    await this.reviews.ofLandlord(user, reviewId);
    try {
      await this.reports.insert({ reviewId, reportedBy: user.id, reason: dto.reason, note: dto.note || null });
    } catch (err) {
      if ((err as { code?: string }).code === DUPLICATE) throw new BadRequestException("You've already reported this review.");
      throw err;
    }
    return { reported: true };
  }

  /** For Support: what's waiting, oldest first, or what's been decided, newest first. */
  async list(closed: boolean, zones: string[] | null = null) {
    const rows = await this.reports.find({
      where: { decidedAt: closed ? Not(IsNull()) : IsNull(), ...(zones && { review: { propertyId: Raw((id) => `${id} IN (SELECT "id" FROM "property" WHERE "zoneId" = ANY(:zones))`, { zones }) } }) },
      relations: { review: true },
      order: closed ? { decidedAt: 'DESC' } : { createdAt: 'ASC' },
      take: 200,
    });
    const people = await this.people(rows.flatMap((r) => [r.reportedBy, r.review!.tenantUserId]));
    return rows.map((r) => ({
      id: r.id,
      body: r.review!.body,
      writtenBy: personName(people.get(r.review!.tenantUserId)) ?? 'Tenant',
      reportedBy: personName(people.get(r.reportedBy)) ?? 'Landlord',
      reason: r.reason,
      decision: r.decision,
      decidedAt: r.decidedAt,
      createdAt: r.createdAt,
    }));
  }

  async one(id: string) {
    const r = await this.find(id);
    const review = r.review!;
    const [people, home, visit, booking, before, original] = await Promise.all([
      this.people([r.reportedBy, review.tenantUserId, ...(r.decidedBy ? [r.decidedBy] : [])]),
      this.ds.getRepository(Property).findOne({ where: { id: review.propertyId }, relations: ['landlord', 'landlord.user'] }),
      review.viewingId ? this.ds.getRepository(Viewing).findOne({ where: { id: review.viewingId } }) : null,
      this.ds.getRepository(Booking).findOne({ where: { id: review.bookingId } }),
      this.reports.find({ where: { review: { tenantUserId: review.tenantUserId } }, relations: { review: true } }),
      this.ds.getRepository(Review).findOne({ where: { id: review.id }, select: { id: true, originalBody: true } }),
    ]);
    const host = visit && visit.hostUserId !== r.reportedBy ? (await this.people([visit.hostUserId])).get(visit.hostUserId) : null;
    const tenant = people.get(review.tenantUserId);
    return {
      id: r.id,
      reason: r.reason,
      note: r.note,
      createdAt: r.createdAt,
      reportedBy: personName(people.get(r.reportedBy)) ?? 'Landlord',
      decision: r.decision,
      decidedAt: r.decidedAt,
      decidedBy: r.decidedBy ? personName(people.get(r.decidedBy)) : null,
      warnedAt: r.warnedAt,
      home: homeView(home),
      /** Who the visit was with, or whose home it is. */
      about: { name: personName(host ?? home?.landlord?.user) ?? 'the landlord', isAgent: host?.role === Role.AGENT },
      review: {
        kind: review.kind,
        rating: review.rating,
        body: review.body,
        originalBody: original?.originalBody ?? null,
        reply: review.reply,
        repliedAt: review.repliedAt,
        createdAt: review.createdAt,
      },
      visit: visit && { startsAt: visit.startsAt, checkedInAt: visit.checkedInAt, withCode: visit.checkedInWithCode },
      movedIn: visit ? null : (booking?.moveInDate ?? null),
      tenant: {
        id: review.tenantUserId,
        name: personName(tenant) ?? 'Tenant',
        firstName: tenant?.firstName ?? 'the tenant',
        written: await this.ds.getRepository(Review).count({ where: { tenantUserId: review.tenantUserId } }),
        warnings: before.filter((x) => x.warnedAt && x.id !== r.id).length,
        reportsBefore: before.filter((x) => x.id !== r.id).length,
      },
    };
  }

  async decide(staff: Users, id: string, dto: DecideReviewDto) {
    const r = await this.find(id);
    const now = new Date();
    if (dto.decision === 'hidden' && dto.text === r.review!.body) throw new BadRequestException('Take the personal details out of the review first.');
    await this.ds.transaction(async (m) => {
      const { affected } = await m.update(ReviewReport, { id, decidedAt: IsNull() }, { decision: dto.decision, decidedAt: now, decidedBy: staff.id });
      if (!affected) throw new BadRequestException('Someone has already decided on this report.');
      if (dto.decision === 'removed') await m.update(Review, r.reviewId, { removedAt: now });
      if (dto.decision === 'hidden') await m.update(Review, r.reviewId, { originalBody: r.review!.body, body: dto.text });
    });
    void this.tellLandlord(r, dto.decision);
    if (dto.decision !== 'kept') void this.tellTenant(r, dto.decision);
    return this.one(id);
  }

  /** A warning goes to the tenant once for each report. */
  async warn(id: string) {
    const r = await this.find(id);
    const { affected } = await this.reports.update({ id, warnedAt: IsNull() }, { warnedAt: new Date() });
    if (!affected) throw new BadRequestException('They have already been warned about this review.');
    void this.quietly('warning', async () => {
      const home = theHome(await this.ds.getRepository(Property).findOneBy({ id: r.review!.propertyId }));
      const line = `Your review of ${home} breaks our review rules. Keep reviews honest and polite, and leave out personal details like addresses and phone numbers.`;
      await this.news.reviewNews(r.review!.tenantUserId, `warned:${r.id}`, line, true);
      const tenant = await this.ds.getRepository(Users).findOneByOrFail({ id: r.review!.tenantUserId });
      await this.mail.sendAgentNotice(tenant.email, 'About your review on TuCasa', [line], { url: `${siteUrl()}/help`, label: 'Help centre' });
    });
    return this.one(id);
  }

  private tellLandlord(r: ReviewReport, decision: ReportDecision) {
    return this.quietly('landlord', async () => {
      const people = await this.people([r.reportedBy, r.review!.tenantUserId]);
      const { subject, text } = ANSWER[decision](firstNameAndInitial(people.get(r.review!.tenantUserId)).split(' ')[0]);
      const to = people.get(r.reportedBy)?.email;
      if (to) await this.mail.sendAgentNotice(to, subject, [text], { url: `${siteUrl()}/landlord/reviews`, label: 'See your reviews' });
    });
  }

  private tellTenant(r: ReviewReport, decision: 'removed' | 'hidden') {
    return this.quietly('tenant', async () => {
      const home = theHome(await this.ds.getRepository(Property).findOneBy({ id: r.review!.propertyId }));
      await this.news.reviewNews(
        r.review!.tenantUserId,
        `decided:${r.id}`,
        decision === 'removed' ? `We took down your review of ${home} because it breaks our review rules.` : `We took personal details out of your review of ${home}. The rest is still up.`,
      );
    });
  }

  private get reports() {
    return this.ds.getRepository(ReviewReport);
  }

  private async find(id: string) {
    const r = await this.reports.findOne({ where: { id }, relations: { review: true } });
    if (!r) throw new NotFoundException('Report not found');
    return r;
  }

  private async people(ids: string[]) {
    const rows = ids.length ? await this.ds.getRepository(Users).find({ where: { id: In([...new Set(ids)]) } }) : [];
    return new Map(rows.map((u) => [u.id, u]));
  }

  private async quietly(who: string, work: () => Promise<void>) {
    try {
      await work();
    } catch (err) {
      this.logger.error(`Review report: ${who} not told: ${(err as Error).message}`);
    }
  }
}
