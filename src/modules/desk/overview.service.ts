import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import type { Users } from '@database/entities';
import type { StaffMember } from '@entities/staff/staff-member.entity';
import type { Zone } from '@entities/area/zone.entity';
import { nairaFromKobo, personName } from '@/common/utils/format';
import { ApprovalsService } from '@/modules/approvals/approvals.service';
import { todayInLagos } from '@/modules/booking/tenancy';
import { homeName, whenInLagos } from '@/modules/notifications/notification-words';
import { RenewalsService } from '@/modules/renewals/renewals.service';
import { VisitDeskService } from '@/modules/site-visits/visit-desk.service';
import { mondayOf } from '@/modules/site-visits/visit-rules';
import { powersOf, roleName, zonesSeen, type StaffPower } from '@/modules/staff/staff-powers';
import { StaffService } from '@/modules/staff/staff.service';
import { BookingListService } from './booking-list.service';
import { HelpService } from './help.service';
import { MoneyListService } from './money-list.service';
import { homeAs, months, personAs } from './sql';
import { ZonesService } from './zones.service';

const OVERDUE_MS = 48 * 3_600_000;

/** Something waiting for this person. The website has the title, button and link for each key. */
export interface Queue {
  key: string;
  count: number;
  /** When the oldest one started waiting. */
  oldestAt: Date | null;
  overdue: boolean;
  /** One line about the oldest one. */
  detail: string | null;
  kobo?: number;
  /** The one to open, when there's only one. */
  id?: string | null;
}

type Row = { at: Date | string | null; detail?: string | null; id?: string | null };

function queue(key: string, rows: Row[], more: Partial<Queue> = {}): Queue | null {
  if (!rows.length) return null;
  const sorted = [...rows].sort((a, b) => +new Date(a.at ?? 0) - +new Date(b.at ?? 0));
  const oldestAt = sorted[0].at ? new Date(sorted[0].at) : null;
  return { key, count: rows.length, oldestAt, overdue: !!oldestAt && Date.now() - oldestAt.getTime() > OVERDUE_MS, detail: sorted[0].detail ?? null, id: rows.length === 1 ? (sorted[0].id ?? null) : null, ...more };
}

/** The first page each role sees: what's waiting for them, oldest first, and how TuCasa is doing. */
@Injectable()
export class OverviewService {
  constructor(
    private readonly ds: DataSource,
    private readonly staff: StaffService,
    private readonly zones: ZonesService,
    private readonly approvals: ApprovalsService,
    private readonly visits: VisitDeskService,
    private readonly renewals: RenewalsService,
    private readonly money: MoneyListService,
    private readonly bookings: BookingListService,
    private readonly help: HelpService,
  ) {}

  async view(user: Users, me: StaffMember, city?: string) {
    const seen = await this.zones.seen(me, { city });
    const powers = powersOf(me);
    const reads = me.role === 'read_only';
    const everywhere = !zonesSeen(me);
    const lead = me.role === 'ops' && (me.cityLead || me.headOfOps);
    const [cover, queues, zoneTable, cities, month, today, latest, asking, team, also] = await Promise.all([
      this.cover(me),
      reads ? [] : this.queues(user, me, powers, seen, city),
      me.role === 'super_admin' || lead ? this.zoneTable(seen) : null,
      me.role === 'super_admin' || me.role === 'finance' || reads ? this.byCity(city) : null,
      me.role === 'super_admin' || me.role === 'finance' || reads ? this.month(seen) : null,
      me.role === 'ops' ? this.visits.mine(user).then((r) => r.visits.filter((v: any) => v.startsAt && todayInLagos(new Date(v.startsAt)) === todayInLagos())) : null,
      me.role === 'super_admin' ? this.bookings.list(me, { city, tab: 'incoming' }).then((r) => r.items.slice(0, 3)) : null,
      me.role === 'support' ? this.help.list(me, {}).then((r) => r.items.slice(0, 3)) : null,
      lead ? this.team(me) : null,
      me.role === 'ops' ? this.also(seen) : null,
    ]);
    const list = (queues as (Queue | null)[]).filter((q): q is Queue => !!q).sort((a, b) => +(a.oldestAt ?? 0) - +(b.oldestAt ?? 0));
    return {
      today: todayInLagos(),
      name: user.firstName || personName(user),
      cover: { ...cover, everywhere },
      needs: list.reduce((t, q) => t + q.count, 0),
      queues: list,
      zones: zoneTable,
      cities,
      month,
      visitsToday: today,
      latestBookings: latest,
      asking,
      team,
      also,
    };
  }

