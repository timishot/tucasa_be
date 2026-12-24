import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { Users } from '@database/entities';
import type { StaffMember } from '@entities/staff/staff-member.entity';
import { personName } from '@/common/utils/format';
import { agentSiteUrl, siteUrl } from '@/common/utils/site';
import { MailService } from '@/modules/mail/mail.service';
import { ReviewsService } from '@/modules/reviews/reviews.service';
import { LANDLORD_ZONES, LANDLORD_ZONES_OF_USER, TENANT_ZONES } from '@/modules/staff/staff-items.service';
import { StaffService } from '@/modules/staff/staff.service';
import { ViewingsService } from '@/modules/viewings/viewings.service';
import type { LandlordsDto, UsersDto } from './desk.dto';
import { checksAs, csv, day, Filter, homeAs, idCheckOf, like, MOST_IN_A_FILE, naira, PAGE, personAs } from './sql';
import { HelpService } from './help.service';
import { AGENT, BOOKING_STEP } from './booking-list.service';
import { ZonesService } from './zones.service';

const NAME = personAs('u');
const ZONES = `(${TENANT_ZONES} || ${LANDLORD_ZONES_OF_USER})`;
const DELETED = 'Account deleted';

const USER = `u."id", ${NAME} AS "name", u."email", u."phoneNumber" AS "phone", u."image", u."role"::text AS "role", u."createdAt" AS "joinedAt",
  COALESCE(u."banned", false) AS "suspended", ${checksAs()} AS "checks", ${ZONES} AS "zoneIds"`;

/** Rent and kept caution fees that reached a landlord, or are on their way. */
const EARNED = `(SELECT COALESCE(SUM(a."amountKobo"), 0) FROM "payment_allocations" a JOIN "bookings" b ON b."id" = a."bookingId" JOIN "property" p ON p."id" = b."propertyId"
  JOIN "payments" y ON y."id" = a."paymentId" AND y."status" = 'SUCCESS'
  WHERE p."landlordId" = l."id" AND a."beneficiaryType"::text = 'LANDLORD' AND a."status"::text <> 'REFUNDED')`;
const AGENTS = `(SELECT COALESCE(json_agg(json_build_object('id', g."id", 'name', ${personAs('au')}, 'homes', cardinality(s."propertyIds"), 'assignmentId', s."id", 'kind', g."kind")), '[]')
  FROM "agent_assignment" s JOIN "agent_profile" g ON g."id" = s."agentId" JOIN "user" au ON au."id" = g."userId" WHERE s."landlordId" = l."id" AND s."status" = 'active')`;
const WANTS = `(SELECT r."id" FROM "agent_request" r WHERE r."landlordId" = l."id" AND r."status" = 'open' LIMIT 1)`;
const HOMES = `(SELECT COUNT(*)::int FROM "property" p WHERE p."landlordId" = l."id" AND p."removedAt" IS NULL AND p."status" <> 'draft')`;

/** Tenants, landlords and agents, for staff. */
@Injectable()
export class PeopleService {
  constructor(
    private readonly ds: DataSource,
    private readonly staff: StaffService,
    private readonly zones: ZonesService,
    private readonly viewings: ViewingsService,
    private readonly reviews: ReviewsService,
    private readonly mail: MailService,
    private readonly help: HelpService,
  ) {}

  // ─── Users ───────────────────────────────────────────────

  private byChecks(f: Filter, checks: UsersDto['checks']) {
    const check = `COALESCE(${idCheckOf()}, 'none')`;
    const all = `u."emailVerified" AND u."phoneNumberVerified" AND ${check} = 'checked'`;
    if (checks === 'all') f.and(all);
    if (checks === 'waiting') f.and(`${check} = 'waiting'`);
    if (checks === 'missing') f.and(`(${all}) IS NOT TRUE`);
  }

  private async usersWhere(me: StaffMember, q: UsersDto, tab = true) {
    const f = new Filter().and(`u."role"::text IN ('tenant', 'landlord', 'agent')`).and(`u."deletedAt" IS NULL`);
    const zones = await this.zones.seen(me, q);
    if (zones) f.and(this.zones.people(ZONES, q), zones);
    if (q.search) {
      const s = like(q.search);
      f.and(`${NAME} ILIKE ? OR u."email" ILIKE ? OR u."phoneNumber" ILIKE ?`, s, s, s);
    }
    this.byChecks(f, q.checks);
    if (tab && q.role) f.and(`u."role"::text = ?`, q.role);
    if (tab && q.suspended) f.and(`u."banned"`);
    return f;
  }

