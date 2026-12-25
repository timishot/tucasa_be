import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { DataSource, In, IsNull, Not } from 'typeorm';
import { Users } from '@database/entities';
import { Booking, BookingStatus } from '@entities/booking/booking.entity';
import { Landlord } from '@entities/landlord/landlord.entity';
import { MoveOut } from '@entities/moving-out/move-out.entity';
import { Payment, PaymentStatus } from '@entities/payments';
import { Property, PropertyStatus } from '@entities/property/property.entity';
import { Review } from '@entities/review/review.entity';
import { ReviewReport } from '@entities/review/review-report.entity';
import { MissedVisit } from '@entities/viewing/missed-visit.entity';
import { Viewing, ViewingStatus } from '@entities/viewing/viewing.entity';
import type { StayReviewDto, VisitReviewDto } from '@/common/dto/review.dto';
import { stayOf } from '@/modules/booking/tenancy';
import { LivingService } from '@/modules/living/living.service';
import { stayReviewDue, visitReviewDue } from './review-rules';
import { firstNameAndInitial, scoresOf, whenReviewed } from './review-words';

/** The most reviews one page of a home shows. */
const MAX_SHOWN = 100;
/** How long a landlord sees what Support decided about a review they reported. */
const ANSWER_SHOWN_MS = 14 * 86_400_000;
const UNIQUE_VIOLATION = '23505';

type HomeFacts = Pick<Property, 'id' | 'listingType' | 'lga'>;

/** Tenants' reviews: writing them, and showing them on homes and to landlords. */
@Injectable()
export class ReviewsService {
  constructor(
    private readonly ds: DataSource,
    private readonly living: LivingService,
  ) {}

  // ─── Tenants ─────────────────────────────────────────────

  async reviewVisit(user: Users, { viewingId, ...given }: VisitReviewDto) {
    const v = await this.ds.getRepository(Viewing).findOne({ where: { id: viewingId, tenantId: user.id } });
    if (!v) throw new NotFoundException("We couldn't find that inspection.");
    if (v.status !== ViewingStatus.DONE) throw new ForbiddenException("You can rate a visit once you've seen the home.");
    if (!visitReviewDue(v.startsAt, new Date())) throw new ForbiddenException('This visit is too long ago to rate.');
    return this.post({ ...given, kind: 'visit', viewingId, bookingId: v.bookingId, propertyId: v.propertyId, tenantUserId: user.id });
  }

  async reviewStay(user: Users, { bookingId, ...given }: StayReviewDto) {
    const b = await this.ds.getRepository(Booking).findOne({ where: { id: bookingId, userId: user.id }, relations: ['property'] });
    if (!b) throw new NotFoundException("We couldn't find that booking.");
    if (!(await this.paidFor([b.id])).has(b.id) || b.status === BookingStatus.CANCELLED) throw new ForbiddenException("You can review a home after you've paid for it.");
    const kind = await this.dueFor(b);
    if (!kind) throw new ForbiddenException('You can review a home after your first month there.');
    const saved = await this.post({ ...given, kind, viewingId: null, bookingId, propertyId: b.propertyId, tenantUserId: user.id });
    void this.living.settle(b.propertyId);
    return saved;
  }

  /** What they've written, and what they can review now. */
  async mine(user: Users) {
    const [written, bookings, visits] = await Promise.all([
      this.ds.getRepository(Review).find({ where: { tenantUserId: user.id }, order: { createdAt: 'DESC' } }),
      this.ds.getRepository(Booking).find({ where: { userId: user.id, status: Not(BookingStatus.CANCELLED) }, relations: ['property'] }),
      this.ds.getRepository(Viewing).find({ where: { tenantId: user.id, status: ViewingStatus.DONE } }),
    ]);
    const paid = await this.paidFor(bookings.map((b) => b.id));
    const stays = await Promise.all(bookings.filter((b) => paid.has(b.id)).map(async (b) => ({ kind: await this.dueFor(b), bookingId: b.id, viewingId: null as string | null })));
    const now = new Date();
    return {
      written: written.map(({ id, kind, bookingId, viewingId, rating, accuracy, responsiveness, punctuality, repairs, light, rain, water, safe, body, reply, removedAt, createdAt }) => ({
        id, kind, bookingId, viewingId, rating, accuracy, responsiveness, punctuality, repairs, light, rain, water, safe, body, reply, removed: !!removedAt, createdAt,
      })),
      due: [
        ...visits.filter((v) => visitReviewDue(v.startsAt, now)).map((v) => ({ kind: 'visit' as const, bookingId: v.bookingId, viewingId: v.id })),
        ...stays.filter((s) => s.kind),
      ].filter((d) => !written.some((r) => (d.viewingId ? r.viewingId === d.viewingId : r.bookingId === d.bookingId && r.kind === d.kind))),
    };
  }

