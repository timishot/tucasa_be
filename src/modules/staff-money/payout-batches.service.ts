import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { DataSource } from 'typeorm';
import type { StaffMember } from '@entities/staff/staff-member.entity';
import { nairaFromKobo as naira, personName } from '@/common/utils/format';
import { PAYOUT_BATCH_LIMIT_KOBO } from '@/modules/approvals/approval-rules';
import { ApprovalsService } from '@/modules/approvals/approvals.service';
import { longDay } from '@/modules/agreements/agreement-text';
import { todayInLagos } from '@/modules/booking/tenancy';
import { type DuePayouts, PayoutsService } from '@/modules/payouts/payouts.service';
import { StaffService } from '@/modules/staff/staff.service';
import { areaOf } from '@/modules/staff/zones';

/** One batch can wait at a time. */
const BATCH = 'batch';

interface Line {
  id: string;
  kind: 'landlord' | 'agent' | 'inspection';
  kobo: number;
  to: string;
  userId: string | null;
  home: { id: string; address: string | null; street: string | null; lga: string | null; state: string | null; status: string } | null;
}

/** Sending what's due to landlords and agents. Big batches wait for a Super admin. */
@Injectable()
export class PayoutBatchesService {
  private readonly logger = new Logger(PayoutBatchesService.name);

  constructor(
    private readonly ds: DataSource,
    private readonly payouts: PayoutsService,
    private readonly approvals: ApprovalsService,
    private readonly staff: StaffService,
  ) {
    approvals.handle('payouts', {
      approve: async (a, by) => {
        const { shareIds, viewingIds } = a.data as { shareIds: string[]; viewingIds: string[] };
        await this.payouts.runNow(a.raisedById, { shareIds, viewingIds, approvedBy: by.userId });
      },
    });
  }

  private async lines(due: DuePayouts): Promise<Line[]> {
    const HOME = `p."id" AS "pid", p."address", p."street", p."lga", p."state", p."status"::text AS "pstatus"`;
    const NAME = `u."id" AS "userId", u."firstName", u."lastName", u."name"`;
    const [shares, viewings] = await Promise.all([
      this.ds.query(
        `SELECT a."id", a."amountKobo" AS "kobo", a."agentId", ${NAME}, ${HOME} FROM "payment_allocations" a
           JOIN "bookings" b ON b."id" = a."bookingId" LEFT JOIN "property" p ON p."id" = b."propertyId"
           LEFT JOIN "agent_profile" g ON g."id" = a."agentId" LEFT JOIN "landlord" l ON a."agentId" IS NULL AND l."id"::text = a."beneficiaryId"::text
           LEFT JOIN "user" u ON u."id" = COALESCE(g."userId", l."userId") WHERE a."id" = ANY($1)`,
        [due.shares.map((a) => a.id)],
      ),
      this.ds.query(
        `SELECT v."id", v."hostShareKobo" AS "kobo", ${NAME}, ${HOME} FROM "viewings" v JOIN "property" p ON p."id" = v."propertyId" JOIN "user" u ON u."id" = v."hostUserId" WHERE v."id" = ANY($1)`,
        [due.viewings.map((v) => v.id)],
      ),
    ]);
    const line = (kind: (r: any) => Line['kind']) => (r: any): Line => ({
      id: r.id,
      kind: kind(r),
      kobo: Number(r.kobo),
      to: personName(r) ?? 'Someone',
      userId: r.userId,
      home: r.pid ? { id: r.pid, address: r.address, street: r.street, lga: r.lga, state: r.state, status: r.pstatus } : null,
    });
    return [...shares.map(line((r) => (r.agentId ? 'agent' : 'landlord'))), ...viewings.map(line(() => 'inspection'))];
  }

  private async summary(withFailed: boolean) {
    const due = await this.payouts.due(withFailed);
    const [lines, areas] = await Promise.all([this.lines(due), this.staff.allAreas()]);
    const add = (rows: Line[]) => ({ count: rows.length, kobo: rows.reduce((t, l) => t + l.kobo, 0) });
    const biggest = lines.reduce<Line | null>((top, l) => (!top || l.kobo > top.kobo ? l : top), null);
    const cities = new Map<string, number>();
    for (const l of lines) {
      const city = (l.home && areaOf(l.home, areas)?.name) || 'Somewhere else';
      cities.set(city, (cities.get(city) ?? 0) + l.kobo);
    }
    return {
      due,
      total: add(lines),
      landlords: add(lines.filter((l) => l.kind === 'landlord')),
      agents: add(lines.filter((l) => l.kind === 'agent')),
      inspections: add(lines.filter((l) => l.kind === 'inspection')),
      biggest: biggest ? { kobo: biggest.kobo, to: biggest.to } : null,
      cities: [...cities].map(([name, kobo]) => ({ name, kobo })).sort((a, b) => b.kobo - a.kobo),
      /** Whoever is paid, so it's in each one's History. */
      people: [...new Set(lines.map((l) => l.userId).filter((id): id is string => !!id))],
      homes: [...new Set(lines.map((l) => l.home?.id).filter((id): id is string => !!id))],
    };
  }

  async view(me: StaffMember) {
    const [s, all, alone, settings, approval] = await Promise.all([
      this.summary(false),
      this.payouts.due(true),
      this.payouts.sentAloneToday(),
      this.payouts.settings(),
      this.approvals.latestFor(me, 'payouts', BATCH),
    ]);
    const { due, homes: _homes, people: _people, ...batch } = s;
    return {
      ...batch,
      failed: due.failed,
      onHold: due.onHold,
      withFailed: { count: all.shares.length + all.viewings.length, kobo: all.shares.reduce((t, a) => t + Number(a.amountKobo), 0) + all.viewings.reduce((t, v) => t + v.hostShareKobo, 0) },
      limitKobo: PAYOUT_BATCH_LIMIT_KOBO,
      sentAloneTodayKobo: alone,
      needsApproval: batch.total.kobo + alone > PAYOUT_BATCH_LIMIT_KOBO,
      daily: { on: settings.autoEnabled, lastRunAt: settings.lastRunAt, lastRun: settings.lastRunResult },
      approval: approval?.status === 'waiting' ? approval : null,
    };
  }

