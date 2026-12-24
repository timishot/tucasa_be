import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { DataSource, IsNull } from 'typeorm';
import { Users } from '@database/entities';
import { Message } from '@entities/message/message.entity';
import { MessageReport, Warning, type ReportDecision, type ReportWhy } from '@entities/message/message-report.entity';
import type { StaffMember } from '@entities/staff/staff-member.entity';
import { personName } from '@/common/utils/format';
import { MailService } from '@/modules/mail/mail.service';
import { LANDLORD_ZONES_OF_USER, TENANT_ZONES } from '@/modules/staff/staff-items.service';
import { covers } from '@/modules/staff/staff-powers';
import { StaffService } from '@/modules/staff/staff.service';
import { tellLeads } from '@/modules/staff/tell-staff';
import { SupportMessage, SupportReply } from '@/modules/support/support-message.entity';
import type { DecideReportDto, HelpDto, ReportsDto } from './desk.dto';
import { checksAs, Filter, homeAs, like, PAGE, personAs } from './sql';
import { ZonesService } from './zones.service';
import { AGENT } from './booking-list.service';

const ZONES = `COALESCE(${TENANT_ZONES} || ${LANDLORD_ZONES_OF_USER}, '{}')`;
const LAST = `LEFT JOIN LATERAL (SELECT r."staffId", r."createdAt" FROM "support_replies" r WHERE r."messageId" = m."id" ORDER BY r."createdAt" DESC LIMIT 1) r ON true`;
/** Null once we've answered and they haven't written again. */
const WAITING = `CASE WHEN r."createdAt" IS NULL THEN m."createdAt" WHEN r."staffId" IS NULL THEN COALESCE((SELECT MIN(x."createdAt") FROM "support_replies" x WHERE x."messageId" = m."id" AND x."staffId" IS NULL
  AND x."createdAt" > COALESCE((SELECT MAX(y."createdAt") FROM "support_replies" y WHERE y."messageId" = m."id" AND y."staffId" IS NOT NULL), m."createdAt")), m."createdAt") END`;
const AROUND = 3;
const REPORTS = `FROM "message_reports" x JOIN "message" g ON g."id" = x."messageId" JOIN "conversation" c ON c."id" = g."conversationId" LEFT JOIN "property" p ON p."id" = c."propertyId" JOIN "user" s ON s."id" = x."senderId" JOIN "user" b ON b."id" = x."reportedById"`;

const WHY_WORDS: Record<ReportWhy, string> = {
  pay_outside: 'asked to pay outside TuCasa',
  talk_outside: 'wants to talk outside TuCasa',
  rude: 'rude or threatening',
  not_real: "the home or person doesn't seem real",
  other: 'something else',
};

/** People asking TuCasa for help, and messages people reported. Support answers both. */
@Injectable()
export class HelpService {
  constructor(
    private readonly ds: DataSource,
    private readonly staff: StaffService,
    private readonly zones: ZonesService,
    private readonly mail: MailService,
  ) {}

  // ─── Help inbox ──────────────────────────────────────────

  async list(me: StaffMember, q: HelpDto) {
    const page = q.page ?? 1;
    const from = `FROM "support_message" m LEFT JOIN "user" u ON u."id" = m."userId" ${LAST}`;
    const zones = await this.zones.seen(me, q);
    const base = () => {
      const f = new Filter();
      if (zones) f.and(this.zones.people(ZONES, q), zones);
      return f;
    };
    const [f, all] = [base().and(q.status === 'solved' ? `m."solvedAt" IS NOT NULL` : `m."solvedAt" IS NULL`), base()];
    if (q.search) {
      const s = like(q.search);
      f.and(`m."name" ILIKE ? OR m."email" ILIKE ? OR m."message" ILIKE ? OR m."bookingReference" ILIKE ?`, s, s, s, s);
    }
    const order = q.status === 'solved' ? `m."solvedAt" DESC` : `${WAITING} ASC NULLS LAST, m."createdAt" ASC`;
    const [items, [{ total }], [counts]] = await Promise.all([
      this.ds.query(
        `SELECT m."id", m."topic"::text AS "topic", m."message", m."createdAt", m."solvedAt", ${WAITING} AS "waitingSince", COALESCE(${personAs('u')}, m."name") AS "name", u."image", u."role"::text AS "role", ${ZONES} AS "zoneIds"
           ${from} ${f.sql} ORDER BY ${order} LIMIT ${PAGE} OFFSET ${(page - 1) * PAGE}`,
        f.args,
      ),
      this.ds.query(`SELECT COUNT(*)::int AS total ${from} ${f.sql}`, f.args),
      this.ds.query(`SELECT COUNT(*) FILTER (WHERE m."solvedAt" IS NULL)::int AS "open", COUNT(*) FILTER (WHERE m."solvedAt" IS NOT NULL)::int AS "solved" ${from} ${all.sql}`, all.args),
    ]);
    return { items, total, page, limit: PAGE, counts };
  }

