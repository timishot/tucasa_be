import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import type { StaffMember } from '@entities/staff/staff-member.entity';
import { personAs, homeAs } from './sql';
import { MoneyListService } from './money-list.service';
import { ZonesService } from './zones.service';

type Kind = 'moveIns' | 'inspections' | 'visits' | 'payouts' | 'refunds';

/** What each role's calendar shows. Ops see only the visits they go on themselves. */
function kindsOf(me: StaffMember): Kind[] {
  if (me.role === 'finance') return ['payouts', 'refunds'];
  if (me.role === 'ops') return me.cityLead && !me.headOfOps ? ['moveIns', 'visits', 'inspections'] : ['visits', 'moveIns'];
  return ['moveIns', 'inspections', 'visits', 'payouts'];
}

const LAGOS = (at: string) => `(${at} AT TIME ZONE 'Africa/Lagos')`;

@Injectable()
export class CalendarService {
  constructor(
    private readonly ds: DataSource,
    private readonly zones: ZonesService,
    private readonly money: MoneyListService,
  ) {}

  private async rows(me: StaffMember, from: string, to: string, city?: string) {
    const zones = await this.zones.seen(me, { city });
    const kinds = kindsOf(me);
    const here = `($3::text[] IS NULL OR p."zoneId" = ANY($3))`;
    const get = (kind: Kind, run: () => Promise<any[]>) => (kinds.includes(kind) ? run() : Promise.resolve([]));
    const own = me.role === 'ops' && !me.cityLead && !me.headOfOps ? me.userId : null;
    const [moveIns, inspections, visits, payouts, refunds] = await Promise.all([
      get('moveIns', () =>
        this.ds.query(
          `SELECT b."id", b."moveInDate"::text AS "day", b."status"::text AS "status", ${personAs('t')} AS "name", ${homeAs()} AS "home" FROM "bookings" b JOIN "property" p ON p."id" = b."propertyId" JOIN "user" t ON t."id" = b."userId"
            WHERE b."moveInDate" BETWEEN $1::date AND $2::date AND b."status"::text IN ('confirmed', 'completed') AND b."renewedFromId" IS NULL AND ${here} ORDER BY b."moveInDate", b."createdAt"`,
          [from, to, zones],
        ),
      ),
      get('inspections', () =>
        this.ds.query(
          `SELECT v."id", to_char(v."startsAt", 'YYYY-MM-DD') AS "day", to_char(v."startsAt", 'HH24:MI') AS "time", v."status"::text AS "status", v."feeKobo", ${personAs('t')} AS "name", ${personAs('h')} AS "host", h."role"::text AS "hostRole", ${homeAs()} AS "home"
             FROM "viewings" v JOIN "property" p ON p."id" = v."propertyId" JOIN "user" t ON t."id" = v."tenantId" JOIN "user" h ON h."id" = v."hostUserId"
            WHERE v."startsAt" >= $1::date AND v."startsAt" < $2::date + 1 AND v."status"::text IN ('requested', 'confirmed', 'awaiting_tenant', 'done', 'no_show') AND ${here} ORDER BY v."startsAt"`,
          [from, to, zones],
        ),
      ),
      get('visits', () =>
        this.ds.query(
          `SELECT v."id", to_char(${LAGOS('v."startsAt"')}, 'YYYY-MM-DD') AS "day", to_char(${LAGOS('v."startsAt"')}, 'HH24:MI') AS "time", v."status", v."kind", v."gotItAt" IS NOT NULL AS "gotIt", v."kind", ${personAs('s')} AS "name", v."staffId" = $4 AS "mine", ${homeAs()} AS "home"
             FROM "site_visits" v JOIN "property" p ON p."id" = v."propertyId" LEFT JOIN "user" s ON s."id" = v."staffId"
            WHERE ${LAGOS('v."startsAt"')}::date BETWEEN $1::date AND $2::date AND v."status" NOT IN ('cancelled', 'suggested') AND ($3::text[] IS NULL OR v."zoneId" = ANY($3)) AND ($5::uuid IS NULL OR v."staffId" = $5) ORDER BY v."startsAt"`,
          [from, to, zones, me.userId, own],
        ),
      ),
      get('payouts', () => this.money.payoutsBetween(from, to, zones)),
      get('refunds', () =>
        this.ds.query(
          `SELECT c."id", c."reference", to_char(${LAGOS('COALESCE(c."decidedAt", c."createdAt")')}, 'YYYY-MM-DD') AS "day", c."status", c."amountKobo", ${personAs('t')} AS "name", ${homeAs()} AS "home" FROM "refund_cases" c JOIN "bookings" b ON b."id" = c."bookingId" JOIN "property" p ON p."id" = b."propertyId" JOIN "user" t ON t."id" = b."userId"
            WHERE ${LAGOS('COALESCE(c."decidedAt", c."createdAt")')}::date BETWEEN $1::date AND $2::date AND c."status" <> 'declined' AND ${here} ORDER BY c."createdAt"`,
          [from, to, zones],
        ),
      ),
    ]);
    const kobo = (rows: any[], key: string) => rows.map((r) => ({ ...r, [key]: r[key] == null ? null : Number(r[key]) }));
    return { kinds, moveIns, inspections: kobo(inspections, 'feeKobo'), visits, payouts, refunds: kobo(refunds, 'amountKobo') };
  }

  /** One month, a few numbers for each day, and names where there are few enough to read. */
  async month(me: StaffMember, month: string, city?: string) {
    const [y, m] = month.split('-').map(Number);
    const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const { kinds, ...all } = await this.rows(me, `${month}-01`, `${month}-${String(last).padStart(2, '0')}`, city);
    const days: Record<string, any> = {};
    const day = (d: string) => (days[d] ??= { moveIns: 0, inspections: 0, visits: 0, payoutKobo: 0, payouts: 0, refunds: 0, items: [] });
    for (const r of all.moveIns) (day(r.day).moveIns++, day(r.day).items.push({ kind: 'moveIn', id: r.id, name: r.name }));
    for (const r of all.inspections) day(r.day).inspections++;
    for (const r of all.visits) (day(r.day).visits++, day(r.day).items.push({ kind: 'visit', id: r.id, time: r.time, home: r.home, mine: r.mine }));
    for (const r of all.payouts) ((day(r.day).payoutKobo += r.amountKobo), day(r.day).payouts++);
    for (const r of all.refunds) (day(r.day).refunds++, day(r.day).items.push({ kind: 'refund', id: r.id, reference: r.reference }));
    return { month, kinds, days: Object.fromEntries(Object.entries(days).map(([d, x]) => [d, { ...x, items: x.items.slice(0, 4) }])) };
  }

  async day(me: StaffMember, day: string, city?: string) {
    return { day, ...(await this.rows(me, day, day, city)) };
  }
}
