import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import type { StaffMember } from '@entities/staff/staff-member.entity';
import { TUCASA_AGENT_COMMISSION_PCT } from '@entities/agent/agent-profile.entity';
import { homeName, theHome } from '@/modules/notifications/notification-words';
import { nairaFromKobo } from '@/common/utils/format';
import { todayInLagos } from '@/modules/booking/tenancy';
import { TENANT_CANCEL_HOURS } from '@/modules/refunds/cancellation-rules';
import { NotificationsService } from '@/modules/notifications/notifications.service';
import { StaffService } from '@/modules/staff/staff.service';
import type { LedgerDto, PaymentsDto, PayoutsDto } from './desk.dto';
import { FINANCE_CAN_SEND, holdSql } from '@/modules/payouts/payout-holds';
import { nameMatches } from '@/modules/staff-money/bank-changes.service';
import { csv, day, during, Filter, homeAs, months, MOST_IN_A_FILE, naira, PAGE, personAs } from './sql';
import { ZonesService } from './zones.service';

const REFUND_ASKED = `EXISTS (SELECT 1 FROM "refund_cases" c WHERE c."bookingId" = y."bookingId" AND c."status" IN ('to_decide', 'waiting'))`;
const PAYMENT_STEP = `CASE WHEN y."status" = 'SUCCESS' AND ${REFUND_ASKED} THEN 'refund' WHEN y."status" = 'SUCCESS' THEN 'paid' WHEN y."status" = 'REVERSED' THEN 'refunded'
  WHEN y."status" = 'REQUIRES_REVIEW' THEN 'to_refund' WHEN y."status" IN ('FAILED', 'ABANDONED') THEN 'failed' ELSE 'started' END`;
const PAYMENTS = `FROM "payments" y JOIN "bookings" b ON b."id" = y."bookingId" JOIN "property" p ON p."id" = b."propertyId" JOIN "user" t ON t."id" = y."tenantId"`;

/** Money owed or sent to a landlord, an agent or an inspection host, one row each. */
const OWED = `(
  SELECT a."id", CASE WHEN a."agentId" IS NULL THEN 'landlord' ELSE 'agent' END AS "kind", a."amountKobo"::bigint AS "amountKobo", a."bookingId", b."propertyId", COALESCE(g."userId", l."userId") AS "userId",
         COALESCE(a."availableAt", y."paidAt") AS "dueAt", a."releasedAt" AS "sentAt", a."refundedAt" IS NOT NULL AND a."releasedAt" IS NOT NULL AND a."recoveredAt" IS NULL AS "back",
         COALESCE(g."payoutBankName", l."payoutBankName") AS "bankName", COALESCE(g."payoutAccountNumber", l."payoutAccountNumber") AS "account",
         a."status"::text = 'HELD' AS "open", a."status"::text = 'REFUNDED' AS "gone", o."status"::text AS "try", o."failureReason", a."type"::text AS "type",
         g."id" AS "agentId", l."id" AS "landlordId", COALESCE(g."payoutAccountName", l."payoutAccountName") AS "accountName", o."updatedAt" AS "triedAt"
    FROM "payment_allocations" a JOIN "payments" y ON y."id" = a."paymentId" AND (y."status" = 'SUCCESS' OR a."refundedAt" IS NOT NULL) JOIN "bookings" b ON b."id" = a."bookingId"
    LEFT JOIN "agent_profile" g ON g."id" = a."agentId" LEFT JOIN "landlord" l ON a."agentId" IS NULL AND l."id"::text = a."beneficiaryId"::text
    LEFT JOIN LATERAL (SELECT o.* FROM "payouts" o WHERE o."allocationId" = a."id" ORDER BY o."createdAt" DESC LIMIT 1) o ON true
   WHERE a."type"::text IN ('RENT', 'AGENT_COMMISSION') OR (a."type"::text = 'CAUTION_FEE' AND a."beneficiaryType"::text = 'LANDLORD')
  UNION ALL
  SELECT v."id", 'inspection', v."hostShareKobo", v."bookingId", v."propertyId", v."hostUserId", v."startsAt" AT TIME ZONE 'Africa/Lagos', v."hostPaidAt", false,
         COALESCE(g."payoutBankName", l."payoutBankName"), COALESCE(g."payoutAccountNumber", l."payoutAccountNumber"), v."hostPayout"::text IN ('due', 'held'), v."hostPayout"::text = 'refunded', CASE WHEN v."hostPayout"::text = 'held' THEN 'HELD' ELSE o."status"::text END, o."failureReason", 'INSPECTION',
         g."id", l."id", COALESCE(g."payoutAccountName", l."payoutAccountName"), o."updatedAt"
    FROM "viewings" v LEFT JOIN "agent_profile" g ON g."userId" = v."hostUserId" LEFT JOIN "landlord" l ON l."userId" = v."hostUserId"
    LEFT JOIN LATERAL (SELECT o.* FROM "payouts" o WHERE o."viewingId" = v."id" ORDER BY o."createdAt" DESC LIMIT 1) o ON true
   WHERE v."hostPayout"::text IN ('due', 'held', 'paid') AND v."hostShareKobo" > 0
) o`;
/** The last time we asked them for new bank details, and the last time they changed them. */
const ASKED = `LEFT JOIN LATERAL (SELECT s."createdAt", s."staffName" FROM "staff_log" s WHERE s."itemType" = 'allocation' AND s."itemId" = o."id"::text AND s."did" LIKE 'Asked % for new bank details' ORDER BY s."createdAt" DESC LIMIT 1) ask ON true
  LEFT JOIN LATERAL (SELECT MAX(c."confirmedAt") AS "at" FROM "bank_changes" c WHERE c."userId" = o."userId" AND c."status" = 'approved') ch ON true`;