  async users(me: StaffMember, q: UsersDto) {
    const page = q.page ?? 1;
    const [f, everyone] = await Promise.all([this.usersWhere(me, q), this.usersWhere(me, q, false)]);
    const [items, [{ total }], [counts]] = await Promise.all([
      this.ds.query(`SELECT ${USER} FROM "user" u ${f.sql} ORDER BY u."createdAt" DESC, u."id" LIMIT ${PAGE} OFFSET ${(page - 1) * PAGE}`, f.args),
      this.ds.query(`SELECT COUNT(*)::int AS total FROM "user" u ${f.sql}`, f.args),
      this.ds.query(
        `SELECT COUNT(*)::int AS "all", COUNT(*) FILTER (WHERE u."role" = 'tenant')::int AS "tenants", COUNT(*) FILTER (WHERE u."banned")::int AS "suspended" FROM "user" u ${everyone.sql}`,
        everyone.args,
      ),
    ]);
    return { items, total, page, limit: PAGE, counts };
  }

  async exportUsers(me: StaffMember, q: UsersDto): Promise<string> {
    const f = await this.usersWhere(me, q);
    const rows = await this.ds.query(`SELECT ${USER} FROM "user" u ${f.sql} ORDER BY u."createdAt" DESC LIMIT ${MOST_IN_A_FILE}`, f.args);
    await this.staff.log(me, { did: `Downloaded the list of users, ${rows.length} ${rows.length === 1 ? 'person' : 'people'}`, itemType: 'export' });
    return csv([
      ['Name', 'Role', 'Email', 'Phone', 'Email checked', 'Phone checked', 'Identity', 'Joined', 'Suspended'],
      ...rows.map((r: any) => [r.name, r.role, r.email, r.phone, r.checks.email ? 'Yes' : 'No', r.checks.phone ? 'Yes' : 'No', r.checks.identity, day(r.joinedAt), r.suspended ? 'Yes' : 'No']),
    ]);
  }

  async user(me: StaffMember, id: string) {
    const [u] = await this.ds.query(
      `SELECT ${USER}, u."banReason" AS "suspendedWhy", (SELECT l."id" FROM "landlord" l WHERE l."userId" = u."id" LIMIT 1) AS "landlordId",
              (SELECT g."id" FROM "agent_profile" g WHERE g."userId" = u."id" LIMIT 1) AS "agentId"
         FROM "user" u WHERE u."id" = $1 AND u."deletedAt" IS NULL AND u."role"::text IN ('tenant', 'landlord', 'agent')`,
      [id],
    );
    if (!u) throw new NotFoundException('No user with this link');
    const [bookings, identity, warnings, suspensions, history, visits, reports, asked] = await Promise.all([
      this.ds.query(
        `SELECT b."id", b."bookingReference" AS "reference", b."moveInDate"::text AS "moveInDate", ${BOOKING_STEP} AS "step", b."createdAt", ${homeAs()} AS "home", ${AGENT} AS "agent",
                (SELECT y."amountKobo" FROM "payments" y WHERE y."bookingId" = b."id" ORDER BY (y."status" = 'SUCCESS') DESC, y."createdAt" DESC LIMIT 1) AS "amountKobo"
           FROM "bookings" b JOIN "property" p ON p."id" = b."propertyId" WHERE b."userId" = $1 ORDER BY b."createdAt" DESC LIMIT 50`,
        [id],
      ),
      this.ds.query(`SELECT "status", "documentType", "reason", "sentAt", "checkedAt", "checkedBy" FROM "identity_checks" WHERE "userId" = $1`, [id]),
      this.ds.query(`SELECT "id", "text", "createdAt" FROM "warnings" WHERE "userId" = $1 ORDER BY "createdAt" DESC`, [id]),
      this.ds.query(`SELECT "createdAt" FROM "staff_log" WHERE "itemType" = 'user' AND "itemId" = $1 AND "did" LIKE 'Suspended %' ORDER BY "createdAt" DESC LIMIT 1`, [id]),
      this.staff.history('user', id),
      this.ds.query(`SELECT COUNT(*)::int AS n FROM "viewings" WHERE ("tenantId" = $1 OR "hostUserId" = $1) AND "status"::text IN ('requested', 'confirmed') AND "startsAt" > now()`, [id]),
      this.ds.query(`SELECT COUNT(*)::int AS n FROM "message_reports" WHERE "senderId" = $1`, [id]),
      this.help.toSuspend(me, { userId: id }),
    ]);
    const checker = identity[0]?.checkedBy ? await this.staff.person(identity[0].checkedBy) : null;
    return {
      ...u,
      suspendedWhy: u.suspended ? u.suspendedWhy : null,
      suspendedAt: u.suspended ? (suspensions[0]?.createdAt ?? null) : null,
      bookings: bookings.map((b: any) => ({ ...b, amountKobo: b.amountKobo == null ? null : Number(b.amountKobo) })),
      identity: identity[0] ? { ...identity[0], checkedBy: personName(checker?.user) } : null,
      warnings,
      reports: reports[0].n,
      upcomingInspections: visits[0].n,
      /** Support asked for them to be suspended, or they've had a second warning. */
      askedToSuspend: asked[0] ?? null,
      history,
    };
  }