  /** Where they work, and who to ask. */
  private async cover(me: StaffMember) {
    const [zones, everyone] = await Promise.all([this.staff.allZones(), this.staff.everyone()]);
    const seen = zonesSeen(me);
    const mine = seen ? zones.filter((z) => seen.includes(z.id)) : zones;
    const person = (m: StaffMember) => ({ userId: m.userId, name: personName(m.user) ?? 'Staff', role: roleName(m), zones: zones.filter((z) => m.zoneIds.includes(z.id)).map((z) => z.name), headOfOps: m.headOfOps });
    const leads = everyone.filter((m) => m.active && m.role === 'ops' && m.cityLead && !m.headOfOps && m.userId !== me.userId);
    // Lagos has two leads, so a lead sees the other one too.
    const cities = mine.map((z) => z.city);
    const near = leads.filter((m) => m.zoneIds.some((id) => cities.includes(zones.find((z) => z.id === id)?.city ?? '')));
    return {
      zones: mine.map((z) => ({ id: z.id, name: z.name, city: z.city, places: z.places })),
      cities: [...new Set(mine.map((z) => z.city))],
      leading: me.cityLead,
      leads: (seen ? near : leads).map(person),
      headOfOps: everyone.filter((m) => m.active && m.headOfOps && m.userId !== me.userId).map(person),
      withoutLead: zones.filter((z) => !everyone.some((m) => m.active && m.cityLead && !m.headOfOps && m.zoneIds.includes(z.id))).map((z) => z.name),
    };
  }

  // ─── Waiting on you ──────────────────────────────────────

  private async queues(user: Users, me: StaffMember, powers: StaffPower[], seen: string[] | null, city?: string): Promise<(Queue | null)[]> {
    const can = (p: StaffPower) => powers.includes(p);
    const lead = can('assign');
    const out: Promise<Queue | null | (Queue | null)[]>[] = [this.approvals.list(me).then((a) => queue('approvals', a.onYou.map((x) => ({ at: x.raisedAt, detail: x.title, id: x.id }))))];
    const asked = this.approvals.list(me).then((a) => queue('your_requests', [...a.onOthers].filter((x) => x.canTakeBack).map((x) => ({ at: x.raisedAt, detail: `${x.title}. Waiting for ${x.waitingOn}.`, id: x.id })), { overdue: false }));
    if (me.role !== 'super_admin') out.push(asked);
    if (can('home_checks')) out.push(this.visitQueues(user, me, lead, city), this.homeQueues(seen, lead));
    if (can('agents')) out.push(this.applications(me, seen), this.agentRequests(seen));
    if (can('suspend')) out.push(this.help.toSuspend(me, { city }).then((rows: any[]) => queue('suspend_asked', rows.map((r) => ({ at: r.at, id: r.userId, detail: r.name })))));
    if (can('flags')) out.push(this.flags(me, seen, lead));
    if (lead) out.push(this.paused(seen));
    if (can('money')) out.push(this.moneyQueues(me, city));
    if (can('identity')) out.push(this.checks(seen, city));
    if (can('support')) out.push(this.support(me, seen, city));
    return (await Promise.all(out)).flat();
  }

  private at(seen: string[] | null, column = 'p."zoneId"') {
    return seen ? `AND ${column} = ANY($1::text[])` : 'AND $1::text[] IS NULL';
  }