const PAYOUTS = `FROM ${OWED} LEFT JOIN "bookings" b ON b."id" = o."bookingId" JOIN "property" p ON p."id" = o."propertyId" JOIN "user" u ON u."id" = o."userId"`;
const HOLD = holdSql(`(CASE WHEN o."kind" <> 'inspection' THEN o."bookingId" END)`, 'o."userId"', `(CASE WHEN o."kind" = 'inspection' THEN o."id" END)`);
const HELD = `(o."try" = 'HELD' OR (${HOLD}) IS NOT NULL)`;
const PAYOUT_STEP = `CASE WHEN o."back" THEN 'back' WHEN o."gone" THEN 'gone' WHEN NOT o."open" THEN 'sent' WHEN o."try" = 'PROCESSING' THEN 'sending' WHEN ${HELD} THEN 'held' WHEN o."try" IN ('FAILED', 'REVERSED') THEN 'failed'
  WHEN o."dueAt" > now() THEN 'later' ELSE 'due' END`;
const PAYOUT_TAB: Record<NonNullable<PayoutsDto['tab']>, string[]> = { due: ['due', 'later', 'sending'], sent: ['sent'], failed: ['failed'], held: ['held'], back: ['back'] };

/** Money in and out, one line for each time it moved. */
const MOVED = `(
  SELECT y."paidAt" AS "at", 'payment' AS "kind", 'Tenant payment, ' || ${personAs('t')} AS "entry", y."reference" AS "ref", y."amountKobo"::bigint AS "kobo", y."id" AS "paymentId", y."id" AS "id"
    FROM "payments" y JOIN "user" t ON t."id" = y."tenantId" WHERE y."paidAt" IS NOT NULL AND y."status"::text IN ('SUCCESS', 'REVERSED', 'REQUIRES_REVIEW')
  UNION ALL SELECT y."paidAt", 'fees', 'Paystack fee', y."reference", -(y."gatewayResponse"->>'fees')::numeric::bigint, y."id", y."id"
    FROM "payments" y WHERE y."paidAt" IS NOT NULL AND y."status"::text IN ('SUCCESS', 'REVERSED', 'REQUIRES_REVIEW') AND y."gatewayResponse"->>'fees' ~ '^[0-9.]+$' AND (y."gatewayResponse"->>'fees')::numeric > 0
  UNION ALL SELECT COALESCE(v."paidAt", v."createdAt"), 'inspection', 'Inspection fee, ' || ${personAs('t')}, v."paymentReference", v."feeKobo", NULL, v."id"
    FROM "viewings" v JOIN "user" t ON t."id" = v."tenantId" WHERE v."feeKobo" > 0 AND (v."paidAt" IS NOT NULL OR v."refundedAt" IS NOT NULL)
  UNION ALL SELECT v."refundedAt", 'refund', 'Inspection refund, ' || ${personAs('t')}, v."paymentReference", -v."feeKobo", NULL, v."id"
    FROM "viewings" v JOIN "user" t ON t."id" = v."tenantId" WHERE v."feeKobo" > 0 AND v."refundedAt" IS NOT NULL
  UNION ALL SELECT COALESCE(r."processedAt", r."createdAt"), 'refund', 'Refund, ' || ${personAs('t')}, r."reference", -r."amountKobo"::bigint, r."paymentId", r."id"
    FROM "refunds" r JOIN "bookings" b ON b."id" = r."bookingId" JOIN "user" t ON t."id" = b."userId" WHERE r."status"::text = 'SUCCESS'
  UNION ALL SELECT COALESCE(o."processedAt", o."createdAt"), 'payout', CASE WHEN o."viewingId" IS NOT NULL THEN 'Inspection payout, ' WHEN o."agentId" IS NOT NULL THEN 'Payout to agent, ' ELSE 'Payout to landlord, ' END || COALESCE(${personAs('w')}, 'unknown'),
         o."reference", -o."amountKobo"::bigint, NULL, o."id"
    FROM "payouts" o LEFT JOIN "landlord" l ON l."id" = o."landlordId" LEFT JOIN "agent_profile" g ON g."id" = o."agentId" LEFT JOIN "viewings" v ON v."id" = o."viewingId" LEFT JOIN "user" w ON w."id" = COALESCE(v."hostUserId", g."userId", l."userId") WHERE o."status"::text = 'SUCCESS'
  UNION ALL SELECT a."recoveredAt", 'recovered', 'Money returned to TuCasa', a."recoveryReference", a."amountKobo"::bigint, a."paymentId", a."id" FROM "payment_allocations" a WHERE a."recoveredAt" IS NOT NULL
) m`;