  private async thread(me: StaffMember, id: string) {
    const m = await this.ds.getRepository(SupportMessage).findOneBy({ id });
    if (!m) throw new NotFoundException('No message with this link');
    const zoneIds: string[] = m.userId ? await this.zonesOf(m.userId) : [];
    if (zoneIds.length && !zoneIds.some((z) => covers(me, z))) throw await this.staff.notYourZone(me, zoneIds[0], m.name);
    return { m, zoneIds };
  }

  private async zonesOf(userId: string): Promise<string[]> {
    const [row] = await this.ds.query(`SELECT ${ZONES} AS zones FROM "user" u WHERE u."id" = $1`, [userId]);
    return row?.zones ?? [];
  }

  async one(me: StaffMember, id: string) {
    const { m, zoneIds } = await this.thread(me, id);
    const [replies, [person], bookings, others] = await Promise.all([
      this.ds.getRepository(SupportReply).find({ where: { messageId: id }, order: { createdAt: 'ASC' } }),
      this.ds.query(`SELECT u."id", ${personAs('u')} AS "name", u."role"::text AS "role", u."image", u."phoneNumber" AS "phone", COALESCE(u."banned", false) AS "suspended", ${checksAs()} AS "checks" FROM "user" u WHERE u."id" = $1`, [m.userId]),
      // Someone who isn't signed in could type anyone's booking number, so only their own ones show.
      this.ds.query(
        `SELECT b."id", b."bookingReference" AS "reference", b."status"::text AS "status", b."moveInDate"::text AS "moveInDate", ${homeAs()} AS "home", ${AGENT} AS "agent",
                (SELECT y."amountKobo" FROM "payments" y WHERE y."bookingId" = b."id" AND y."status"::text = 'SUCCESS' LIMIT 1) AS "paidKobo",
                (SELECT y."paidAt" FROM "payments" y WHERE y."bookingId" = b."id" AND y."status"::text = 'SUCCESS' LIMIT 1) AS "paidAt", b."userId" = $1 AS "theirs"
           FROM "bookings" b JOIN "property" p ON p."id" = b."propertyId" LEFT JOIN "landlord" l ON l."id" = p."landlordId" WHERE b."userId" = $1 OR l."userId" = $1
          ORDER BY (b."bookingReference" = $2) DESC, b."createdAt" DESC LIMIT 1`,
        [m.userId, m.bookingReference],
      ),
      this.ds.query(`SELECT "id", "message", "createdAt", "solvedAt" FROM "support_message" WHERE "userId" = $1 AND "id" <> $2 ORDER BY "createdAt" DESC LIMIT 5`, [m.userId, id]),
    ]);
    const handed = (await this.staff.history('help', id)).find((l) => l.did.startsWith('Handed'));
    const staff = await this.staff.people(replies.map((r) => r.staffId).filter((x): x is string => !!x));
    const name = person?.name ?? m.name;
    return {
      id,
      topic: m.topic,
      bookingReference: m.bookingReference,
      name,
      email: m.email,
      user: person ?? null,
      zoneIds,
      solvedAt: m.solvedAt,
      createdAt: m.createdAt,
      thread: [
        { id, from: 'them', name, text: m.message, at: m.createdAt },
        ...replies.map((r) => ({ id: r.id, from: r.staffId ? 'us' : 'them', name: r.staffId ? (personName(staff.find((s) => s.userId === r.staffId)?.user) ?? 'TuCasa') : name, text: r.text, at: r.createdAt })),
      ],
      booking: bookings[0] ? { ...bookings[0], paidKobo: bookings[0].paidKobo == null ? null : Number(bookings[0].paidKobo) } : null,
      others,
      handed: handed && { at: handed.at, why: handed.why },
    };
  }