  private async visitQueues(user: Users, me: StaffMember, lead: boolean, city?: string) {
    const zones = await this.staff.allZones();
    const here = (name?: string | null) => !city || zones.find((z) => z.name === name)?.city === city;
    const [desk, mine] = await Promise.all([this.visits.desk(user), me.role === 'ops' ? this.visits.mine(user) : null]);
    const label = (v: any) => [homeName(v.home), v.startsAt && whenInLagos(new Date(v.startsAt))].filter(Boolean).join(', ');
    const own = (mine?.visits ?? []).filter((v: any) => v.status === 'booked' && !v.gotItAt).map((v: any) => ({ at: v.staffSince ?? v.createdAt, detail: label(v), id: v.id }));
    const out = [queue('confirm_visit', own)];
    if (lead)
      out.push(
        queue('suggested_times', desk.suggested.filter((v: any) => here(v.zone)).map((v: any) => ({ at: v.createdAt, detail: label(v), id: v.id }))),
        queue('visits_to_move', desk.toMove.filter((v: any) => here(v.zone)).map((v: any) => ({ at: v.toMoveSince, detail: `${v.staff?.name ?? 'Nobody'} is off on ${whenInLagos(new Date(v.startsAt)).split(',')[0]}`, id: v.id }))),
        queue('not_confirmed', desk.notConfirmed.filter((v: any) => here(v.zone) && v.staff?.userId !== me.userId).map((v: any) => ({ at: v.staffSince ?? v.createdAt, detail: `${v.staff?.name ?? 'Nobody'}, ${label(v)}`, id: v.id }))),
        queue('visits_to_book', desk.toBook.filter((h) => here(h.zone)).map((h) => ({ at: h.since, detail: [homeName(h.home), h.zone].filter(Boolean).join(', '), id: h.home.id }))),
      );
    return out;
  }

  private async homeQueues(seen: string[] | null, lead: boolean) {
    const who = personAs('lu');
    const from = `FROM "property" p JOIN "landlord" l ON l."id" = p."landlordId" JOIN "user" lu ON lu."id" = l."userId" WHERE p."removedAt" IS NULL ${this.at(seen)}`;
    const [review, yes, kept] = await Promise.all([
      // The visit is done, so all that's left is a decision.
      this.ds.query(
        `SELECT p."id", ${homeAs()} AS "home", COALESCE((SELECT MAX(v."endedAt") FROM "site_visits" v WHERE v."propertyId" = p."id" AND v."status" = 'done'), p."sentAt") AS "at" ${from} AND p."status"::text = 'pending'
           AND EXISTS (SELECT 1 FROM "site_visits" v WHERE v."propertyId" = p."id" AND v."status" = 'done' AND (NOT p."changesNeedVisit" OR v."endedAt" > p."changesAskedAt"))
           AND NOT EXISTS (SELECT 1 FROM "site_visits" v WHERE v."propertyId" = p."id" AND v."status" IN ('suggested', 'booked', 'on_the_way', 'started'))`,
        [seen],
      ),
      this.ds.query(`SELECT p."id", ${homeAs()} AS "home", ${who} AS "landlord", p."forYesSince" AS "at" ${from} AND p."status"::text = 'draft' AND p."forYesSince" < now() - interval '2 days'`, [seen]),
      this.ds.query(
        `SELECT p."id", ${homeAs()} AS "home", ${who} AS "landlord", (SELECT MAX(v."endedAt") FROM "site_visits" v WHERE v."propertyId" = p."id" AND v."status" = 'done') AS "at" ${from}
           AND p."status"::text = 'draft' AND p."listForMe" IS NOT NULL AND p."forYesSince" IS NULL AND EXISTS (SELECT 1 FROM "site_visits" v WHERE v."propertyId" = p."id" AND v."kind" = 'listing' AND v."status" = 'done')`,
        [seen],
      ),
    ]);
    return [
      queue('homes_to_review', review.map((r: any) => ({ at: r.at, detail: homeName(r.home), id: r.id }))),
      lead ? queue('waiting_for_yes', yes.map((r: any) => ({ at: r.at, detail: `${homeName(r.home)}. ${r.landlord} hasn't answered.`, id: r.id }))) : null,
      lead ? queue('kept_as_draft', kept.map((r: any) => ({ at: r.at, detail: `${homeName(r.home)}, for ${r.landlord}`, id: r.id }))) : null,
    ];
  }