@Injectable()
export class MoneyListService {
  constructor(
    private readonly ds: DataSource,
    private readonly staff: StaffService,
    private readonly zones: ZonesService,
    private readonly notifications: NotificationsService,
  ) {}

  private async log(me: StaffMember, what: string, n: number, one: string, many: string) {
    await this.staff.log(me, { did: `Downloaded ${what}, ${n} ${n === 1 ? one : many}`, itemType: 'export' });
  }

  // ─── Payments ────────────────────────────────────────────

  private async paymentsWhere(me: StaffMember, q: PaymentsDto) {
    const f = new Filter();
    const zones = await this.zones.seen(me, q);
    if (zones) f.and(`p."zoneId" = ANY(?::text[])`, zones);
    // Someone who opened the payment page and left isn't a payment.
    f.and(`y."status"::text NOT IN ('PENDING', 'ABANDONED')`);
    f.search(q.search, ['y."reference"', 'b."bookingReference"', personAs('t'), 'y."paystackReference"']);
    if (q.tenantId) f.and(`y."tenantId" = ?`, q.tenantId);
    if (q.method) f.and(`y."channel"::text = ?`, q.method);
    during(f, 'COALESCE(y."paidAt", y."createdAt")', q.when);
    return f;
  }

  private paymentRows(f: Filter, page: string) {
    return this.ds
      .query(
        `SELECT y."id", y."reference", y."amountKobo", y."channel"::text AS "channel", y."gatewayResponse"->'authorization'->>'last4' AS "last4", COALESCE(y."paidAt", y."createdAt") AS "at", ${PAYMENT_STEP} AS "step", y."failureReason",
                json_build_object('id', t."id", 'name', ${personAs('t')}) AS "tenant", json_build_object('id', b."id", 'reference', b."bookingReference") AS "booking", ${homeAs()} AS "home"
           ${PAYMENTS} ${f.sql} ORDER BY COALESCE(y."paidAt", y."createdAt") DESC, y."id" ${page}`,
        f.args,
      )
      .then((rows: any[]) => rows.map((r) => ({ ...r, amountKobo: Number(r.amountKobo) })));
  }

