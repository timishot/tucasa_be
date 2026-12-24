import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { DataSource } from 'typeorm';
import { siteUrl } from '@/common/utils/site';
import { toPublicProperty } from '@/common/utils/public-views';
import { SavedSearch } from '@entities/search/saved-search.entity';
import { MailService } from '@/modules/mail/mail.service';
import { NotificationsService } from '@/modules/notifications/notifications.service';
import { TwilioService } from '@/modules/twilio/twilio.service';
import { matches, type HomeToMatch } from './search-match';
import { alertText, homeLine, searchName, searchPath, type NewHome } from './search-words';
import { onSite } from '../properties/on-site';

type Home = HomeToMatch & NewHome & { publishedAt: Date };

/** Long enough to catch up after the server was down. */
const CATCH_UP_DAYS = 3;
/** An email lists this many homes and links to the rest. */
const LISTED = 10;

/** Finds new homes for saved searches and tells people about them. */
@Injectable()
export class SearchAlertsService {
  private readonly logger = new Logger(SearchAlertsService.name);

  constructor(
    private readonly ds: DataSource,
    private readonly notifications: NotificationsService,
    private readonly mail: MailService,
    private readonly sms: TwilioService,
  ) {}

  @Cron('*/5 * * * *', { name: 'search-alerts' })
  async asSoonAsListed(now = new Date()) {
    await this.find(now);
    return this.send('now', now);
  }

  @Cron('0 19 * * *', { name: 'search-alerts-daily', timeZone: 'Africa/Lagos' })
  async onceADay(now = new Date()) {
    await this.find(now);
    return this.send('daily', now);
  }

  /** Notes each newly listed home against the searches it fits. A home listed again later counts as new. */
  private async find(now: Date) {
    const homes: Home[] = await this.ds.query(
      `SELECT p."id", p."title", p."nearby", p."address", p."street", p."lga", p."state", p."listingType", p."price", p."latitude", p."longitude", p."publishedAt",
              s."numberOfBedrooms" AS "beds", s."bedroomFurnished" AS "furnished"
         FROM "property" p LEFT JOIN "space_overview" s ON s."propertyId" = p."id"
        WHERE ${onSite()} AND p."publishedAt" > $1 AND p."publishedAt" <= $2`,
      [new Date(now.getTime() - CATCH_UP_DAYS * 86_400_000), now],
    );
    if (!homes.length) return;
    // Matched on the rounded pin tenants see, so an alert can't give away exactly where a home is.
    const shown = homes.map((h) => toPublicProperty(h));
    const searches = await this.ds.getRepository(SavedSearch).findBy({ paused: false });
    const found = searches.flatMap((s) => shown.filter((h) => h.publishedAt > s.createdAt && matches(h, s)).map((h) => [s.id, h.id]));
    if (!found.length) return;
    await this.ds.query(
      `INSERT INTO "saved_search_homes" AS h ("searchId", "propertyId", "foundAt")
       SELECT f."s"::uuid, f."p"::uuid, $3 FROM unnest($1::text[], $2::text[]) AS f("s", "p")
       ON CONFLICT ("searchId", "propertyId") DO UPDATE SET "foundAt" = EXCLUDED."foundAt", "sentAt" = NULL
        WHERE h."foundAt" < (SELECT "publishedAt" FROM "property" WHERE "id" = h."propertyId")`,
      [found.map(([s]) => s), found.map(([, p]) => p), now],
    );
  }

  /** Marks the waiting homes as sent before sending, so two servers never both tell someone. */
  private async send(often: SavedSearch['often'], now: Date): Promise<number> {
    const claimed: { searchId: string; propertyId: string }[] = (
      await this.ds.query(
        `UPDATE "saved_search_homes" h SET "sentAt" = $2
           FROM "saved_searches" s
          WHERE s."id" = h."searchId" AND s."often" = $1 AND NOT s."paused" AND h."sentAt" IS NULL
        RETURNING h."searchId", h."propertyId"`,
        [often, now],
      )
    )[0];
    if (!claimed.length) return 0;
    const homes: NewHome[] = await this.ds.query(`SELECT p."id", p."listingType", p."lga", p."price" FROM "property" p WHERE p."id" = ANY($1) AND ${onSite()}`, [
      claimed.map((c) => c.propertyId),
    ]);
    const searches: (SavedSearch & { email: string; phone: string | null; phoneOk: boolean })[] = await this.ds.query(
      `SELECT s.*, u."email", u."phoneNumber" AS "phone", u."phoneNumberVerified" AS "phoneOk"
         FROM "saved_searches" s JOIN "user" u ON u."id" = s."userId" WHERE s."id" = ANY($1) AND u."banned" IS NOT TRUE`,
      [claimed.map((c) => c.searchId)],
    );
    let told = 0;
    for (const s of searches) {
      const ids = new Set(claimed.filter((c) => c.searchId === s.id).map((c) => c.propertyId));
      const fresh = homes.filter((h) => ids.has(h.id));
      if (!fresh.length) continue;
      await this.tell(s, fresh, now);
      told++;
    }
    return told;
  }

  private async tell(s: SavedSearch & { email: string; phone: string | null; phoneOk: boolean }, homes: NewHome[], now: Date) {
    const text = alertText(s, homes);
    const one = homes.length === 1 ? homes[0] : null;
    const link = one ? { label: 'See the home', href: `/apartment/${one.id}` } : { label: 'See them', href: searchPath(s) };
    if (s.byApp) await this.notifications.tell(s.userId, { key: `search:${s.id}:${one?.id ?? now.getTime()}`, text, link, again: true, emailed: true });
    if (s.byEmail) {
      const more = homes.length - LISTED;
      const lines = [
        `${homes.length === 1 ? 'A new home matches' : `${homes.length} new homes match`} your search, ${searchName(s)}:`,
        ...homes.slice(0, LISTED).map(homeLine),
        ...(more > 0 ? [`And ${more} more.`] : []),
        'You can change or stop these on your Saved page.',
      ];
      await this.mail
        .sendAgentNotice(s.email, `${homes.length === 1 ? 'New home' : `${homes.length} new homes`}: ${searchName(s)}`, lines, { label: link.label, url: `${siteUrl()}${link.href}` })
        .catch((e) => this.logger.error(`Search alert ${s.id} not emailed: ${(e as Error).message}`));
    }
    if (s.bySms && s.phone && s.phoneOk && this.sms.canText)
      await this.sms.text(s.phone, `${text} ${siteUrl()}${link.href}`).catch((e) => this.logger.error(`Search alert ${s.id} not texted: ${(e as Error).message}`));
  }
}