  async reply(me: StaffMember, id: string, text: string) {
    const { m, zoneIds } = await this.thread(me, id);
    if (m.solvedAt) throw new ConflictException('This one is solved. Open it again to write back.');
    await this.ds.getRepository(SupportReply).insert({ messageId: id, staffId: me.userId, text: text.trim() });
    await this.staff.log(me, { did: `Replied to ${m.name}`, itemType: 'help', itemId: id, item: m.name, zoneId: zoneIds[0] ?? null });
    void this.mail.sendAgentNotice(m.email, 'TuCasa replied to you', [text.trim(), 'To write back, use the Contact us page.']).catch(() => undefined);
    return this.one(me, id);
  }

  /** Passes someone's question to the people who run their zone. */
  async hand(me: StaffMember, id: string, why: string) {
    const { m, zoneIds } = await this.thread(me, id);
    if (m.solvedAt) throw new ConflictException('This one is solved. Open it again first.');
    await this.staff.log(me, { did: `Handed ${m.name}'s question to Ops`, itemType: 'help', itemId: id, item: m.name, why: why.trim(), zoneId: zoneIds[0] ?? null });
    void tellLeads(this.ds.manager, this.mail, zoneIds[0] ?? null, `${m.name} needs Ops`, [`${personName(me.user) ?? 'Support'} says: ${why.trim()}`, `What ${m.name} wrote: ${m.message}`], m.userId ? `/users/${m.userId}` : '/dashboard');
    return this.one(me, id);
  }

  async solve(me: StaffMember, id: string, solved: boolean) {
    const { m, zoneIds } = await this.thread(me, id);
    if (!!m.solvedAt === solved) return this.one(me, id);
    await this.ds.getRepository(SupportMessage).update(id, { solvedAt: solved ? new Date() : null, solvedById: solved ? me.userId : null });
    await this.staff.log(me, { did: solved ? `Marked ${m.name}'s question as solved` : `Opened ${m.name}'s question again`, itemType: 'help', itemId: id, item: m.name, zoneId: zoneIds[0] ?? null });
    return this.one(me, id);
  }

  // ─── Reported messages ───────────────────────────────────

  /** From the chat itself. Only the person who got the message can report it. */
  async report(user: Users, messageId: string, why: ReportWhy, note?: string) {
    const m = await this.ds.getRepository(Message).findOneBy({ id: messageId, receiverId: user.id });
    if (!m || m.callSeconds != null) throw new NotFoundException('Message not found');
    if (m.removedAt) throw new BadRequestException('This message is already removed');
    await this.ds.createQueryBuilder().insert().into(MessageReport).values({ messageId, senderId: m.senderId, reportedById: user.id, why, note: note?.trim() || null }).orIgnore().execute();
    return { ok: true };
  }

  async reports(me: StaffMember, q: ReportsDto) {
    const zones = await this.zones.seen(me, q);
    const base = () => {
      const f = new Filter();
      if (zones) f.and(q.city || q.zoneId ? `p."zoneId" = ANY(?::text[])` : `p."zoneId" = ANY(?::text[]) OR p."zoneId" IS NULL`, zones);
      return f;
    };
    const f = base().and(q.status === 'closed' ? `x."decidedAt" IS NOT NULL` : `x."decidedAt" IS NULL`);
    const page = q.page ?? 1;
    const all = base();
    const [items, [counts]] = await Promise.all([
      this.ds.query(
        `SELECT x."id", x."why", x."note", x."decision", x."decidedAt", x."createdAt", g."content", json_build_object('id', s."id", 'name', ${personAs('s')}, 'role', s."role") AS "sender", json_build_object('id', b."id", 'name', ${personAs('b')}) AS "reportedBy", p."zoneId"
           ${REPORTS} ${f.sql} ORDER BY ${q.status === 'closed' ? `x."decidedAt" DESC` : `(x."why" = 'pay_outside') DESC, x."createdAt" ASC`} LIMIT ${PAGE} OFFSET ${(page - 1) * PAGE}`,
        f.args,
      ),
      this.ds.query(`SELECT COUNT(*) FILTER (WHERE x."decidedAt" IS NULL)::int AS "waiting", COUNT(*) FILTER (WHERE x."decidedAt" IS NOT NULL)::int AS "closed" ${REPORTS} ${all.sql}`, all.args),
    ]);
    return { items, total: q.status === 'closed' ? counts.closed : counts.waiting, page, limit: PAGE, counts };
  }