  async payments(me: StaffMember, q: PaymentsDto) {
    const page = q.page ?? 1;
    const [f, all] = await Promise.all([this.paymentsWhere(me, q), this.paymentsWhere(me, { city: q.city, zoneId: q.zoneId })]);
    if (q.status) f.and(`${PAYMENT_STEP} = ?`, q.status);
    const m = months();
    const [start, last] = [all.value(m.start), all.value(m.last)];
    const paid = `y."status"::text IN ('SUCCESS', 'REVERSED', 'REQUIRES_REVIEW')`;
    const failed = `y."status" = 'FAILED' AND y."createdAt" >= ${start}`;
    const open = `y."status" = 'SUCCESS' AND y."paidAt" > now() - interval '${TENANT_CANCEL_HOURS} hours'`;
    const [items, [{ total }], [t]] = await Promise.all([
      this.paymentRows(f, `LIMIT ${PAGE} OFFSET ${(page - 1) * PAGE}`),
      this.ds.query(`SELECT COUNT(*)::int AS total ${PAYMENTS} ${f.sql}`, f.args),
      this.ds.query(
        `SELECT COALESCE(SUM(y."amountKobo") FILTER (WHERE ${paid} AND y."paidAt" >= ${start}), 0) AS "in", COUNT(*) FILTER (WHERE ${paid} AND y."paidAt" >= ${start})::int AS "inCount",
                COALESCE(SUM(y."amountKobo") FILTER (WHERE ${paid} AND y."paidAt" >= ${last} AND y."paidAt" < ${start}), 0) AS "before",
                COALESCE(SUM(y."amountKobo") FILTER (WHERE ${failed}), 0) AS "failed", COUNT(*) FILTER (WHERE ${failed})::int AS "failedCount",
                COALESCE(SUM(y."amountKobo") FILTER (WHERE ${open}), 0) AS "open", COUNT(*) FILTER (WHERE ${open})::int AS "openCount" ${PAYMENTS} ${all.sql}`,
        all.args,
      ),
    ]);
    return {
      items,
      total,
      page,
      limit: PAGE,
      month: { kobo: Number(t.in), count: t.inCount, lastKobo: Number(t.before) },
      failed: { kobo: Number(t.failed), count: t.failedCount },
      canStillCancel: { kobo: Number(t.open), count: t.openCount, hours: TENANT_CANCEL_HOURS },
    };
  }

  /** Their card was turned down and the booking is still waiting: a nudge to try again. */
  async remind(me: StaffMember, id: string) {
    const f = new Filter();
    const zones = await this.zones.seen(me, {});
    if (zones) f.and(`p."zoneId" = ANY(?::text[])`, zones);
    f.and(`y."id" = ?`, id);
    const [r] = await this.ds.query(
      `SELECT y."reference", y."status"::text AS "status", y."updatedAt" AS "at", b."id" AS "bookingId", b."status"::text AS "booking", t."id" AS "tenantId", ${personAs('t')} AS "tenant", ${homeAs()} AS "home" ${PAYMENTS} ${f.sql}`,
      f.args,
    );
    if (!r) throw new NotFoundException('Payment not found');
    if (r.status !== 'FAILED') throw new ConflictException("This payment didn't fail");
    if (r.booking !== 'confirmed') throw new ConflictException('This booking is no longer waiting to be paid');
    await this.notifications.tell(r.tenantId, {
      key: `payment-remind:${id}:${new Date().toISOString().slice(0, 10)}`,
      text: `Your payment for ${homeName(r.home)} didn't go through. The home is still waiting for you, so try again before someone else pays.`,
      link: { label: 'Try again', href: `/tenant/payment/${r.bookingId}` },
    });
    await this.staff.log(me, { did: `Reminded ${r.tenant} to pay again`, itemType: 'payment', itemId: id, item: r.reference });
    return { ok: true };
  }

