import { Injectable, NotFoundException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import type { StaffMember } from '@entities/staff/staff-member.entity';
import { LANDLORD_ZONES } from '@/modules/staff/staff-items.service';
import { StaffService } from '@/modules/staff/staff.service';
import type { AgentsDto, ApplicationsDto, ListDto } from './desk.dto';
import { APPLICANT_ID } from './agent-desk.service';
import { checksAs, Filter, homeAs, PAGE, personAs } from './sql';
import { ZonesService } from './zones.service';

const NAME = personAs('u');
/** Slower than this to answer tenants, on average. */
export const SLOW_HOURS = 8;

const JOBS = `"agent_assignment" s WHERE s."agentId" = g."id" AND s."status" = 'active'`;
const HOMES = `"property" p JOIN "agent_assignment" s ON s."landlordId" = p."landlordId" AND s."status" = 'active' AND (s."propertyIds" IS NULL OR p."id" = ANY(s."propertyIds")) WHERE s."agentId" = g."id" AND p."removedAt" IS NULL AND p."status"::text <> 'draft'`;
const ZONES = `ARRAY(SELECT DISTINCT p."zoneId" FROM ${HOMES} AND p."zoneId" IS NOT NULL)`;
const ANSWER = `(SELECT AVG(EXTRACT(EPOCH FROM b."confirmedAt" - b."createdAt")) / 3600 FROM "bookings" b WHERE b."confirmedBy"::text = g."userId"::text AND b."confirmedAt" > now() - interval '90 days')`;
const EARNED = (more = '') => `(SELECT COALESCE(SUM(a."amountKobo"), 0) FROM "payment_allocations" a WHERE a."agentId" = g."id" AND a."status"::text = 'RELEASED' ${more})`;
const STEP = `CASE WHEN g."status"::text = 'suspended' OR u."banned" THEN 'paused' WHEN NOT EXISTS (SELECT 1 FROM ${JOBS}) THEN 'new' WHEN ${ANSWER} > ${SLOW_HOURS} THEN 'slow' ELSE 'active' END`;
const ROW = `g."id", g."userId", g."kind"::text AS "kind", ${NAME} AS "name", u."email", u."image", g."areas", g."createdAt" AS "since", ${ZONES} AS "zoneIds", (SELECT COUNT(DISTINCT s."landlordId")::int FROM ${JOBS}) AS "landlords",
  (SELECT COUNT(*)::int FROM ${HOMES}) AS "homes", ${ANSWER} AS "hours", ${EARNED()} AS "earnedKobo", ${STEP} AS "step"`;

@Injectable()
export class AgentListService {
  constructor(
    private readonly ds: DataSource,
    private readonly staff: StaffService,
    private readonly zones: ZonesService,
  ) {}

  private tidy = ({ hours, earnedKobo, ...r }: any) => ({ ...r, answerHours: hours == null ? null : Math.max(1, Math.round(Number(hours))), earnedKobo: Number(earnedKobo) });

  /** TuCasa's own agents. Ones a landlord brought are on that landlord's page. */
  async list(me: StaffMember, q: AgentsDto) {
    const page = q.page ?? 1;
    const where = async (pick: AgentsDto) => {
      const f = new Filter().and(`g."kind"::text = 'tucasa' AND g."status"::text IN ('active', 'suspended') AND u."deletedAt" IS NULL`);
      const zones = await this.zones.seen(me, pick);
      if (zones) f.and(this.zones.people(ZONES, pick), zones);
      return f;
    };
    const [f, all] = await Promise.all([where(q), where({ city: q.city, zoneId: q.zoneId })]);
    f.search(q.search, [NAME, 'u."email"', 'g."areas"::text']);
    if (q.show) f.and(`${STEP} = ?`, q.show);
    const from = `FROM "agent_profile" g JOIN "user" u ON u."id" = g."userId"`;
    const [items, [{ total }], [t]] = await Promise.all([
      this.ds.query(`SELECT ${ROW} ${from} ${f.sql} ORDER BY g."createdAt" DESC, g."id" LIMIT ${PAGE} OFFSET ${(page - 1) * PAGE}`, f.args),
      this.ds.query(`SELECT COUNT(*)::int AS total ${from} ${f.sql}`, f.args),
      this.ds.query(
        `SELECT COUNT(*) FILTER (WHERE g."status"::text = 'active')::int AS "active", COALESCE(SUM((SELECT COUNT(*) FROM ${HOMES})), 0)::int AS "homes",
                COUNT(*) FILTER (WHERE ${STEP} = 'slow')::int AS "slow",
                COALESCE(SUM(${EARNED(`AND a."releasedAt" >= date_trunc('year', now())`)}), 0) AS "paid" ${from} ${all.sql}`,
        all.args,
      ),
    ]);
    return { items: items.map(this.tidy), total, page, limit: PAGE, active: t.active, homes: t.homes, slow: t.slow, paidThisYearKobo: Number(t.paid) };
  }

  /** Staff with some zones see an agent who works there, or nowhere yet, and only the landlords and homes there. */
  async one(me: StaffMember, id: string) {
    const zones = await this.zones.seen(me);
    const [g] = await this.ds.query(
      `SELECT ${ROW}, g."status"::text AS "status", g."bio", g."experience", g."rejectionReason", COALESCE(g."phoneNumber", u."phoneNumber") AS "phone", ${checksAs()} AS "checks", g."payoutBankName" AS "bankName", RIGHT(g."payoutAccountNumber", 4) AS "last4"
         FROM "agent_profile" g JOIN "user" u ON u."id" = g."userId" WHERE g."id" = $1`,
      [id],
    );
    if (!g) throw new NotFoundException('No agent with this link');
    if (zones && g.zoneIds.length && !g.zoneIds.some((z: string) => zones.includes(z))) throw await this.staff.notYourZone(me, g.zoneIds[0], g.name);
    const [landlords, homes, logs] = await Promise.all([
      this.ds.query(
        `SELECT s."id" AS "assignmentId", s."landlordId" AS "id", ${NAME} AS "name", s."createdAt" AS "since", s."status"::text AS "status", s."endedAt", ${LANDLORD_ZONES} AS "zones",
                (SELECT COUNT(*)::int FROM "property" p WHERE p."landlordId" = s."landlordId" AND p."removedAt" IS NULL AND p."status"::text <> 'draft' AND (s."propertyIds" IS NULL OR p."id" = ANY(s."propertyIds"))) AS "homes",
                (SELECT COUNT(DISTINCT a."bookingId")::int FROM "payment_allocations" a WHERE a."agentAssignmentId" = s."id" AND a."status"::text <> 'REFUNDED') AS "bookings",
                (SELECT COALESCE(SUM(a."amountKobo"), 0) FROM "payment_allocations" a WHERE a."agentAssignmentId" = s."id" AND a."status"::text <> 'REFUNDED') AS "earnedKobo"
           FROM "agent_assignment" s JOIN "landlord" l ON l."id" = s."landlordId" JOIN "user" u ON u."id" = l."userId" WHERE s."agentId" = $1 AND s."status" IN ('active', 'ended') ORDER BY (s."status" = 'active') DESC, s."createdAt" DESC`,
        [id],
      ),
      this.ds.query(`SELECT ${homeAs()} AS "home", p."price", p."period", ${NAME} AS "landlord" FROM ${HOMES.replace(/^"property" p JOIN/, `"property" p JOIN "landlord" l ON l."id" = p."landlordId" JOIN "user" u ON u."id" = l."userId" JOIN`).replace(`g."id"`, '$1')} ORDER BY p."createdAt" DESC`, [id]),
      Promise.all([this.staff.history('agent', id), this.staff.history('user', g.userId)]),
    ]);
    const here = (ids: (string | null)[]) => !zones || !ids.some(Boolean) || ids.some((z) => z && zones.includes(z));
    return {
      ...this.tidy(g),
      landlordsList: landlords.filter((l: any) => here(l.zones)).map(({ zones: _zones, ...l }: any) => ({ ...l, earnedKobo: Number(l.earnedKobo) })),
      homesList: homes.filter((h: any) => here([h.home.zoneId])).map((h: any) => ({ ...h.home, price: Number(h.price), period: h.period, landlord: h.landlord })),
      history: logs.flat().sort((a, b) => +new Date(b.at) - +new Date(a.at)).slice(0, 30),
    };
  }

  async applications(me: StaffMember, q: ApplicationsDto) {
    const page = q.page ?? 1;
    const from = `FROM "agent_profile" g JOIN "user" u ON u."id" = g."userId" LEFT JOIN "agent_code" c ON c."id" = g."codeId"`;
    const base = () => new Filter().and(`g."kind"::text = 'tucasa' AND u."deletedAt" IS NULL AND (g."createdById" IS NULL OR g."createdById" = g."userId" OR g."reviewedById" IS NOT NULL)`);
    const [f, all] = [base().and(`g."status"::text = ?`, q.status ?? 'pending'), base()];
    f.search(q.search, [NAME, 'u."email"', 'g."areas"::text']);
    const [items, every, allZones, zones] = await Promise.all([
      this.ds.query(
        `SELECT g."id", g."userId", ${NAME} AS "name", u."email", u."image", COALESCE(g."phoneNumber", u."phoneNumber") AS "phone", g."areas", g."experience", g."bio", g."rejectionReason", c."code", ${APPLICANT_ID} AS "identity", g."meetAt", g."metAt", g."createdAt"
           ${from} ${f.sql} ORDER BY g."createdAt" ${q.status && q.status !== 'pending' ? 'DESC' : 'ASC'}`,
        f.args,
      ),
      this.ds.query(`SELECT g."status"::text AS "status", g."areas" ${from} ${all.sql}`, all.args),
      this.staff.allZones(),
      this.zones.seen(me, q),
    ]);
    // They typed the areas they want, so we read the zone from that. One we can't place is everyone's.
    const zonesOf = (areas: string | null) => allZones.filter((z) => [z.city, ...z.places].some((x) => String(areas ?? '').toLowerCase().includes(x.toLowerCase()))).map((z) => z.id);
    const here = (ids: string[]) => !zones || !ids.length || ids.some((z) => zones.includes(z));
    const mine = items.map((a: any) => ({ ...a, zoneIds: zonesOf(a.areas) })).filter((a: any) => here(a.zoneIds));
    const counts: Record<string, number> = { pending: 0, active: 0, rejected: 0 };
    for (const r of every) if (here(zonesOf(r.areas))) counts[r.status] = (counts[r.status] ?? 0) + 1;
    return { items: mine.slice((page - 1) * PAGE, page * PAGE), total: mine.length, page, limit: PAGE, counts };
  }

  /** Landlords waiting for an agent, with someone who's near. */
  async requests(me: StaffMember, q: ListDto) {
    const where = (zones: string[] | null, pick: ListDto) => {
      const f = new Filter().and(`r."status"::text = 'open'`);
      if (zones) f.and(this.zones.people(LANDLORD_ZONES, pick), zones);
      return f;
    };
    const [seen, all] = await Promise.all([this.zones.seen(me, q), this.zones.seen(me)]);
    const from = `FROM "agent_request" r JOIN "landlord" l ON l."id" = r."landlordId" JOIN "user" u ON u."id" = l."userId"`;
    const [f, every] = [where(seen, q), where(all, {})];
    const [rows, zoneRows, agents] = await Promise.all([
      this.ds.query(
        `SELECT r."id", r."note", r."areas", r."forNewHomes", r."createdAt", l."id" AS "landlordId", l."verifiedAt" IS NOT NULL AS "verified", ${NAME} AS "landlord", ${LANDLORD_ZONES} AS "landlordZones",
                (SELECT COALESCE(json_agg(${homeAs()}), '[]') FROM "property" p WHERE p."id" = ANY(r."propertyIds")) AS "homes",
                (SELECT AVG(p."latitude") FROM "property" p WHERE p."landlordId" = l."id" AND (r."propertyIds" IS NULL OR p."id" = ANY(r."propertyIds"))) AS "lat",
                (SELECT AVG(p."longitude") FROM "property" p WHERE p."landlordId" = l."id" AND (r."propertyIds" IS NULL OR p."id" = ANY(r."propertyIds"))) AS "lng"
           ${from} ${f.sql} ORDER BY r."createdAt" ASC`,
        f.args,
      ),
      this.ds.query(`SELECT ${LANDLORD_ZONES} AS "zoneIds" ${from} ${every.sql}`, every.args),
      this.ds.query(
        `SELECT g."id", ${NAME} AS "name", g."areas", ${ZONES} AS "zoneIds", (SELECT COUNT(*)::int FROM ${HOMES}) AS "homes",
                (SELECT AVG(p."latitude") FROM ${HOMES}) AS "lat", (SELECT AVG(p."longitude") FROM ${HOMES}) AS "lng"
           FROM "agent_profile" g JOIN "user" u ON u."id" = g."userId" WHERE g."kind"::text = 'tucasa' AND g."status"::text = 'active' AND u."banned" IS NOT TRUE`,
      ),
    ]);
    const counts: Record<string, number> = {};
    for (const r of zoneRows) for (const z of r.zoneIds) counts[z] = (counts[z] ?? 0) + 1;
    return {
      total: zoneRows.length,
      counts,
      items: rows.map(({ lat, lng, landlordZones, ...r }: any) => {
        const zoneIds = [...new Set((r.homes.length ? r.homes.map((h: any) => h.zoneId) : landlordZones).filter(Boolean))] as string[];
        return { ...r, zoneIds, suggested: this.suggest({ lat, lng, zoneIds, areas: r.areas }, agents) };
      }),
    };
  }

  /** The nearest agent by the homes they already run, else one who works in the same place. The least busy wins a tie. */
  private suggest(at: { lat: any; lng: any; zoneIds: string[]; areas: string | null }, agents: any[]) {
    const words = String(at.areas ?? '').toLowerCase();
    const scored = agents.map((g) => {
      const km = at.lat != null && g.lat != null ? distanceKm(Number(at.lat), Number(at.lng), Number(g.lat), Number(g.lng)) : null;
      const same = g.zoneIds.some((z: string) => at.zoneIds.includes(z)) || String(g.areas ?? '').toLowerCase().split(/[,;]/).some((a: string) => a.trim().length > 2 && words.includes(a.trim()));
      return { id: g.id, name: g.name, homes: g.homes, km, same };
    });
    const best = scored.filter((g) => g.same || (g.km != null && g.km <= 25)).sort((a, b) => (a.km ?? 99) - (b.km ?? 99) || a.homes - b.homes)[0];
    return best ? { id: best.id, name: best.name, homes: best.homes, km: best.km == null ? null : Math.max(1, Math.round(best.km)) } : null;
  }
}

function distanceKm(aLat: number, aLng: number, bLat: number, bLng: number): number {
  const rad = Math.PI / 180;
  const h = Math.sin(((bLat - aLat) * rad) / 2) ** 2 + Math.cos(aLat * rad) * Math.cos(bLat * rad) * Math.sin(((bLng - aLng) * rad) / 2) ** 2;
  return 12_742 * Math.asin(Math.sqrt(h));
}