  private async dueFor(b: Booking) {
    const leaving = await this.ds.getRepository(MoveOut).findOne({ where: { bookingId: b.id } });
    return stayReviewDue({ ...stayOf(b), renewed: !!b.renewedFromId, leftOn: leaving?.lastDay }, new Date());
  }

  private async post(review: Partial<Review>) {
    try {
      return await this.ds.getRepository(Review).save(this.ds.getRepository(Review).create(review));
    } catch (err) {
      if ((err as { code?: string }).code === UNIQUE_VIOLATION) throw new BadRequestException("You've already posted this review.");
      throw err;
    }
  }

  private async paidFor(bookingIds: string[]): Promise<Set<string>> {
    if (!bookingIds.length) return new Set();
    const rows = await this.ds.getRepository(Payment).find({ where: { bookingId: In(bookingIds), status: PaymentStatus.SUCCESS }, select: { id: true, bookingId: true } });
    return new Set(rows.map((p) => p.bookingId));
  }

  // ─── Showing them ────────────────────────────────────────

  /**
   * What tenants say about the landlord of a home, across all their homes.
   * Public, so it never says who a tenant is beyond a first name and initial.
   */
  async forHome(id: string) {
    const properties = this.ds.getRepository(Property);
    const home = await properties.findOne({ where: { id }, select: ['id', 'landlordId', 'status', 'verifiedAt'] });
    if (!home || ![PropertyStatus.PUBLISHED, PropertyStatus.RENTED].includes(home.status)) throw new NotFoundException('Property not found');
    const homes = new Map((await properties.find({ where: { landlordId: home.landlordId }, select: ['id', 'title', 'listingType', 'lga'] })).map((h) => [h.id, h]));
    const rows = await this.about([...homes.keys()]);
    // This home's own reviews first: they say the most about it.
    const shown = [...rows.filter((r) => r.propertyId === id), ...rows.filter((r) => r.propertyId !== id)].slice(0, MAX_SHOWN);
    const { who, movedIn } = await this.behind(shown);
    return {
      ...scoresOf(rows, await this.missedAt([...homes.keys()])),
      homes: new Set(rows.map((r) => r.propertyId)).size,
      thisHome: { count: rows.filter((r) => r.propertyId === id).length, checkedAt: home.verifiedAt ?? null },
      items: shown.map((r) => {
        const h = homes.get(r.propertyId);
        return {
          id: r.id,
          name: firstNameAndInitial(who.get(r.tenantUserId)),
          rating: r.rating,
          when: whenReviewed(r.kind, movedIn.get(r.bookingId), r.createdAt),
          /** Set when the review is about another of the landlord's homes. */
          otherHome: r.propertyId === id ? null : { title: h?.title ?? null, listingType: h?.listingType ?? null, lga: h?.lga ?? null },
          body: r.body,
          reply: r.reply,
        };
      }),
    };
  }

  /** Each landlord's rating across their homes, for the cards on a list of homes. */
  async ratings(landlordIds: string[]): Promise<Map<string, { rating: number; count: number }>> {
    if (!landlordIds.length) return new Map();
    const rows: { landlordId: string; rating: string; count: number }[] = await this.ds.query(
      `SELECT p."landlordId", round(avg(r."rating"), 1) AS "rating", count(*)::int AS "count"
         FROM "review" r JOIN "property" p ON p."id" = r."propertyId"
        WHERE r."removedAt" IS NULL AND p."landlordId" = ANY($1) GROUP BY 1`,
      [[...new Set(landlordIds)]],
    );
    return new Map(rows.map((r) => [r.landlordId, { rating: Number(r.rating), count: r.count }]));
  }