  /** Only they can change their bank details, so a payout that bounced waits for them. */
  async askForBank(me: StaffMember, id: string) {
    const f = await this.payoutsWhere(me, {});
    f.and(`o."id" = ?`, id);
    const [r] = await this.payoutRows(f, 'LIMIT 1', false);
    if (!r) throw new NotFoundException('Payout not found');
    if (r.step !== 'failed') throw new ConflictException("This payout isn't waiting for new bank details");
    // They're only sent one message a day about it, so asking twice would change nothing.
    const today = todayInLagos();
    if (r.askedAt && todayInLagos(new Date(r.askedAt)) === today) throw new ConflictException(`${r.name} was already asked today. You can remind them tomorrow.`);
    await this.notifications.tell(r.userId, {
      key: `payout-bank:${id}:${today}`,
      text: `We couldn't send you ${nairaFromKobo(r.amountKobo)} for ${theHome(r.home)}. Check your bank details and save them again, and we'll send it.`,
      link: { label: 'Check bank details', href: r.agentId ? '/earnings/bank' : '/landlord/money' },
      hosts: true,
    });
    await this.staff.log(me, { did: `Asked ${r.name} for new bank details`, itemType: 'allocation', itemId: id, item: r.bookingReference ?? homeName(r.home), zoneId: r.home.zoneId, about: [r.userId] });
    return { ok: true };
  }

  async exportPayments(me: StaffMember, q: PaymentsDto): Promise<string> {
    const f = await this.paymentsWhere(me, q);
    if (q.status) f.and(`${PAYMENT_STEP} = ?`, q.status);
    const rows = await this.paymentRows(f, `LIMIT ${MOST_IN_A_FILE}`);
    await this.log(me, 'payments', rows.length, 'payment', 'payments');
    return csv([['Ref', 'Tenant', 'Booking', 'Home', 'Method', 'Date', 'Amount (NGN)', 'Status'], ...rows.map((r) => [r.reference, r.tenant.name, r.booking.reference, homeName(r.home), r.channel, day(r.at), naira(r.amountKobo), r.step])]);
  }

  // ─── Payouts ─────────────────────────────────────────────

  private async payoutsWhere(me: StaffMember, q: PayoutsDto) {
    const f = new Filter();
    const zones = await this.zones.seen(me, q);
    if (zones) f.and(`p."zoneId" = ANY(?::text[])`, zones);
    f.search(q.search, [personAs('u'), 'b."bookingReference"']);
    return f;
  }

  private payoutRows(f: Filter, page: string, newest: boolean) {
    return this.ds
      .query(
        `SELECT o."id", o."kind", o."type", o."amountKobo", o."dueAt", o."sentAt", o."bankName", RIGHT(o."account", 4) AS "last4", o."account" IS NOT NULL AS "hasBank", o."failureReason", ${PAYOUT_STEP} AS "step", CASE WHEN o."open" THEN COALESCE(${HOLD}, CASE WHEN o."try" = 'HELD' THEN 'inspection' END) END AS "hold",
                o."userId", ${personAs('u')} AS "name", o."agentId", o."landlordId", o."accountName", (SELECT l."businessName" FROM "landlord" l WHERE l."id" = o."landlordId") AS "businessName", CASE WHEN o."try" IN ('FAILED', 'REVERSED') THEN o."triedAt" END AS "failedAt",
                ask."createdAt" AS "askedAt", ask."staffName" AS "askedBy", CASE WHEN ch."at" > o."triedAt" THEN ch."at" END AS "newBankAt", b."id" AS "bookingId", b."bookingReference" AS "bookingReference", ${homeAs()} AS "home"
           ${PAYOUTS} ${ASKED} ${f.sql} ORDER BY ${newest ? `o."sentAt" DESC NULLS LAST` : `o."dueAt" ASC NULLS LAST`}, o."id" ${page}`,
        f.args,
      )
      .then((rows: any[]) =>
        rows.map(({ businessName, ...r }) => ({
          ...r,
          amountKobo: Number(r.amountKobo),
          accountMatches: !!r.accountName && [r.name, businessName].some((n) => nameMatches(n, r.accountName)),
        })),
      );
  }