  /** What they wrote to TuCasa and were told, newest first. Private chats with other people stay private. */
  async helpOf(id: string) {
    return this.ds.query(
      `SELECT m."id", m."topic", m."message", m."createdAt", m."solvedAt", (SELECT COUNT(*)::int FROM "support_replies" r WHERE r."messageId" = m."id") AS "replies"
         FROM "support_message" m JOIN "user" u ON u."id" = $1 WHERE m."userId" = $1 OR (m."userId" IS NULL AND u."emailVerified" AND LOWER(m."email") = LOWER(u."email")) ORDER BY m."createdAt" DESC LIMIT 50`,
      [id],
    );
  }

  // ─── Suspending ──────────────────────────────────────────

  private async account(id: string) {
    const u = await this.ds.getRepository(Users).findOneBy({ id });
    if (!u || u.banReason === DELETED) throw new NotFoundException('No user with this link');
    if (!['tenant', 'landlord', 'agent'].includes(u.role)) throw new BadRequestException('Staff access is turned off in Settings, under Staff');
    return u;
  }

  async suspend(me: StaffMember, id: string, why: string) {
    const u = await this.account(id);
    if (u.banned) throw new ConflictException('This account is already suspended');
    await this.ds.transaction(async (em) => {
      await em.update(Users, id, { banned: true, banReason: why.trim() });
      await em.query(`DELETE FROM "session" WHERE "userId" = $1`, [id]);
    });
    const name = personName(u) ?? u.email;
    await this.staff.log(me, { did: `Suspended ${name}`, itemType: 'user', itemId: id, item: name, why: why.trim(), zoneId: await this.zones.firstOf(id) });
    await this.help.settled(me, id);
    // Their homes stop showing by themselves; paid inspections go back to whoever paid.
    await this.viewings.cancelForPerson(id);
    void this.mail
      .sendAgentNotice(u.email, 'Your TuCasa account is suspended', [
        "You can't log in, book or message anyone until we lift it. Any inspections you had coming up are cancelled and refunded.",
        'If you think we got this wrong, write to us from the Contact us page.',
      ], undefined, undefined, true)
      .catch(() => undefined);
    return this.user(me, id);
  }

  async lift(me: StaffMember, id: string) {
    const u = await this.account(id);
    if (!u.banned) throw new ConflictException("This account isn't suspended");
    await this.ds.getRepository(Users).update(id, { banned: false, banReason: null as never });
    const name = personName(u) ?? u.email;
    await this.staff.log(me, { did: `Lifted ${name}'s suspension`, itemType: 'user', itemId: id, item: name, zoneId: await this.zones.firstOf(id) });
    void this.mail.sendAgentNotice(u.email, 'Your TuCasa account is working again', ['We lifted the suspension, so you can log in as before. Inspections that were cancelled need to be booked again.']).catch(() => undefined);
    return this.user(me, id);
  }

  /** Ops looked at what Support sent and left them be. */
  async dontSuspend(me: StaffMember, id: string, why: string) {
    const u = await this.account(id);
    await this.help.settled(me, id);
    const name = personName(u) ?? u.email;
    await this.staff.log(me, { did: `Decided not to suspend ${name}`, itemType: 'user', itemId: id, item: name, why: why.trim(), zoneId: await this.zones.firstOf(id) });
    return this.user(me, id);
  }

