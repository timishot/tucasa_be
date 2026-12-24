import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import type { StaffMember } from '@entities/staff/staff-member.entity';
import { homeName } from '@/modules/notifications/notification-words';
import { StaffService } from '@/modules/staff/staff.service';
import type { HomesDto } from './desk.dto';
import { csv, Filter, homeAs, like, MOST_IN_A_FILE, PAGE, personAs } from './sql';
import { ZonesService } from './zones.service';

const FLAG = `(SELECT f."status"::text FROM "property_flags" f WHERE f."propertyId" = p."id" ORDER BY f."createdAt" DESC LIMIT 1)`;
const AGENT = `EXISTS (SELECT 1 FROM "agent_assignment" s WHERE s."landlordId" = p."landlordId" AND s."status" = 'active' AND (s."propertyIds" IS NULL OR p."id" = ANY(s."propertyIds")))`;
const AGENT_NAME = `(SELECT ${personAs('au')} FROM "agent_assignment" s JOIN "agent_profile" g ON g."id" = s."agentId" JOIN "user" au ON au."id" = g."userId"
  WHERE s."landlordId" = p."landlordId" AND s."status" = 'active' AND (s."propertyIds" IS NULL OR p."id" = ANY(s."propertyIds")) LIMIT 1)`;
const VISIT = `(SELECT v."status" FROM "site_visits" v WHERE v."propertyId" = p."id" AND v."status" <> 'cancelled' ORDER BY v."createdAt" DESC LIMIT 1)`;

/** One word for where a home is. */
const STEP = `CASE WHEN p."status"::text = 'pending' THEN 'review' WHEN p."status"::text = 'rented' THEN 'rented' WHEN ${FLAG} = 'under_review' THEN 'under_review' WHEN ${FLAG} = 'upheld' THEN 'taken_down'
  WHEN lu."banned" THEN 'suspended' WHEN ${FLAG} = 'open' THEN 'flagged' WHEN p."status"::text = 'published' THEN 'live' WHEN p."status"::text = 'draft' AND p."filledAt" IS NOT NULL THEN 'for_yes' WHEN p."status"::text = 'draft' THEN 'list_for_me' ELSE 'hidden' END`;
const TAB: Record<Exclude<NonNullable<HomesDto['tab']>, 'all'>, string[]> = {
  review: ['review'],
  live: ['live', 'flagged'],
  rented: ['rented'],
  hidden: ['hidden', 'suspended'],
  flagged: ['flagged', 'under_review', 'taken_down'],
  /** TuCasa lists these for their landlords. */
  ours: ['list_for_me', 'for_yes'],
};
const FROM = `FROM "property" p JOIN "landlord" l ON l."id" = p."landlordId" JOIN "user" lu ON lu."id" = l."userId"`;

@Injectable()
export class HomeListService {
  constructor(
    private readonly ds: DataSource,
    private readonly staff: StaffService,
    private readonly zones: ZonesService,
  ) {}

  /** Drafts are the landlord's own business, unless they asked us to list the home. */
  private async where(me: StaffMember, q: HomesDto) {
    const f = new Filter().and(`p."removedAt" IS NULL`).and(`p."status"::text <> 'draft' OR p."listForMe" IS NOT NULL`);
    const zones = await this.zones.seen(me, q);
    if (zones) f.and(`p."zoneId" = ANY(?::text[])`, zones);
    if (q.search) {
      const s = like(q.search);
      f.and(`p."title" ILIKE ? OR p."address" ILIKE ? OR p."lga" ILIKE ? OR ${personAs('lu')} ILIKE ?`, s, s, s, s);
    }
    if (q.kind === 'agent') f.and(AGENT);
    if (q.kind === 'landlord') f.and(`NOT ${AGENT}`);
    if (q.kind === 'needs_visit') f.and(`p."status"::text IN ('pending', 'draft') AND p."verifiedAt" IS NULL AND COALESCE(${VISIT}, 'missed') = 'missed'`);
    return f;
  }

  private rows(f: Filter, page: string) {
    return this.ds
      .query(
        `SELECT ${homeAs()} AS "home", ${STEP} AS "step", p."price", p."period", p."sentAt", COALESCE(p."sentAt", p."updatedAt") AS "updatedAt", ${VISIT} AS "visit", ${AGENT_NAME} AS "agent",
                json_build_object('id', l."id", 'name', ${personAs('lu')}) AS "landlord", (SELECT COALESCE(jsonb_array_length(m."imageUrls"::jsonb), 0) FROM "media" m WHERE m."propertyId" = p."id" LIMIT 1) AS "photos"
           ${FROM} ${f.sql} ORDER BY (p."status"::text = 'pending') DESC, CASE WHEN p."status"::text = 'pending' THEN p."sentAt" END ASC, p."updatedAt" DESC, p."id" ${page}`,
        f.args,
      )
      .then((rows: any[]) => rows.map(({ home, ...r }) => ({ ...home, ...r, id: home.id, price: Number(r.price), photos: r.photos ?? 0 })));
  }

  async list(me: StaffMember, q: HomesDto) {
    const page = q.page ?? 1;
    const [f, all] = await Promise.all([this.where(me, q), this.where(me, { city: q.city, zoneId: q.zoneId })]);
    if (q.tab && q.tab !== 'all') f.and(`${STEP} = ANY(?::text[])`, TAB[q.tab]);
    const [items, [{ total }], steps] = await Promise.all([
      this.rows(f, `LIMIT ${PAGE} OFFSET ${(page - 1) * PAGE}`),
      this.ds.query(`SELECT COUNT(*)::int AS total ${FROM} ${f.sql}`, f.args),
      this.ds.query(`SELECT ${STEP} AS "step", COUNT(*)::int AS "n" ${FROM} ${all.sql} GROUP BY 1`, all.args),
    ]);
    const n = (names?: string[]) => steps.filter((s: any) => !names || names.includes(s.step)).reduce((t: number, s: any) => t + s.n, 0);
    return { items, total, page, limit: PAGE, counts: { all: n(), ...Object.fromEntries(Object.entries(TAB).map(([k, names]) => [k, n(names)])) } };
  }

  async export(me: StaffMember, q: HomesDto): Promise<string> {
    const f = await this.where(me, q);
    if (q.tab && q.tab !== 'all') f.and(`${STEP} = ANY(?::text[])`, TAB[q.tab]);
    const [rows, zones] = await Promise.all([this.rows(f, `LIMIT ${MOST_IN_A_FILE}`), this.zones.names()]);
    await this.staff.log(me, { did: `Downloaded the list of homes, ${rows.length} ${rows.length === 1 ? 'home' : 'homes'}`, itemType: 'export' });
    return csv([['Home', 'Landlord', 'Agent', 'Zone', 'Rent (NGN)', 'Photos', 'Status'], ...rows.map((r) => [homeName(r), r.landlord.name, r.agent, zones.get(r.zoneId) ?? '', r.price, r.photos, r.step])]);
  }
}