  async payouts(me: StaffMember, q: PayoutsDto) {
    const page = q.page ?? 1;
    const tab = q.tab ?? 'due';
    const [f, all] = await Promise.all([this.payoutsWhere(me, q), this.payoutsWhere(me, { city: q.city, zoneId: q.zoneId })]);
    f.and(`${PAYOUT_STEP} = ANY(?::text[])`, PAYOUT_TAB[tab]);
    const start = all.value(months().start);
    const [items, [{ total }], steps] = await Promise.all([
      this.payoutRows(f, `LIMIT ${PAGE} OFFSET ${(page - 1) * PAGE}`, tab === 'sent'),
      this.ds.query(`SELECT COUNT(*)::int AS total ${PAYOUTS} ${f.sql}`, f.args),
      this.ds.query(
        `SELECT ${PAYOUT_STEP} AS "step", COUNT(*)::int AS "count", COALESCE(SUM(o."amountKobo"), 0) AS "kobo", COUNT(*) FILTER (WHERE o."sentAt" >= ${start})::int AS "monthCount",
                COALESCE(SUM(o."amountKobo") FILTER (WHERE o."sentAt" >= ${start}), 0) AS "monthKobo" ${PAYOUTS} ${all.sql} GROUP BY 1`,
        all.args,
      ),
    ]);
    const of = (names: string[]) => {
      const some = steps.filter((s: any) => names.includes(s.step));
      return { count: some.reduce((t: number, s: any) => t + s.count, 0), kobo: some.reduce((t: number, s: any) => t + Number(s.kobo), 0) };
    };
    const sent = steps.filter((s: any) => ['sent', 'back'].includes(s.step));
    return {
      items,
      total,
      page,
      limit: PAGE,
      totals: Object.fromEntries(Object.entries(PAYOUT_TAB).map(([k, names]) => [k, of(names)])),
      sentThisMonth: { count: sent.reduce((t: number, s: any) => t + s.monthCount, 0), kobo: sent.reduce((t: number, s: any) => t + Number(s.monthKobo), 0) },
    };
  }

  async exportPayouts(me: StaffMember, q: PayoutsDto): Promise<string> {
    const f = await this.payoutsWhere(me, q);
    if (q.tab) f.and(`${PAYOUT_STEP} = ANY(?::text[])`, PAYOUT_TAB[q.tab]);
    const rows = await this.payoutRows(f, `LIMIT ${MOST_IN_A_FILE}`, q.tab === 'sent');
    await this.log(me, 'payouts', rows.length, 'payout', 'payouts');
    return csv([['To', 'Who', 'Booking', 'Bank', 'Account ends', 'Due', 'Sent', 'Amount (NGN)', 'Status'], ...rows.map((r) => [r.name, r.kind, r.bookingReference, r.bankName, r.last4, day(r.dueAt), day(r.sentAt), naira(r.amountKobo), r.step])]);
  }

  /** For the calendar: what went out on a day, or is due to. */
  async payoutsBetween(from: string, to: string, zones: string[] | null) {
    const at = `(COALESCE(o."sentAt", GREATEST(o."dueAt", now())) AT TIME ZONE 'Africa/Lagos')::date`;
    const rows = await this.ds.query(
      `SELECT o."id", o."kind", o."amountKobo", ${at}::text AS "day", ${PAYOUT_STEP} AS "step", o."userId", ${personAs('u')} AS "name", b."id" AS "bookingId", b."bookingReference" AS "bookingReference", o."failureReason"
         ${PAYOUTS} WHERE ${at} BETWEEN $1::date AND $2::date AND ${PAYOUT_STEP} <> 'gone' AND ($3::text[] IS NULL OR p."zoneId" = ANY($3)) ORDER BY o."amountKobo" DESC`,
      [from, to, zones],
    );
    return rows.map((r: any) => ({ ...r, amountKobo: Number(r.amountKobo) }));
  }