  /** A note from TuCasa, by email and in their notifications. */
  async message(me: StaffMember, id: string, text: string) {
    const u = await this.account(id);
    if (u.banned) throw new ConflictException("This account is suspended, so they won't see it");
    const name = personName(u) ?? u.email;
    await this.mail.sendAgentNotice(u.email, 'A message from TuCasa', [text.trim(), 'To write back, use the Contact us page.']);
    await this.staff.log(me, { did: `Messaged ${name}`, itemType: 'user', itemId: id, item: name, why: text.trim(), zoneId: await this.zones.firstOf(id) });
    return { ok: true };
  }

  /** Asks them to send their ID, with the page to do it on. */
  async idLink(me: StaffMember, id: string) {
    const u = await this.account(id);
    if (u.banned) throw new ConflictException("This account is suspended, so they can't send an ID");
    const [{ identity }] = await this.ds.query(`SELECT COALESCE(${idCheckOf()}, 'none') AS "identity" FROM "user" u WHERE u."id" = $1`, [id]);
    if (identity === 'checked') throw new ConflictException('Their ID is already checked');
    const url = { landlord: `${siteUrl()}/landlord/profile/edit?section=documents`, agent: `${agentSiteUrl()}/profile?section=documents` }[u.role as string] ?? `${siteUrl()}/tenant/id-check`;
    await this.mail.sendAgentNotice(u.email, 'Send us your ID', ['Please send us a clear photo of your ID, so you can use everything on TuCasa.'], { url, label: 'Send my ID' });
    const name = personName(u) ?? u.email;
    await this.staff.log(me, { did: `Sent ${name} a link for their ID`, itemType: 'user', itemId: id, item: name, zoneId: await this.zones.firstOf(id) });
    return { ok: true };
  }

  // ─── Landlords ───────────────────────────────────────────

  private async landlordsWhere(me: StaffMember, q: LandlordsDto) {
    const f = new Filter().and(`u."deletedAt" IS NULL`);
    const zones = await this.zones.seen(me, q);
    if (zones) f.and(this.zones.people(LANDLORD_ZONES, q), zones);
    if (q.search) {
      const s = like(q.search);
      f.and(`${NAME} ILIKE ? OR u."email" ILIKE ? OR l."businessName" ILIKE ?`, s, s, s);
    }
    this.byChecks(f, q.checks);
    const run = `EXISTS (SELECT 1 FROM "agent_assignment" s WHERE s."landlordId" = l."id" AND s."status" = 'active')`;
    if (q.managed === 'agent') f.and(run);
    if (q.managed === 'self') f.and(`NOT ${run} AND ${WANTS} IS NULL`);
    if (q.managed === 'wants') f.and(`${WANTS} IS NOT NULL`);
    return f;
  }

  private rows(f: Filter, page: string) {
    return this.ds
      .query(
        `SELECT l."id", l."userId", ${NAME} AS "name", u."email", u."image", l."type", l."businessName", COALESCE(u."banned", false) AS "suspended", ${checksAs()} AS "checks",
                ${LANDLORD_ZONES} AS "zoneIds", ${AGENTS} AS "agents", ${WANTS} AS "wantsAgent", ${HOMES} AS "homes", ${EARNED} AS "earnedKobo", l."createdAt" AS "since",
                ARRAY(SELECT DISTINCT p."lga" FROM "property" p WHERE p."landlordId" = l."id" AND p."removedAt" IS NULL AND p."lga" IS NOT NULL) AS "places"
           FROM "landlord" l JOIN "user" u ON u."id" = l."userId" ${f.sql} ORDER BY l."createdAt" DESC, l."id" ${page}`,
        f.args,
      )
      .then((rows: any[]) => rows.map((r) => ({ ...r, earnedKobo: Number(r.earnedKobo) })));
  }

  async landlords(me: StaffMember, q: LandlordsDto) {
    const page = q.page ?? 1;
    const f = await this.landlordsWhere(me, q);
    const [items, [{ total }]] = await Promise.all([
      this.rows(f, `LIMIT ${PAGE} OFFSET ${(page - 1) * PAGE}`),
      this.ds.query(`SELECT COUNT(*)::int AS total FROM "landlord" l JOIN "user" u ON u."id" = l."userId" ${f.sql}`, f.args),
    ]);
    return { items, total, page, limit: PAGE };
  }