  private async found(me: StaffMember, id: string) {
    const [r] = await this.ds.query(
      `SELECT x.*, g."content", g."conversationId", g."createdAt" AS "sentAt", g."removedAt", p."zoneId", CASE WHEN p."id" IS NULL THEN NULL ELSE ${homeAs()} END AS "home", c."itemId" IS NOT NULL AS "marketplace",
              json_build_object('id', s."id", 'name', ${personAs('s')}, 'role', s."role", 'image', s."image", 'email', s."email", 'suspended', COALESCE(s."banned", false)) AS "sender",
              json_build_object('id', b."id", 'name', ${personAs('b')}, 'role', b."role", 'image', b."image", 'email', b."email") AS "reporter" ${REPORTS} WHERE x."id" = $1`,
      [id],
    );
    if (!r) throw new NotFoundException('No report with this link');
    if (r.zoneId && !covers(me, r.zoneId)) throw await this.staff.notYourZone(me, r.zoneId, r.sender.name);
    return r;
  }

  /** Support sees the messages around the one reported, not the whole chat. */
  async reportOne(me: StaffMember, id: string) {
    const r = await this.found(me, id);
    const near = (sign: string, order: string) =>
      this.ds.query(
        `SELECT "id", "senderId", "content", "createdAt" AS "at", "removedAt" FROM "message" WHERE "conversationId" = $1 AND "callSeconds" IS NULL AND ("createdAt", "id") ${sign} (SELECT "createdAt", "id" FROM "message" WHERE "id" = $2) ORDER BY "createdAt" ${order}, "id" ${order} LIMIT ${AROUND}`,
        [r.conversationId, r.messageId],
      );
    const [before, after, warnings, [facts], history, decider] = await Promise.all([
      near('<', 'DESC'),
      near('>', 'ASC'),
      this.ds.getRepository(Warning).find({ where: { userId: r.senderId }, order: { createdAt: 'DESC' } }),
      this.ds.query(
        `SELECT (SELECT COUNT(*)::int FROM "property" p JOIN "landlord" l ON l."id" = p."landlordId" WHERE l."userId" = $1 AND p."status"::text = 'published' AND p."removedAt" IS NULL) AS "homesLive",
                (SELECT COUNT(*)::int FROM "message_reports" WHERE "senderId" = $1 AND "id" <> $2) AS "reportsBefore"`,
        [r.senderId, id],
      ),
      this.staff.history('report', id),
      this.staff.person(r.decidedById),
    ]);
    const line = (m: any) => ({ id: m.id, senderId: m.senderId, text: m.content, at: m.at, removed: !!m.removedAt, reported: false });
    return {
      id,
      why: r.why,
      note: r.note,
      createdAt: r.createdAt,
      home: r.home,
      marketplace: r.marketplace,
      zoneId: r.zoneId,
      sender: { ...r.sender, homesLive: facts.homesLive, reportsBefore: facts.reportsBefore, warnings: warnings.filter((w) => w.reportId !== id).map((w) => ({ id: w.id, text: w.text, createdAt: w.createdAt })) },
      reporter: r.reporter,
      messages: [...before.reverse().map(line), { ...line({ ...r, id: r.messageId, at: r.sentAt }), reported: true }, ...after.map(line)],
      decision: r.decision,
      decidedAt: r.decidedAt,
      decidedBy: personName(decider?.user),
      opsAskedAt: r.opsAskedAt,
      opsDecidedAt: r.opsDecidedAt,
      history,
    };
  }