  /** me null: the daily run. */
  async send(me: StaffMember | null, opts: { withFailed?: boolean; note?: string }) {
    const s = await this.summary(!!opts.withFailed);
    if (!s.total.count) {
      if (me) throw new BadRequestException('Nothing is due right now');
      return { status: 'nothing' as const };
    }
    const ids = { shareIds: s.due.shares.map((a) => a.id), viewingIds: s.due.viewings.map((v) => v.id) };
    if (s.total.kobo + (await this.payouts.sentAloneToday()) <= PAYOUT_BATCH_LIMIT_KOBO) {
      const result = await this.payouts.runNow(me?.userId ?? null, me ? { ...ids, approvedBy: me.userId } : undefined);
      await this.staff.log(me, { did: `Sent ${result.sent} ${result.sent === 1 ? 'payout' : 'payouts'}${result.failed ? `, ${result.failed} failed` : ''}`, itemType: 'money', itemId: BATCH, item: `Payouts, ${longDay(todayInLagos())}`, why: opts.note, about: s.people });
      return { status: 'sent' as const, ...result };
    }
    if (!me && (await this.approvals.waitingFor('payouts', BATCH))) return { status: 'waiting' as const };
    const checks = await this.checks(s.homes);
    const people = (g: { count: number; kobo: number }) => `${g.count}, ${naira(g.kobo)}`;
    const day = longDay(todayInLagos());
    await this.approvals.raise(me, {
      kind: 'payouts',
      title: `Payouts for ${day}`,
      amountKobo: s.total.kobo,
      reason: opts.note?.trim() || `Over ${naira(PAYOUT_BATCH_LIMIT_KOBO)}`,
      data: ids,
      itemType: 'money',
      itemId: BATCH,
      item: `Payouts, ${day}`,
      about: s.people,
      detail: {
        groups: [
          {
            title: 'Batch',
            rows: [
              ['Payouts', String(s.total.count)],
              ['Total', naira(s.total.kobo)],
              ['Landlords', people(s.landlords)],
              ['Agents', people(s.agents)],
              ...(s.inspections.count ? ([['Inspection fees', people(s.inspections)]] as [string, string][]) : []),
              ['Biggest', `${naira(s.biggest!.kobo)} to ${s.biggest!.to}`],
            ],
          },
          { title: 'By city', rows: s.cities.map((c) => [c.name, naira(c.kobo)] as [string, string]) },
          { title: 'Checks', rows: checks },
        ],
        approve: { title: `Send ${naira(s.total.kobo)}?`, text: `${s.total.count} payouts leave TuCasa's Paystack balance straight away. Anything that went on hold since then is left out.`, action: 'Approve and send' },
        back: { title: 'Send this batch back?', text: 'Nothing goes out. Finance sees your reason.' },
        meanwhile: 'They go out as soon as a Super admin approves. Until then landlords and agents see that their money is being sent.',
        done: 'The payouts are on their way to their banks.',
        href: '/payments/payouts',
      },
    });
    return { status: 'waiting' as const };
  }

  private async checks(homeIds: string[]): Promise<[string, string][]> {
    const [[review], [bank], [usual]] = await Promise.all([
      this.ds.query(`SELECT count(DISTINCT "propertyId")::int AS n FROM "property_flags" WHERE "propertyId" = ANY($1) AND "status" IN ('open', 'under_review')`, [homeIds]),
      this.ds.query(`SELECT count(*)::int AS n FROM "bank_changes" WHERE "status" = 'approved' AND "createdAt" > now() - interval '7 days'`),
      this.ds.query(`SELECT min(d.kobo) AS low, max(d.kobo) AS high FROM (SELECT sum("amountKobo") AS kobo FROM "payouts" WHERE "status" = 'SUCCESS' AND "createdAt" > now() - interval '30 days' GROUP BY date_trunc('day', "createdAt")) d`),
    ]);
    return [
      ['Payout accounts changed this week', bank.n ? `${bank.n}, approved by Finance` : 'None'],
      ['Homes being checked', review.n ? String(review.n) : 'None in this batch'],
      ['Usual day, last 30 days', usual.high ? (usual.low === usual.high ? naira(Number(usual.high)) : `${naira(Number(usual.low))} to ${naira(Number(usual.high))}`) : 'No payouts yet'],
    ];
  }

  /** One share by itself: sending it now, or trying a failed one again. */
  async sendOne(me: StaffMember, allocationId: string) {
    const [row] = await this.ds.query(`SELECT "amountKobo" FROM "payment_allocations" WHERE "id" = $1`, [allocationId]);
    if (row && Number(row.amountKobo) + (await this.payouts.sentAloneToday()) > PAYOUT_BATCH_LIMIT_KOBO)
      throw new BadRequestException({ code: 'NEEDS_BATCH', message: `That takes today over ${naira(PAYOUT_BATCH_LIMIT_KOBO)}. Send it with the rest of today's payouts so a Super admin can approve them.` });
    return this.payouts.send(allocationId, me.userId, me.userId, true);
  }

  @Cron('0 9 * * 1-5', { timeZone: 'Africa/Lagos' })
  async daily(): Promise<void> {
    if (!(await this.payouts.settings()).autoEnabled || this.payouts.busy) return;
    await this.send(null, {}).catch((err) => this.logger.error(`Daily payouts: ${err.message}`));
  }
}
