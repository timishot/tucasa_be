import { Injectable } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { DataSource } from 'typeorm';
import { TenantNewsService } from '@/modules/notifications/tenant-news.service';
import { ASK_AFTER_VISIT_MS, YEAR_OPENS_DAYS } from './review-rules';

/** Long enough to catch up after the server was down. Each reminder is only ever listed once. */
const CATCH_UP_DAYS = 3;

/** Asks tenants for a review after a visit, after their first month and as each year ends. */
@Injectable()
export class ReviewRemindersService {
  constructor(
    private readonly ds: DataSource,
    private readonly news: TenantNewsService,
  ) {}

  @Cron('5 * * * *', { name: 'review-reminders' })
  async ask(now = new Date()) {
    const visits: { id: string }[] = await this.ds.query(
      `SELECT v."id" FROM "viewings" v
        WHERE v."status" = 'done' AND v."startsAt" BETWEEN $1 AND $2
          AND NOT EXISTS (SELECT 1 FROM "review" r WHERE r."viewingId" = v."id")`,
      [new Date(now.getTime() - CATCH_UP_DAYS * 86_400_000), new Date(now.getTime() - ASK_AFTER_VISIT_MS)],
    );
    for (const v of visits) await this.news.rateVisit(v.id);

    const stays: { id: string; kind: 'month' | 'year' }[] = await this.ds.query(
      `WITH stay AS (
         SELECT b."id", b."renewedFromId", b."moveInDate"::date AS "from",
                (b."moveInDate"::date + make_interval(months => COALESCE(b."stayMonths", NULLIF(p."period", 0), 12)::int) - interval '1 day')::date - $2::int AS "yearOpens"
           FROM "bookings" b JOIN "property" p ON p."id" = b."propertyId"
          WHERE b."status" <> 'cancelled' AND EXISTS (SELECT 1 FROM "payments" y WHERE y."bookingId" = b."id" AND y."status" = 'SUCCESS')
       ), due AS (
         SELECT "id", 'month' AS "kind", ("from" + interval '1 month')::date AS "on" FROM stay WHERE "renewedFromId" IS NULL AND ("from" + interval '1 month')::date < "yearOpens"
         UNION ALL SELECT "id", 'year', "yearOpens" FROM stay
       )
       SELECT d."id", d."kind" FROM due d
        WHERE d."on" BETWEEN ($1::timestamptz AT TIME ZONE 'Africa/Lagos')::date - ${CATCH_UP_DAYS} AND ($1::timestamptz AT TIME ZONE 'Africa/Lagos')::date
          AND NOT EXISTS (SELECT 1 FROM "review" r WHERE r."bookingId" = d."id" AND r."kind" = d."kind" AND r."viewingId" IS NULL)`,
      [now, YEAR_OPENS_DAYS],
    );
    for (const s of stays) await this.news.rateStay(s.id, s.kind);
    return { visits: visits.length, stays: stays.length };
  }
}