  private async applications(me: StaffMember, seen: string[] | null) {
    const rows = await this.ds.query(
      `SELECT g."id", ${personAs('u')} AS "detail", g."areas", g."createdAt" AS "at" FROM "agent_profile" g JOIN "user" u ON u."id" = g."userId" WHERE g."kind"::text = 'tucasa' AND g."status"::text = 'pending' AND u."deletedAt" IS NULL`,
    );
    const zones = seen ? await this.staff.allZones() : [];
    const words = (areas: string | null) => zones.filter((z) => [z.city, ...z.places].some((x) => String(areas ?? '').toLowerCase().includes(x.toLowerCase())));
    return queue('applications', rows.filter((r: any) => !seen || !words(r.areas).length || words(r.areas).some((z: Zone) => seen.includes(z.id))));
  }

  private async agentRequests(seen: string[] | null) {
    const rows = await this.ds.query(
      `SELECT r."id", ${personAs('u')} AS "detail", r."createdAt" AS "at" FROM "agent_request" r JOIN "landlord" l ON l."id" = r."landlordId" JOIN "user" u ON u."id" = l."userId" WHERE r."status"::text = 'open'
          AND ($1::text[] IS NULL OR EXISTS (SELECT 1 FROM "property" p WHERE p."landlordId" = l."id" AND p."zoneId" = ANY($1)) OR NOT EXISTS (SELECT 1 FROM "property" p WHERE p."landlordId" = l."id" AND p."zoneId" IS NOT NULL))`,
      [seen],
    );
    return queue('agent_requests', rows);
  }

  private async flags(me: StaffMember, seen: string[] | null, lead: boolean) {
    const rows = await this.ds.query(
      `SELECT f."id", f."staffId", f."createdAt" AS "at", ${homeAs()} AS "home" FROM "property_flags" f JOIN "property" p ON p."id" = f."propertyId" WHERE (f."status"::text IN ('open', 'under_review') OR (f."askedAgainAt" IS NOT NULL AND f."lookedAgainAt" IS NULL)) ${this.at(seen)}`,
      [seen],
    );
    const line = (r: any) => ({ at: r.at, id: r.id, detail: homeName(r.home) });
    return [queue('your_flags', rows.filter((r: any) => r.staffId === me.userId).map(line)), lead || me.role === 'super_admin' ? queue('flags', rows.filter((r: any) => !r.staffId).map(line)) : null];
  }

  private async paused(seen: string[] | null) {
    const rows = await this.ds.query(
      `SELECT a."id", a."createdAt" AS "at", ${personAs('u')} AS "detail" FROM "visit_pauses" a JOIN "user" u ON u."id" = a."hostUserId" WHERE a."liftedAt" IS NULL
          AND ($1::text[] IS NULL OR EXISTS (SELECT 1 FROM "property" p JOIN "viewings" v ON v."propertyId" = p."id" WHERE v."hostUserId" = a."hostUserId" AND p."zoneId" = ANY($1)))`,
      [seen],
    );
    return queue('paused', rows, { overdue: false });
  }

  private async moneyQueues(me: StaffMember, city?: string) {
    const [due, failed, cases, changes] = await Promise.all([
      this.money.payouts(me, { tab: 'due', city }),
      this.money.payouts(me, { tab: 'failed', city }),
      this.ds.query(
        `SELECT c."id", c."status", c."createdAt" AS "at", c."reference", c."amountKobo", ${personAs('t')} AS "tenant" FROM "refund_cases" c JOIN "bookings" b ON b."id" = c."bookingId" JOIN "user" t ON t."id" = b."userId" JOIN "property" p ON p."id" = b."propertyId"
          WHERE c."status" IN ('to_decide', 'waiting') ${this.at(await this.zones.seen(me, { city }))}`,
        [await this.zones.seen(me, { city })],
      ),
      this.ds.query(`SELECT c."id", c."userId", c."createdAt" AS "at", ${personAs('u')} AS "detail" FROM "bank_changes" c JOIN "user" u ON u."id" = c."userId" WHERE c."status" = 'waiting'`),
    ]);
    const ready = due.items.filter((p) => p.step === 'due');
    const kobo = ready.reduce((t, p) => t + p.amountKobo, 0);
    const finance = me.role === 'finance';
    return [
      finance ? queue('payouts_due', ready.map((p) => ({ at: p.dueAt, detail: `${nairaFromKobo(kobo)} in total` })), { kobo }) : null,
      queue('payouts_failed', failed.items.map((p) => ({ at: p.dueAt, detail: `${p.name}, ${nairaFromKobo(p.amountKobo)}` })), { count: failed.total }),
      queue('refunds', cases.filter((c: any) => c.status === 'to_decide').map((c: any) => ({ at: c.at, id: c.id, detail: `${c.reference}, ${c.tenant}` }))),
      finance ? queue('refunds_waiting', cases.filter((c: any) => c.status === 'waiting').map((c: any) => ({ at: c.at, id: c.id, detail: `${c.reference}${c.amountKobo ? `, ${nairaFromKobo(Number(c.amountKobo))}` : ''}. A Head of ops or a Super admin approves it.` })), { overdue: false }) : null,
      // Finance approves these in Approvals, so Super admins already have them there.
      finance ? null : queue('bank_changes', changes),
    ];
  }

