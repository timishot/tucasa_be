import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { DataSource, IsNull } from 'typeorm';
import { LivingMismatch } from '@entities/living/living-mismatch.entity';
import { Property, PropertyStatus } from '@entities/property/property.entity';
import { NotificationsService } from '@/modules/notifications/notifications.service';
import { theHome } from '@/modules/notifications/notification-words';
import { tripMinutes } from '@/modules/search/search-match';
import { clashes, feelSafe, LIVING_CHECKS, MONTHS_KEPT, NEARBY_MINUTES, together, TOPICS, type Answers, type Neighbour, type Topic } from './living-rules';

const DUPLICATE = '23505';
/** A square around a home that holds every home within a 10-minute walk. */
const NEAR_DEGREES = 0.01;

interface Said extends Answers {
  id: string;
  tenantUserId: string;
  propertyId: string;
  createdAt: Date;
  latitude: number | null;
  longitude: number | null;
}

/** What it's like to live in a home: what its landlord, the tenants around it and TuCasa's visit say. */
@Injectable()
export class LivingService {
  private readonly logger = new Logger(LivingService.name);

  constructor(
    private readonly ds: DataSource,
    private readonly notifications: NotificationsService,
  ) {}

  /** For anyone looking at a home, so only ones that can be seen. */
  async forHome(id: string) {
    const home = await this.ds.getRepository(Property).findOne({ where: { id }, select: ['id', 'status', 'removedAt', 'living', 'latitude', 'longitude'] });
    if (!home || home.removedAt || ![PropertyStatus.PUBLISHED, PropertyStatus.RENTED].includes(home.status)) throw new NotFoundException('Property not found');
    return this.about(home);
  }

  async about(home: Pick<Property, 'id' | 'living' | 'latitude' | 'longitude'>) {
    const [said, visit] = await Promise.all([this.nearby(home), this.lastVisit(home.id)]);
    const { light, rain, water, at } = home.living ?? {};
    return {
      landlord: home.living && { light: light ?? null, rain: rain ?? null, water: water ?? null, at },
      tenants: {
        light: together('light', said.map((s) => s.light)),
        rain: together('rain', said.map((s) => s.rain)),
        water: together('water', said.map((s) => s.water)),
        safe: feelSafe(said.map((s) => s.safe)),
      },
      /** Some have answered, but too few to show without giving them away. */
      few: said.length > 0,
      visit,
    };
  }

  /** The last answers of each tenant within a 10-minute walk, this home's own too. */
  private async nearby(home: Pick<Property, 'id' | 'latitude' | 'longitude'>): Promise<Said[]> {
    const [lat, lng] = [home.latitude, home.longitude];
    const rows: Said[] = await this.ds.query(
      `SELECT DISTINCT ON (r."tenantUserId") r."id", r."tenantUserId", r."propertyId", r."light", r."rain", r."water", r."safe", r."createdAt", p."latitude", p."longitude"
         FROM "review" r JOIN "property" p ON p."id" = r."propertyId"
        WHERE r."removedAt" IS NULL AND r."viewingId" IS NULL AND r."createdAt" > now() - interval '${MONTHS_KEPT} months'
          AND COALESCE(r."light", r."rain", r."water", r."safe") IS NOT NULL
          AND (p."id" = $1 OR (p."latitude" BETWEEN $2::float8 - ${NEAR_DEGREES} AND $2::float8 + ${NEAR_DEGREES} AND p."longitude" BETWEEN $3::float8 - ${NEAR_DEGREES} AND $3::float8 + ${NEAR_DEGREES}))
        ORDER BY r."tenantUserId", (p."id" = $1) DESC, r."createdAt" DESC`,
      [home.id, lat, lng],
    );
    return rows.filter(
      (r) => r.propertyId === home.id || (lat != null && lng != null && r.latitude != null && r.longitude != null && tripMinutes({ latitude: lat, longitude: lng }, { latitude: r.latitude, longitude: r.longitude }, 'walk') <= NEARBY_MINUTES),
    );
  }