  // ─── Commissions ─────────────────────────────────────────

  private commissionRows(f: Filter, page: string) {
    return this.ds
      .query(
        `SELECT o."id", o."amountKobo", o."dueAt", o."sentAt", ${PAYOUT_STEP} AS "step", o."userId", ${personAs('u')} AS "name", (SELECT g."id" FROM "agent_profile" g WHERE g."userId" = o."userId" LIMIT 1) AS "agentId",
                b."id" AS "bookingId", b."bookingReference" AS "bookingReference", ${homeAs()} AS "home", (SELECT SUM(a."amountKobo") FROM "payment_allocations" a JOIN "payment_allocations" me ON me."paymentId" = a."paymentId" WHERE me."id" = o."id" AND a."type"::text IN ('RENT', 'AGENT_COMMISSION')) AS "rentKobo",
                (SELECT a."terms"->>'rentKobo' FROM "agreements" a WHERE a."bookingId" = b."id" LIMIT 1) AS "agreedKobo"
           ${PAYOUTS} ${f.sql} ORDER BY o."sentAt" DESC NULLS FIRST, o."dueAt" DESC, o."id" ${page}`,
        f.args,
      )
      .then((rows: any[]) => rows.map(({ agreedKobo, rentKobo, ...r }) => ({ ...r, amountKobo: Number(r.amountKobo), rentKobo: Number(agreedKobo ?? rentKobo) })));
  }

  async commissions(me: StaffMember, q: PayoutsDto) {
    const page = q.page ?? 1;
    const [f, all] = await Promise.all([this.payoutsWhere(me, q), this.payoutsWhere(me, { city: q.city, zoneId: q.zoneId })]);
    f.and(`o."kind" = 'agent' AND ${PAYOUT_STEP} <> 'gone'`);
    if (q.agentId) f.and(`o."userId" = (SELECT g."userId" FROM "agent_profile" g WHERE g."id" = ?)`, q.agentId);
    all.and(`o."kind" = 'agent'`);
    const [items, [{ total }], [t]] = await Promise.all([
      this.commissionRows(f, `LIMIT ${PAGE} OFFSET ${(page - 1) * PAGE}`),
      this.ds.query(`SELECT COUNT(*)::int AS total ${PAYOUTS} ${f.sql}`, f.args),
      this.ds.query(
        `SELECT COALESCE(SUM(o."amountKobo") FILTER (WHERE o."open"), 0) AS "owed", COUNT(*) FILTER (WHERE o."open")::int AS "owedCount",
                COALESCE(SUM(o."amountKobo") FILTER (WHERE o."sentAt" >= date_trunc('year', now())), 0) AS "year" ${PAYOUTS} ${all.sql}`,
        all.args,
      ),
    ]);
    return { items, total, page, limit: PAGE, owed: { kobo: Number(t.owed), count: t.owedCount }, paidThisYearKobo: Number(t.year), ratePct: TUCASA_AGENT_COMMISSION_PCT };
  }

  async exportCommissions(me: StaffMember, q: PayoutsDto): Promise<string> {
    const f = await this.payoutsWhere(me, q);
    f.and(`o."kind" = 'agent' AND ${PAYOUT_STEP} <> 'gone'`);
    if (q.agentId) f.and(`o."userId" = (SELECT g."userId" FROM "agent_profile" g WHERE g."id" = ?)`, q.agentId);
    const rows = await this.commissionRows(f, `LIMIT ${MOST_IN_A_FILE}`);
    await this.log(me, 'agent commissions', rows.length, 'line', 'lines');
    return csv([['Agent', 'Booking', 'Home', 'Rent (NGN)', 'Commission (NGN)', 'Due', 'Sent'], ...rows.map((r) => [r.name, r.bookingReference, homeName(r.home), naira(r.rentKobo), naira(r.amountKobo), day(r.dueAt), day(r.sentAt)])]);
  }