  private async checks(seen: string[] | null, city?: string) {
    const rows = await this.ds.query(
      `SELECT x."at", x."detail" FROM (
         SELECT c."sentAt" AS "at", ${personAs('u')} AS "detail", ARRAY(SELECT DISTINCT p."zoneId" FROM "property" p JOIN "bookings" b ON b."propertyId" = p."id" WHERE b."userId" = u."id" AND p."zoneId" IS NOT NULL) AS zones
           FROM "identity_checks" c JOIN "user" u ON u."id" = c."userId" WHERE c."status" = 'pending'
         UNION ALL
         SELECT v."updatedAt", ${personAs('u')}, ARRAY(SELECT DISTINCT p."zoneId" FROM "property" p WHERE p."landlordId" = v."landlordId" AND p."zoneId" IS NOT NULL)
           FROM "landlord_verification" v JOIN "landlord" l ON l."id" = v."landlordId" JOIN "user" u ON u."id" = l."userId" WHERE v."identityVerificationStatus"::text = 'pending' OR v."cacStatus"::text = 'pending') x
       WHERE $1::text[] IS NULL OR x.zones::text[] && $1 ${city ? '' : 'OR cardinality(x.zones) = 0'}`,
      [seen],
    );
    return queue('id_checks', rows);
  }

  private async support(me: StaffMember, seen: string[] | null, city?: string) {
    const [asks, reports, missed, caution, reviews, living, cases] = await Promise.all([
      this.help.list(me, { city }),
      this.help.reports(me, { city }),
      this.ds.query(
        `SELECT v."id", COALESCE(v."disputedAt", m."answeredAt") AS "at", ${homeAs()} AS "home" FROM "viewings" v JOIN "property" p ON p."id" = v."propertyId" LEFT JOIN "missed_visits" m ON m."viewingId" = v."id"
          WHERE ((v."disputedAt" IS NOT NULL AND v."disputeClosedAt" IS NULL) OR (v."disputedAt" IS NULL AND m."answer" IN ('forgot_code', 'tenant_missing') AND m."decision" IS NULL)) ${this.at(seen)}`,
        [seen],
      ),
      this.ds.query(`SELECT m."id", m."disputedAt" AS "at", ${homeAs()} AS "home" FROM "move_outs" m JOIN "bookings" b ON b."id" = m."bookingId" JOIN "property" p ON p."id" = b."propertyId" WHERE m."disputedAt" IS NOT NULL AND m."decidedAt" IS NULL ${this.at(seen)}`, [seen]),
      this.ds.query(`SELECT r."id", r."createdAt" AS "at", ${homeAs()} AS "home" FROM "review_reports" r JOIN "review" w ON w."id" = r."reviewId" JOIN "property" p ON p."id" = w."propertyId" WHERE r."decidedAt" IS NULL ${this.at(seen)}`, [seen]),
      this.ds.query(`SELECT m."id", m."createdAt" AS "at", ${homeAs()} AS "home" FROM "living_mismatches" m JOIN "property" p ON p."id" = m."propertyId" WHERE m."decidedAt" IS NULL ${this.at(seen)}`, [seen]),
      this.ds.query(`SELECT "id", "createdAt" AS "at", "reference" || CASE WHEN "status" = 'waiting' THEN ' is waiting for a second approver' ELSE ' is with Finance' END AS "detail" FROM "refund_cases" WHERE "openedById" = $1 AND "status" IN ('to_decide', 'waiting')`, [me.userId]),
    ]);
    const homes = (rows: any[]) => rows.map((r) => ({ at: r.at, id: r.id, detail: homeName(r.home) }));
    return [
      queue('help', asks.items.map((h: any) => ({ at: h.waitingSince, id: h.id, detail: h.name }))),
      queue('reports', reports.items.map((r: any) => ({ at: r.createdAt, id: r.id, detail: `About ${r.sender.name}` }))),
      queue('missed', homes(missed)),
      queue('caution', homes(caution)),
      queue('review_reports', homes(reviews)),
      queue('living', homes(living)),
      me.role === 'support' ? queue('your_refund_cases', cases, { overdue: false }) : null,
    ];
  }