  /** The signed-in landlord's rating and reviews, newest first, with what Support said about any they reported. */
  async forLandlord(user: Users) {
    const homes = await this.homesOf(user.id);
    const ids = [...homes.keys()];
    if (!ids.length) return { ...scoresOf([], 0), items: [], answers: [] };
    const all = await this.ds.getRepository(Review).find({ where: { propertyId: In(ids) }, order: { createdAt: 'DESC' } });
    const rows = all.filter((r) => !r.removedAt);
    const [{ who, movedIn }, reports] = await Promise.all([
      this.behind(all),
      this.ds.getRepository(ReviewReport).find({ where: { reviewId: In(all.map((r) => r.id)) } }),
    ]);
    const report = new Map<string, ReviewReport>(reports.map((r) => [r.reviewId, r]));
    const name = (r: Review) => firstNameAndInitial(who.get(r.tenantUserId));
    return {
      ...scoresOf(rows, await this.missedAt(ids)),
      items: rows.map((r) => ({
        id: r.id,
        rating: r.rating,
        when: whenReviewed(r.kind, movedIn.get(r.bookingId), r.createdAt),
        body: r.body,
        reply: r.reply,
        createdAt: r.createdAt,
        reported: report.has(r.id) ? (report.get(r.id)!.decision ?? 'waiting') : null,
        tenant: { name: name(r), image: who.get(r.tenantUserId)?.image ?? null },
        home: homes.get(r.propertyId)!,
      })),
      answers: reports
        .filter((x) => x.decidedAt && x.decidedAt.getTime() > Date.now() - ANSWER_SHOWN_MS)
        .map((x) => ({ id: x.id, reviewId: x.reviewId, decision: x.decision, name: name(all.find((r) => r.id === x.reviewId)!) })),
    };
  }

  /** The landlord answers a review. Shown under it; can be changed. */
  async reply(user: Users, id: string, reply: string) {
    const r = await this.ofLandlord(user, id);
    await this.ds.getRepository(Review).update(id, { reply, repliedAt: new Date() });
    return { id: r.id, reply };
  }

  /** A review of one of the landlord's homes that still shows. */
  async ofLandlord(user: Users, id: string): Promise<Review> {
    const r = await this.ds.getRepository(Review).findOne({ where: { id, removedAt: IsNull() } });
    if (!r || !(await this.homesOf(user.id)).has(r.propertyId)) throw new NotFoundException('That review is gone.');
    return r;
  }

  private async homesOf(userId: string): Promise<Map<string, HomeFacts>> {
    const landlord = await this.ds.getRepository(Landlord).findOne({ where: { userId } });
    if (!landlord) return new Map();
    const homes = await this.ds.getRepository(Property).find({ where: { landlordId: landlord.id }, select: ['id', 'title', 'listingType', 'lga'] });
    return new Map(homes.map(({ id, listingType, lga }) => [id, { id, listingType, lga }]));
  }

  private about(propertyIds: string[]) {
    return this.ds.getRepository(Review).find({ where: { propertyId: In(propertyIds), removedAt: IsNull() }, order: { createdAt: 'DESC' } });
  }

  /** Visits to these homes that the landlord or their agent certainly missed. */
  private missedAt(propertyIds: string[]) {
    return this.ds.getRepository(MissedVisit).count({ where: { countedAt: Not(IsNull()), viewing: { propertyId: In(propertyIds) } }, relations: { viewing: true } });
  }

  private async behind(rows: Review[]) {
    if (!rows.length) return { who: new Map<string, Users>(), movedIn: new Map<string, Date>() };
    const [people, bookings] = await Promise.all([
      this.ds.getRepository(Users).find({ where: { id: In(rows.map((r) => r.tenantUserId)) }, select: ['id', 'firstName', 'lastName', 'image'] }),
      this.ds.getRepository(Booking).find({ where: { id: In(rows.map((r) => r.bookingId)) }, select: ['id', 'moveInDate'] }),
    ]);
    return { who: new Map(people.map((p) => [p.id, p])), movedIn: new Map(bookings.map((b) => [b.id, b.moveInDate])) };
  }
}