  // ─── Ledger ──────────────────────────────────────────────

  private month(q: LedgerDto) {
    const [y, m] = (q.month ?? new Date(Date.now() + 3_600_000).toISOString().slice(0, 7)).split('-').map(Number);
    const at = (n: number) => new Date(Date.UTC(y, m - 1 + n, 1) - 3_600_000);
    return { from: at(0), to: at(1), name: `${y}-${String(m).padStart(2, '0')}` };
  }

  private ledgerWhere(q: LedgerDto) {
    const { from, to } = this.month(q);
    const f = new Filter().and(`m."at" >= ? AND m."at" < ?`, from, to);
    if (q.kind === 'in') f.and(`m."kobo" > 0`);
    if (q.kind === 'out') f.and(`m."kobo" < 0`);
    if (q.kind === 'fees') f.and(`m."kind" = 'fees'`);
    f.search(q.search, ['m."entry"', 'm."ref"']);
    return f;
  }

  /** The balance after each line counts everything before it, whatever is filtered. */
  private ledgerRows(f: Filter, page: string, order = 'DESC') {
    return this.ds
      .query(
        `SELECT * FROM (SELECT m.*, SUM(m."kobo") OVER (ORDER BY m."at", m."kobo" DESC, m."id" ROWS UNBOUNDED PRECEDING) AS "balance" FROM ${MOVED} WHERE m."at" IS NOT NULL) m ${f.sql}
          ORDER BY m."at" ${order}, m."kobo" ${order === 'DESC' ? 'ASC' : 'DESC'}, m."id" ${order} ${page}`,
        f.args,
      )
      .then((rows: any[]) => rows.map((r) => ({ id: `${r.id}-${r.kind}`, at: r.at, kind: r.kind, entry: r.entry, reference: r.ref, paymentId: r.paymentId, inKobo: Math.max(0, Number(r.kobo)), outKobo: Math.max(0, -Number(r.kobo)), balanceKobo: Number(r.balance) })));
  }

  async ledger(q: LedgerDto) {
    const page = q.page ?? 1;
    const f = this.ledgerWhere(q);
    const { from, to, name } = this.month(q);
    const [items, [{ total }], [t]] = await Promise.all([
      this.ledgerRows(f, `LIMIT ${PAGE} OFFSET ${(page - 1) * PAGE}`),
      this.ds.query(`SELECT COUNT(*)::int AS total FROM ${MOVED} ${f.sql}`, f.args),
      this.ds.query(
        `SELECT COALESCE(SUM(m."kobo") FILTER (WHERE m."at" < $1), 0) AS "opening", COALESCE(SUM(m."kobo") FILTER (WHERE m."at" >= $1 AND m."kobo" > 0), 0) AS "in",
                COALESCE(-SUM(m."kobo") FILTER (WHERE m."at" >= $1 AND m."kobo" < 0), 0) AS "out" FROM ${MOVED} WHERE m."at" < $2`,
        [from, to],
      ),
    ]);
    const [opening, inn, out] = [Number(t.opening), Number(t.in), Number(t.out)];
    return { month: name, items, total, page, limit: PAGE, openingKobo: opening, inKobo: inn, outKobo: out, closingKobo: opening + inn - out };
  }

  async exportLedger(me: StaffMember, q: LedgerDto): Promise<string> {
    const rows = await this.ledgerRows(this.ledgerWhere(q), `LIMIT ${MOST_IN_A_FILE}`, 'ASC');
    await this.log(me, `the ledger for ${this.month(q).name}`, rows.length, 'line', 'lines');
    return csv([['Date', 'Entry', 'Ref', 'In (NGN)', 'Out (NGN)', 'Balance (NGN)'], ...rows.map((r) => [new Date(r.at).toISOString(), r.entry, r.reference, naira(r.inKobo), naira(r.outKobo), naira(r.balanceKobo)])]);
  }
}