  // ─── How TuCasa is doing ─────────────────────────────────

  /** Each zone, for the people who run Ops. */
  private async zoneTable(seen: string[] | null) {
    const [zones, everyone, rows] = await Promise.all([
      this.staff.allZones(),
      this.staff.everyone(),
      this.ds.query(
        `SELECT z."id",
                (SELECT COUNT(*)::int FROM "property" p WHERE p."zoneId" = z."id" AND p."removedAt" IS NULL AND (p."status"::text = 'pending' OR (p."status"::text = 'draft' AND p."listForMe" IS NOT NULL AND p."filledAt" IS NULL))
                   AND NOT EXISTS (SELECT 1 FROM "site_visits" v WHERE v."propertyId" = p."id" AND v."status" IN ('suggested', 'booked', 'on_the_way', 'started', 'done'))) AS "toBook",
                (SELECT COUNT(*)::int FROM "site_visits" v WHERE v."zoneId" = z."id" AND v."status" NOT IN ('cancelled', 'suggested') AND v."startsAt" >= $1::timestamptz AND v."startsAt" < $1::timestamptz + interval '7 days') AS "visits",
                (SELECT COUNT(*)::int FROM "property_flags" f JOIN "property" p ON p."id" = f."propertyId" WHERE p."zoneId" = z."id" AND f."status"::text IN ('open', 'under_review')) AS "flags",
                (SELECT COUNT(*)::int FROM "property_flags" f JOIN "property" p ON p."id" = f."propertyId" WHERE p."zoneId" = z."id" AND f."status"::text = 'open' AND f."createdAt" < now() - interval '48 hours') AS "lateFlags",
                (SELECT COUNT(*)::int FROM "property" p WHERE p."zoneId" = z."id" AND p."removedAt" IS NULL AND p."status"::text = 'pending' AND p."sentAt" < now() - interval '48 hours'
                   AND NOT EXISTS (SELECT 1 FROM "site_visits" v WHERE v."propertyId" = p."id" AND v."status" IN ('suggested', 'booked', 'on_the_way', 'started', 'done'))) AS "lateVisits"
           FROM "zones" z ORDER BY z."position"`,
        [`${mondayOf(todayInLagos())}T00:00:00+01:00`],
      ),
    ]);
    return rows
      .filter((r: any) => !seen || seen.includes(r.id))
      .map((r: any) => {
        const z = zones.find((x) => x.id === r.id)!;
        const leads = everyone.filter((m) => m.active && m.cityLead && !m.headOfOps && m.zoneIds.includes(r.id)).map((m) => personName(m.user));
        return { ...r, name: z.name, city: z.city, lead: leads[0] ?? null, coveredBy: leads.length ? null : (personName(everyone.find((m) => m.active && m.headOfOps)?.user) ?? null) };
      });
  }