  async exportLandlords(me: StaffMember, q: LandlordsDto): Promise<string> {
    const rows = await this.rows(await this.landlordsWhere(me, q), `LIMIT ${MOST_IN_A_FILE}`);
    const names = await this.zones.names();
    await this.staff.log(me, { did: `Downloaded the list of landlords, ${rows.length} ${rows.length === 1 ? 'person' : 'people'}`, itemType: 'export' });
    return csv([
      ['Landlord', 'Email', 'Homes', 'Zones', 'Agent', 'Earned (NGN)', 'Identity', 'Since'],
      ...rows.map((r) => [r.name, r.email, r.homes, r.zoneIds.map((z: string) => names.get(z) ?? z).join('; '), r.agents.map((a: any) => a.name).join('; ') || (r.wantsAgent ? 'Wants an agent' : 'Self'), naira(r.earnedKobo), r.checks.identity, day(r.since)]),
    ]);
  }

  async landlord(me: StaffMember, id: string) {
    const [l] = await this.rows(new Filter().and(`l."id" = ? AND u."deletedAt" IS NULL`, id), 'LIMIT 1');
    if (!l) throw new NotFoundException('No landlord with this link');
    const [homes, year, answer, pause, ratings, history, contact, setUp] = await Promise.all([
      this.ds.query(
        `SELECT ${homeAs()} AS "home", p."price", p."period", p."createdAt", p."listedById" IS NOT NULL AS "listedByAgent"
           FROM "property" p WHERE p."landlordId" = $1 AND p."removedAt" IS NULL ORDER BY (p."status" = 'published') DESC, p."createdAt" DESC`,
        [id],
      ),
      this.ds.query(
        `SELECT COALESCE(SUM(a."amountKobo"), 0) AS kobo FROM "payment_allocations" a JOIN "bookings" b ON b."id" = a."bookingId" JOIN "property" p ON p."id" = b."propertyId"
           JOIN "payments" y ON y."id" = a."paymentId" AND y."status" = 'SUCCESS'
          WHERE p."landlordId" = $1 AND a."beneficiaryType"::text = 'LANDLORD' AND a."status"::text <> 'REFUNDED' AND y."paidAt" >= date_trunc('year', now())`,
        [id],
      ),
      this.ds.query(
        `SELECT AVG(EXTRACT(EPOCH FROM b."confirmedAt" - b."createdAt")) / 3600 AS hours FROM "bookings" b JOIN "property" p ON p."id" = b."propertyId" WHERE p."landlordId" = $1 AND b."confirmedAt" IS NOT NULL`,
        [id],
      ),
      this.ds.query(`SELECT "id", "createdAt" AS "since" FROM "visit_pauses" WHERE "hostUserId" = $1 AND "liftedAt" IS NULL LIMIT 1`, [l.userId]),
      this.reviews.ratings([id]),
      this.historyOf([['landlord', id], ['user', l.userId]]),
      this.ds.query(`SELECT "phoneNumber" AS "phone", "banReason" AS "why" FROM "user" WHERE "id" = $1`, [l.userId]),
      this.ds.query(`SELECT "payoutBankName" AS "bankName", RIGHT("payoutAccountNumber", 4) AS "last4", "payoutAccountName" AS "accountName" FROM "landlord" WHERE "id" = $1`, [id]),
    ]);
    return {
      ...l,
      phone: contact[0]?.phone ?? null,
      homesList: homes.map((h: any) => ({ ...h.home, price: Number(h.price), period: h.period, createdAt: h.createdAt })),
      earnedThisYearKobo: Number(year[0].kobo),
      answerHours: answer[0].hours == null ? null : Math.max(1, Math.round(Number(answer[0].hours))),
      rating: ratings.get(id) ?? null,
      pause: pause[0] ?? null,
      payoutAccount: setUp[0]?.last4 ? setUp[0] : null,
      history,
    };
  }

  /** The log for one person under more than one heading. */
  private async historyOf(of: [string, string][]) {
    const rows = (await Promise.all(of.map(([type, id]) => this.staff.history(type, id)))).flat();
    return rows.sort((a: any, b: any) => +new Date(b.at) - +new Date(a.at)).slice(0, 30);
  }
}