  async decide(me: StaffMember, id: string, dto: DecideReportDto) {
    const r = await this.found(me, id);
    if (r.decidedAt) throw new ConflictException({ code: 'ALREADY_DECIDED', message: 'Someone has already decided this.' });
    const warning = dto.warning?.trim();
    const warns = dto.decision === 'removed' || dto.decision === 'warned';
    if (warns && !warning) throw new BadRequestException('Write the warning they get');
    if (dto.decision === 'suspend' && !dto.why?.trim()) throw new BadRequestException('Say why, so Ops can decide');
    const now = new Date();
    const second = await this.ds.transaction(async (em) => {
      const { affected } = await em.update(MessageReport, { id, decidedAt: IsNull() }, { decision: dto.decision as ReportDecision, decidedAt: now, decidedById: me.userId });
      if (!affected) throw new ConflictException({ code: 'ALREADY_DECIDED', message: 'Someone has already decided this.' });
      if (dto.decision === 'removed') await this.remove(r.messageId, r.conversationId, em);
      if (warns) await em.insert(Warning, { userId: r.senderId, text: warning!, reportId: id, propertyId: r.home?.id ?? null, byId: me.userId });
      const twice = warns && (await em.countBy(Warning, { userId: r.senderId })) >= 2;
      if (twice || dto.decision === 'suspend') await em.update(MessageReport, id, { opsAskedAt: now });
      return twice;
    });
    const name = r.sender.name;
    const did = { removed: `Removed a message and warned ${name}`, warned: `Warned ${name}`, closed: `Closed a report about ${name}, nothing wrong`, suspend: `Asked Ops to suspend ${name}` }[dto.decision];
    await this.staff.log(me, { did, itemType: 'report', itemId: id, item: name, why: warning ?? dto.why?.trim() ?? null, zoneId: r.zoneId });
    if (warns) void this.mail.sendAgentNotice(r.sender.email, 'A warning about a message you sent', [warning!]).catch(() => undefined);
    if (dto.tellReporter)
      void this.mail
        .sendAgentNotice(r.reporter.email, 'We looked at the message you reported', [dto.decision === 'closed' ? "Thank you for telling us. We read it and found nothing against our rules." : "Thank you for telling us. We've dealt with it. Always pay and talk through TuCasa, so we can help if something goes wrong."])
        .catch(() => undefined);
    if (second || dto.decision === 'suspend')
      void tellLeads(this.ds.manager, this.mail, r.zoneId, `Should we suspend ${name}?`, [second ? `${name} has had a second warning about messages.` : `Support asked for ${name} to be suspended: ${dto.why?.trim()}`, `The report: ${WHY_WORDS[r.why as ReportWhy]}.`], `/users/${r.senderId}`);
    return { ...(await this.reportOne(me, id)), sentToOps: second || dto.decision === 'suspend' };
  }

  private async remove(messageId: string, conversationId: string, em = this.ds.manager) {
    await em.update(Message, messageId, { removedAt: new Date() });
    await em.query(
      `UPDATE "conversation" c SET "lastMessage" = 'TuCasa removed this message' WHERE c."id" = $1 AND (SELECT m."id" FROM "message" m WHERE m."conversationId" = c."id" ORDER BY m."createdAt" DESC, m."id" DESC LIMIT 1) = $2`,
      [conversationId, messageId],
    );
  }

  // ─── For Ops: should we suspend them? ────────────────────

  /** One row for each person, with the latest report about them. */
  async toSuspend(me: StaffMember, pick: { city?: string; userId?: string } = {}) {
    const zones = await this.zones.seen(me, pick);
    return this.ds.query(
      `SELECT DISTINCT ON (x."senderId") x."id" AS "reportId", x."senderId" AS "userId", x."opsAskedAt" AS "at", x."why", x."decision", ${personAs('s')} AS "name", s."role"::text AS "role", g."content", (SELECT COUNT(*)::int FROM "warnings" w WHERE w."userId" = x."senderId") AS "warnings",
              (SELECT l."why" FROM "staff_log" l WHERE l."itemType" = 'report' AND l."itemId" = x."id"::text ORDER BY l."createdAt" DESC LIMIT 1) AS "said"
         ${REPORTS} WHERE x."opsAskedAt" IS NOT NULL AND x."opsDecidedAt" IS NULL AND s."banned" IS NOT TRUE AND ($1::text[] IS NULL OR p."zoneId" = ANY($1) OR p."zoneId" IS NULL) AND ($2::uuid IS NULL OR x."senderId" = $2)
        ORDER BY x."senderId", x."opsAskedAt" DESC`,
      [zones, pick.userId ?? null],
    );
  }

  /** Ops looked and decided, either way. */
  async settled(me: StaffMember, userId: string) {
    await this.ds.query(`UPDATE "message_reports" SET "opsDecidedAt" = now(), "opsDecidedById" = $2 WHERE "senderId" = $1 AND "opsAskedAt" IS NOT NULL AND "opsDecidedAt" IS NULL`, [userId, me.userId]);
  }
}