  /** The people a lead looks after. */
  private async team(me: StaffMember) {
    const everyone = (await this.staff.everyone()).filter((m) => m.active && m.role === 'ops' && m.userId !== me.userId && (me.headOfOps || (!m.headOfOps && m.zoneIds.some((z) => me.zoneIds.includes(z)))));
    const [rows, zones] = await Promise.all([
      this.ds.query(
        `SELECT u.id, (SELECT COUNT(*)::int FROM "site_visits" v WHERE v."staffId" = u.id AND v."status" NOT IN ('cancelled', 'suggested') AND v."startsAt" >= $2::timestamptz AND v."startsAt" < $2::timestamptz + interval '7 days') AS "visits",
                (SELECT COUNT(*)::int FROM "property_flags" f WHERE f."staffId" = u.id AND f."status"::text IN ('open', 'under_review')) AS "flags" FROM unnest($1::uuid[]) AS u(id)`,
        [everyone.map((m) => m.userId), `${mondayOf(todayInLagos())}T00:00:00+01:00`],
      ),
      this.zones.names(),
    ]);
    return everyone.map((m) => {
      const r = rows.find((x: any) => x.id === m.userId);
      return { userId: m.userId, name: personName(m.user) ?? 'Staff', role: roleName(m), zones: m.zoneIds.map((z) => zones.get(z) ?? z), visits: r?.visits ?? 0, flags: r?.flags ?? 0, lastActiveAt: m.lastActiveAt };
    });
  }

  /** This month by city. Homes in no zone yet are "Somewhere else". */
  private async byCity(city?: string) {
    const { start } = months();
    const rows = await this.ds.query(
      `SELECT COALESCE(z."city", 'Somewhere else') AS "city", MIN(z."position") AS "position", COUNT(DISTINCT b."id") FILTER (WHERE b."createdAt" >= $1)::int AS "bookings",
              COALESCE(SUM((SELECT SUM(y."amountKobo") FROM "payments" y WHERE y."bookingId" = b."id" AND y."paidAt" >= $1 AND y."status"::text IN ('SUCCESS', 'REVERSED', 'REQUIRES_REVIEW'))), 0) AS "in",
              COALESCE(SUM((SELECT SUM(o."amountKobo") FROM "payouts" o WHERE o."bookingId" = b."id" AND o."processedAt" >= $1 AND o."status"::text = 'SUCCESS')), 0) AS "out",
              COALESCE(SUM((SELECT SUM(r."amountKobo") FROM "refunds" r WHERE r."bookingId" = b."id" AND r."processedAt" >= $1 AND r."status"::text = 'SUCCESS')), 0) AS "refunded"
         FROM "property" p LEFT JOIN "zones" z ON z."id" = p."zoneId" LEFT JOIN "bookings" b ON b."propertyId" = p."id" GROUP BY z."city"`,
      [start],
    );
    const live = await this.ds.query(`SELECT COALESCE(z."city", 'Somewhere else') AS "city", COUNT(*)::int AS "n" FROM "property" p LEFT JOIN "zones" z ON z."id" = p."zoneId" WHERE p."status"::text = 'published' AND p."removedAt" IS NULL GROUP BY 1`);
    const names = [...new Set((await this.staff.allZones()).map((z) => z.city)), 'Somewhere else'];
    return names
      .filter((name) => !city || name === city)
      .map((name) => {
        const r = rows.find((x: any) => x.city === name);
        return { city: name, bookings: r?.bookings ?? 0, inKobo: Number(r?.in ?? 0), outKobo: Number(r?.out ?? 0), refundedKobo: Number(r?.refunded ?? 0), homesLive: live.find((x: any) => x.city === name)?.n ?? 0 };
      })
      .filter((r) => r.city !== 'Somewhere else' || r.bookings || r.inKobo || r.homesLive);
  }

