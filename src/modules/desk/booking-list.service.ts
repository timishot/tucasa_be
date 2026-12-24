import { Injectable, NotFoundException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import type { StaffMember } from '@entities/staff/staff-member.entity';
import { homeName } from '@/modules/notifications/notification-words';
import { PaymentsService } from '@/modules/payments/payments.service';
import { cancelUntil } from '@/modules/refunds/cancellation-rules';
import { StaffService } from '@/modules/staff/staff.service';
import { stayFrom, todayInLagos } from '@/modules/booking/tenancy';
import { shareStage } from '@/common/utils/working-days';
import type { BookingsDto } from './desk.dto';
import { checksAs, csv, day, during, Filter, homeAs, like, MOST_IN_A_FILE, naira, PAGE, personAs } from './sql';
import { ZonesService } from './zones.service';

/** The agent who runs the home now, if any. */
/** The TuCasa agent who runs a booking's home, if there is one. Needs `property` as p. */
export const AGENT = `(SELECT json_build_object('id', g."id", 'userId', g."userId", 'name', ${personAs('au')}) FROM "agent_assignment" s JOIN "agent_profile" g ON g."id" = s."agentId" JOIN "user" au ON au."id" = g."userId"
  WHERE s."landlordId" = p."landlordId" AND s."status" = 'active' AND (s."propertyIds" IS NULL OR p."id" = ANY(s."propertyIds")) LIMIT 1)`;

const REFUND = `EXISTS (SELECT 1 FROM "refund_cases" c WHERE c."bookingId" = b."id" AND c."status" IN ('to_decide', 'waiting'))`;

/** One word for where a booking is. */
export const BOOKING_STEP = `CASE WHEN ${REFUND} THEN 'refund' WHEN b."status" = 'pending' THEN 'waiting' WHEN b."status" = 'confirmed' THEN 'to_pay' WHEN b."status" = 'completed' THEN 'paid'
  WHEN b."status" = 'expired' THEN 'finished' WHEN b."status" = 'rejected' THEN 'declined' ELSE 'cancelled' END`;

const TAB: Record<NonNullable<BookingsDto['tab']>, string> = {
  incoming: `b."status" IN ('pending', 'confirmed') OR (b."status" = 'completed' AND b."moveInDate" > :today)`,
  active: `b."status" = 'completed' AND b."moveInDate" <= :today`,
  finished: `b."status" = 'expired'`,
  cancelled: `b."status" IN ('cancelled', 'rejected')`,
};

const FROM = `FROM "bookings" b JOIN "property" p ON p."id" = b."propertyId" JOIN "user" t ON t."id" = b."userId" LEFT JOIN "landlord" l ON l."id" = p."landlordId" LEFT JOIN "user" lu ON lu."id" = l."userId"
  LEFT JOIN LATERAL (SELECT y."id", y."amountKobo", y."paidAt", y."reference" FROM "payments" y WHERE y."bookingId" = b."id" AND y."status"::text IN ('SUCCESS', 'REVERSED', 'REQUIRES_REVIEW') ORDER BY y."paidAt" DESC NULLS LAST LIMIT 1) y ON true`;

const ROW = `b."id", b."bookingReference" AS "reference", b."moveInDate"::text AS "moveInDate", b."createdAt", ${BOOKING_STEP} AS "step", ${homeAs()} AS "home", p."price", p."period",
  json_build_object('id', t."id", 'name', ${personAs('t')}, 'image', t."image") AS "tenant", json_build_object('id', l."id", 'name', ${personAs('lu')}) AS "landlord", y."amountKobo" AS "paidKobo"`;

@Injectable()
export class BookingListService {
  constructor(
    private readonly ds: DataSource,
    private readonly staff: StaffService,
    private readonly zones: ZonesService,
    private readonly payments: PaymentsService,
  ) {}

  private async where(me: StaffMember, q: BookingsDto) {
    const f = new Filter();
    const zones = await this.zones.seen(me, q);
    if (zones) f.and(`p."zoneId" = ANY(?::text[])`, zones);
    if (q.search) {
      const s = like(q.search);
      f.and(`b."bookingReference" ILIKE ? OR ${personAs('t')} ILIKE ? OR ${personAs('lu')} ILIKE ? OR p."address" ILIKE ? OR p."title" ILIKE ?`, s, s, s, s, s);
    }
    return f;
  }

  private narrow(f: Filter, q: BookingsDto) {
    if (q.tab) f.and(TAB[q.tab].includes(':today') ? TAB[q.tab].replace(':today', f.value(todayInLagos())) : TAB[q.tab]);
    if (q.step) f.and(`${BOOKING_STEP} = ?`, q.step);
    if (q.agentId)
      f.and(
        `EXISTS (SELECT 1 FROM "agent_assignment" s WHERE s."agentId" = ? AND s."landlordId" = p."landlordId" AND s."status" IN ('active', 'ended') AND (s."propertyIds" IS NULL OR p."id" = ANY(s."propertyIds")) AND s."createdAt" <= b."createdAt" AND COALESCE(s."endedAt", now()) >= b."createdAt")`,
        q.agentId,
      );
    during(f, 'b."createdAt"', q.when);
    return f;
  }

  async list(me: StaffMember, q: BookingsDto) {
    const page = q.page ?? 1;
    const [f, all] = [this.narrow(await this.where(me, q), q), await this.where(me, q)];
    const today = all.value(todayInLagos());
    const [rows, [{ total }], [counts]] = await Promise.all([
      this.ds.query(`SELECT ${ROW}, ${AGENT} AS "agent" ${FROM} ${f.sql} ORDER BY b."createdAt" DESC, b."id" LIMIT ${PAGE} OFFSET ${(page - 1) * PAGE}`, f.args),
      this.ds.query(`SELECT COUNT(*)::int AS total ${FROM} ${f.sql}`, f.args),
      this.ds.query(
        `SELECT ${Object.entries(TAB).map(([k, sql]) => `COUNT(*) FILTER (WHERE ${sql.replace(':today', `${today}::date`)})::int AS "${k}"`).join(', ')} ${FROM} ${all.sql}`,
        all.args,
      ),
    ]);
    const items = await Promise.all(
      rows.map(async ({ paidKobo, price, ...r }: any) => ({
        ...r,
        paid: paidKobo != null,
        // Before they pay, what it will cost them.
        amountKobo: paidKobo != null ? Number(paidKobo) : ((await this.payments.quote(r.id))?.total ?? Math.round(Number(price) * 100)),
      })),
    );
    return { items, total, page, limit: PAGE, counts };
  }

  async export(me: StaffMember, q: BookingsDto): Promise<string> {
    const f = this.narrow(await this.where(me, q), q);
    const rows = await this.ds.query(`SELECT ${ROW} ${FROM} ${f.sql} ORDER BY b."createdAt" DESC LIMIT ${MOST_IN_A_FILE}`, f.args);
    const zones = await this.zones.names();
    await this.staff.log(me, { did: `Downloaded the list of bookings, ${rows.length} ${rows.length === 1 ? 'booking' : 'bookings'}`, itemType: 'export' });
    return csv([
      ['Ref', 'Tenant', 'Home', 'Zone', 'Landlord', 'Asked', 'Move-in', 'Rent (NGN)', 'Paid (NGN)', 'Status'],
      ...rows.map((r: any) => [r.reference, r.tenant.name, homeName(r.home), zones.get(r.home.zoneId) ?? '', r.landlord.name, day(r.createdAt), day(r.moveInDate), r.price, naira(r.paidKobo), r.step]),
    ]);
  }

  async one(id: string) {
    const [b] = await this.ds.query(
      `SELECT ${ROW}, ${AGENT} AS "agent", y."id" AS "paymentId", y."reference" AS "paymentReference", y."paidAt", b."confirmedAt", b."completedAt", b."cancelledAt", b."cancellationReason", b."paymentWindowExpiresAt" AS "payBy",
              t."email" AS "tenantEmail", t."phoneNumber" AS "tenantPhone", ${checksAs('t')} AS "tenantChecks", lu."id" AS "landlordUserId", lu."email" AS "landlordEmail", ${checksAs('lu')} AS "landlordChecks",
              l."payoutBankName" AS "bankName", RIGHT(l."payoutAccountNumber", 4) AS "last4",
              EXISTS (SELECT 1 FROM "agreements" a WHERE a."bookingId" = b."id") AS "hasAgreement"
         ${FROM} WHERE b."id" = $1`,
      [id],
    );
    if (!b) throw new NotFoundException('No booking with this link');
    const [quote, shares, log, cases] = await Promise.all([
      b.paymentId ? null : this.payments.quote(id),
      this.ds.query(
        `SELECT a."id", a."type"::text AS "type", a."beneficiaryType"::text AS "to", a."amountKobo", a."status"::text AS "status", a."availableAt", a."releasedAt",
                ${personAs('au')} AS "agentName", g."payoutBankName" AS "bankName", RIGHT(g."payoutAccountNumber", 4) AS "last4"
           FROM "payment_allocations" a LEFT JOIN "agent_profile" g ON g."id" = a."agentId" LEFT JOIN "user" au ON au."id" = g."userId" WHERE a."paymentId" = $1 ORDER BY a."amountKobo" DESC`,
        [b.paymentId],
      ),
      this.staff.history('booking', id),
      this.ds.query(`SELECT "id", "reference", "status", "createdAt" FROM "refund_cases" WHERE "bookingId" = $1 ORDER BY "createdAt" DESC`, [id]),
    ]);
    const sum = (type: string, to?: string) => shares.filter((s: any) => s.type === type && (!to || s.to === to)).reduce((t: number, s: any) => t + Number(s.amountKobo), 0);
    // The landlord's share holds the rent less the agent's part, and the landlord's own fees.
    const paid = { rentKobo: sum('RENT') + sum('AGENT_COMMISSION'), commissionKobo: sum('COMMISSION'), cautionKobo: sum('CAUTION_FEE'), total: Number(b.paidKobo ?? 0) };
    const rentOnly = b.paymentId ? await this.rentPaid(b.paymentId, id) : null;
    const feesKobo = rentOnly == null ? 0 : Math.max(0, paid.rentKobo - rentOnly);
    const months = Number(b.period) || 12;
    const stay = stayFrom(day(b.moveInDate), months);
    const paidAt = b.paidAt ? new Date(b.paidAt) : null;
    const sentAt = shares.filter((s: any) => s.releasedAt && ['LANDLORD', 'AGENT'].includes(s.to)).map((s: any) => s.releasedAt).sort().at(-1) ?? null;
    const { paidKobo, tenantEmail, tenantPhone, tenantChecks, landlordUserId, landlordEmail, landlordChecks, bankName, last4, price, ...rest } = b;
    return {
      ...rest,
      tenant: { ...b.tenant, email: tenantEmail, phone: tenantPhone, checks: tenantChecks },
      landlord: { ...b.landlord, userId: landlordUserId, email: landlordEmail, checks: landlordChecks, bankName, last4 },
      stay: { ...stay, months },
      sentAt,
      paid: !!b.paymentId,
      money: b.paymentId
        ? { rentKobo: rentOnly ?? paid.rentKobo, feesKobo, serviceFeeKobo: paid.commissionKobo, cautionKobo: paid.cautionKobo, totalKobo: paid.total }
        : quote && { rentKobo: quote.rentKobo, feesKobo: quote.additionalFeesKobo, serviceFeeKobo: quote.commissionKobo, cautionKobo: quote.cautionKobo, totalKobo: quote.total },
      goes: shares.map((s: any) => ({
        id: s.id,
        type: s.type,
        to: s.to,
        name: s.to === 'AGENT' ? s.agentName : s.to === 'LANDLORD' ? b.landlord.name : s.to === 'TENANT' ? b.tenant.name : 'TuCasa',
        bankName: s.to === 'AGENT' ? s.bankName : s.to === 'LANDLORD' ? bankName : null,
        last4: s.to === 'AGENT' ? s.last4 : s.to === 'LANDLORD' ? last4 : null,
        amountKobo: Number(s.amountKobo),
        sentAt: s.releasedAt,
        ...shareStage(s, paidAt),
      })),
      cancelUntil: paidAt ? cancelUntil(paidAt) : null,
      refundCases: cases,
      activity: this.activity(b, log),
    };
  }

  /** The rent the tenant agreed to, so the landlord's own fees can be shown apart. */
  private async rentPaid(paymentId: string, bookingId: string): Promise<number | null> {
    const [row] = await this.ds.query(
      `SELECT COALESCE((SELECT (a."terms"->>'rentKobo')::bigint FROM "agreements" a WHERE a."bookingId" = $2 LIMIT 1), (SELECT (r."rent"::bigint) * 100 FROM "renewals" r JOIN "payments" y ON y."renewalId" = r."id" WHERE y."id" = $1),
              (SELECT (b."agreedRent"::numeric * 100)::bigint FROM "bookings" b WHERE b."id" = $2)) AS kobo`,
      [paymentId, bookingId],
    );
    return row?.kobo == null ? null : Number(row.kobo);
  }

  private activity(b: any, log: any[]) {
    const said = (at: string | null, text: string) => (at ? [{ at, text }] : []);
    return [
      ...said(b.createdAt, `${b.tenant.name} asked to rent.`),
      ...said(b.confirmedAt, `${b.landlord.name} said yes.`),
      ...said(b.paidAt, `${b.tenant.name} paid.`),
      ...said(b.cancelledAt, b.step === 'declined' ? `${b.landlord.name} said no.` : 'The booking was cancelled.'),
      ...log.map((l) => ({ at: l.at, text: l.did, why: l.why, by: l.name, role: l.role })),
    ].sort((x, y) => +new Date(y.at) - +new Date(x.at));
  }

  /** Only staff see it. */
  async note(me: StaffMember, id: string, text: string) {
    const [b] = await this.ds.query(`SELECT b."bookingReference" AS "reference", p."zoneId" FROM "bookings" b JOIN "property" p ON p."id" = b."propertyId" WHERE b."id" = $1`, [id]);
    if (!b) throw new NotFoundException('No booking with this link');
    await this.staff.log(me, { did: 'Added a note', itemType: 'booking', itemId: id, item: b.reference, why: text.trim(), zoneId: b.zoneId });
    return this.one(id);
  }
}