  /** What TuCasa saw the last time it looked for these things. */
  private async lastVisit(propertyId: string) {
    const [v]: { endedAt: Date; checks: { key: string; ok: boolean }[]; neighbour: Neighbour | null }[] = await this.ds.query(
      `SELECT "endedAt", "checks", "neighbour" FROM "site_visits" WHERE "propertyId" = $1 AND "status" = 'done' AND "checks" @> '[{"key": "marks"}]' ORDER BY "endedAt" DESC LIMIT 1`,
      [propertyId],
    );
    if (!v) return null;
    const seen = Object.fromEntries(LIVING_CHECKS.map(({ key }) => [key, v.checks.find((c) => c.key === key)?.ok ?? null])) as Record<(typeof LIVING_CHECKS)[number]['key'], boolean | null>;
    return { at: v.endedAt, ...seen, neighbour: v.neighbour };
  }

  // ─── When a tenant and the landlord disagree ─────────────

  /** Called when either of them answers. Opens what now disagrees, and closes what no longer does. Never throws. */
  async settle(propertyId: string): Promise<void> {
    try {
      const home = await this.ds.getRepository(Property).findOne({ where: { id: propertyId }, select: ['id', 'living'] });
      if (!home?.living) return;
      const mine: (Answers & { id: string })[] = await this.ds.query(
        `SELECT "id", "light", "rain", "water" FROM "review" WHERE "propertyId" = $1 AND "removedAt" IS NULL AND "viewingId" IS NULL AND "createdAt" > now() - interval '${MONTHS_KEPT} months' ORDER BY "createdAt" DESC`,
        [propertyId],
      );
      for (const topic of TOPICS) await this.settleOne(home, topic, mine.find((r) => r[topic]));
    } catch (err) {
      this.logger.error(`Answers for ${propertyId} not compared: ${(err as Error).message}`);
    }
  }

  private async settleOne(home: Property, topic: Topic, last?: Answers & { id: string }) {
    const repo = this.ds.getRepository(LivingMismatch);
    const said = home.living![topic];
    const landlordSaidAt = new Date(home.living!.at);
    const open = await repo.findOneBy({ propertyId: home.id, topic, decidedAt: IsNull() });
    if (open) {
      if (said && clashes(topic, said, open.tenantSaid)) await repo.update(open.id, { landlordSaid: said, landlordSaidAt });
      else await repo.update({ id: open.id, decidedAt: IsNull() }, { decision: 'changed', decidedAt: new Date(), ...(said && { landlordSaid: said, landlordSaidAt }) });
      return;
    }
    if (!said || !last || !clashes(topic, said, last[topic])) return;
    // Support already left these two answers up.
    if (await repo.existsBy({ reviewId: last.id, topic, landlordSaid: said, decision: 'kept' })) return;
    await repo.insert({ propertyId: home.id, topic, reviewId: last.id, landlordSaid: said, landlordSaidAt, tenantSaid: last[topic]! }).catch((err: { code?: string }) => {
      if (err.code !== DUPLICATE) throw err;
    });
  }

  // ─── Homes listed before we asked ────────────────────────

  /** Asks each landlord once, about all their homes together. */
  @Cron('0 10 * * *', { name: 'living-ask-landlords', timeZone: 'Africa/Lagos' })
  async askLandlords(): Promise<number> {
    const rows: { userId: string; homes: Pick<Property, 'id' | 'title' | 'listingType' | 'lga'>[] }[] = await this.ds.query(
      `SELECT l."userId", json_agg(json_build_object('id', p."id", 'title', p."title", 'listingType', p."listingType", 'lga', p."lga") ORDER BY p."createdAt") AS "homes"
         FROM "property" p JOIN "landlord" l ON l."id" = p."landlordId"
        WHERE p."status"::text = 'published' AND p."removedAt" IS NULL AND p."living" IS NULL
          AND NOT EXISTS (SELECT 1 FROM "notifications" n WHERE n."userId" = l."userId" AND n."key" = 'living:ask')
        GROUP BY l."userId"`,
    );
    for (const { userId, homes } of rows) {
      await this.notifications.tell(userId, {
        key: 'living:ask',
        text: `Tell tenants what light, heavy rain and water are like at ${homes.length === 1 ? theHome(homes[0]) : `your ${homes.length} homes`}. It's three quick questions${homes.length === 1 ? '' : ' for each'}.`,
        link: { label: 'Answer now', href: homes.length === 1 ? `/landlord/listings/${homes[0].id}` : '/landlord/listings' },
        hosts: true,
      });
    }
    return rows.length;
  }
}