  private async month(seen: string[] | null) {
    const { start, last } = months();
    const booked = `FROM "bookings" b JOIN "property" p ON p."id" = b."propertyId"`;
    const [[people], [money], [held], [sent], [bookings], days] = await Promise.all([
      this.ds.query(
        `SELECT COUNT(*)::int AS "joined", COUNT(*) FILTER (WHERE "role"::text = 'tenant')::int AS "tenants", COUNT(*) FILTER (WHERE "role"::text = 'landlord')::int AS "landlords", (SELECT COUNT(*)::int FROM "agent_request" WHERE "status"::text = 'open') AS "wantAgents"
           FROM "user" WHERE "createdAt" >= $1 AND "deletedAt" IS NULL AND "role"::text IN ('tenant', 'landlord', 'agent')`,
        [start],
      ),
      this.ds.query(
        `SELECT COALESCE(SUM(y."amountKobo") FILTER (WHERE y."paidAt" >= $2), 0) AS "in", COALESCE(SUM(y."amountKobo") FILTER (WHERE y."paidAt" < $2), 0) AS "before",
                (SELECT COALESCE(SUM(r."amountKobo"), 0) FROM "refunds" r JOIN "bookings" b ON b."id" = r."bookingId" JOIN "property" p ON p."id" = b."propertyId" WHERE r."status"::text = 'SUCCESS' AND r."processedAt" >= $2 ${this.at(seen)}) AS "refunded"
           FROM "payments" y JOIN "bookings" b ON b."id" = y."bookingId" JOIN "property" p ON p."id" = b."propertyId" WHERE y."paidAt" >= $3 AND y."status"::text IN ('SUCCESS', 'REVERSED', 'REQUIRES_REVIEW') ${this.at(seen)}`,
        [seen, start, last],
      ),
      this.ds.query(
        `SELECT COALESCE(SUM(a."amountKobo"), 0) AS "kobo" FROM "payment_allocations" a JOIN "payments" y ON y."id" = a."paymentId" AND y."status"::text = 'SUCCESS' JOIN "bookings" b ON b."id" = a."bookingId" JOIN "property" p ON p."id" = b."propertyId"
          WHERE a."status"::text = 'HELD' AND a."type"::text IN ('RENT', 'AGENT_COMMISSION') ${this.at(seen)}`,
        [seen],
      ),
      this.ds.query(
        `SELECT COALESCE(SUM(o."amountKobo"), 0) AS "kobo", COUNT(DISTINCT COALESCE(o."agentId"::text, o."landlordId"::text, o."viewingId"::text))::int AS "people" FROM "payouts" o LEFT JOIN "viewings" v ON v."id" = o."viewingId" LEFT JOIN "bookings" b ON b."id" = COALESCE(o."bookingId", v."bookingId") LEFT JOIN "property" p ON p."id" = COALESCE(v."propertyId", b."propertyId")
          WHERE o."status"::text = 'SUCCESS' AND o."processedAt" >= $2 ${this.at(seen)}`,
        [seen, start],
      ),
      this.ds.query(`SELECT COUNT(*)::int AS "n" ${booked} WHERE b."createdAt" >= $2 ${this.at(seen)}`, [seen, start]),
      this.ds.query(
        `SELECT d."day"::date::text AS "day", COALESCE((SELECT SUM(y."amountKobo") FROM "payments" y JOIN "bookings" b ON b."id" = y."bookingId" JOIN "property" p ON p."id" = b."propertyId"
                 WHERE y."status"::text IN ('SUCCESS', 'REVERSED', 'REQUIRES_REVIEW') AND (y."paidAt" AT TIME ZONE 'Africa/Lagos')::date = d."day"::date ${this.at(seen)}), 0) AS "kobo"
           FROM generate_series($2::date, $3::date, interval '1 day') AS d("day") ORDER BY 1`,
        [seen, `${todayInLagos().slice(0, 8)}01`, todayInLagos()],
      ),
    ]);
    return {
      ...people,
      inKobo: Number(money.in),
      lastMonthKobo: Number(money.before),
      refundedKobo: Number(money.refunded),
      heldKobo: Number(held.kobo),
      outKobo: Number(sent.kobo),
      outPeople: sent.people,
      bookings: bookings.n,
      days: days.map((d: any) => ({ day: d.day, kobo: Number(d.kobo) })),
    };
  }

  /** Two quiet lines at the bottom for Ops. */
  private async also(seen: string[] | null) {
    const [renewals, [repairs]] = await Promise.all([
      this.renewals.forOps(seen),
      this.ds.query(`SELECT COUNT(*)::int AS "n" FROM "repairs" r JOIN "property" p ON p."id" = r."propertyId" WHERE r."status"::text = 'open' AND r."opsSince" IS NOT NULL ${this.at(seen)}`, [seen]),
    ]);
    return { renewals: renewals.length, repairs: repairs.n };
  }
}
