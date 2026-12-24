import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { DataSource, IsNull, Not } from 'typeorm';
import { FeeRule } from '@entities/payments/fee-rule.entity';
import { Property } from '@entities/property/property.entity';
import type { StaffMember } from '@entities/staff/staff-member.entity';
import { nairaFromKobo as naira, personName } from '@/common/utils/format';
import { LOWEST_OWN_RATE } from '@/modules/approvals/approval-rules';
import { ApprovalsService } from '@/modules/approvals/approvals.service';
import { todayInLagos } from '@/modules/booking/tenancy';
import { longDay } from '@/modules/agreements/agreement-text';
import { homeName } from '@/modules/notifications/notification-words';
import { cityPct, everywherePct, feeTable, homePct } from '@/modules/pricing/fee-rules';
import { StaffService } from '@/modules/staff/staff.service';
import type { AskFeeChangeDto, OwnRateDto } from './staff-money.dto';

const EVERYWHERE = 'everywhere';
const pct = (n: number) => `${n}%`;

/** The service fee tenants pay: for everyone, for one city between two dates, or for one home. */
@Injectable()
export class FeesService {
  constructor(
    private readonly ds: DataSource,
    private readonly approvals: ApprovalsService,
    private readonly staff: StaffService,
  ) {
    approvals.handle('fee', {
      approve: async (a, by) => {
        const { city, percent, startsOn, endsOn } = a.data as AskFeeChangeDto;
        const rules = this.ds.getRepository(FeeRule);
        await rules.save(rules.create({ city: city ?? null, percent, startsOn, endsOn: endsOn ?? null, why: a.reason, createdById: a.raisedById ?? by.userId }));
      },
    });
    approvals.handle('own_rate', {
      approve: async (a) => {
        await this.homes().update(a.itemId!, { ownFeePct: a.data.percent, ownFeeWhy: a.reason, ownFeeById: a.raisedById, ownFeeAt: new Date() });
      },
    });
  }

  private homes() {
    return this.ds.getRepository(Property);
  }

  async view(me: StaffMember, zones: string[] | null) {
    const day = todayInLagos();
    const [table, own, everyone] = await Promise.all([
      feeTable(this.ds.manager),
      this.homes().find({ where: { ownFeePct: Not(IsNull()), removedAt: IsNull() }, relations: ['landlord', 'landlord.user'], order: { ownFeeAt: 'DESC' } }),
      this.staff.everyone(),
    ]);
    const places = [null, ...table.areas.map((a) => a.name).sort()];
    const waiting = await Promise.all(places.map((city) => this.approvals.latestFor(me, 'fee', city ?? EVERYWHERE)));
    return {
      everywhere: everywherePct(table, day),
      places: places.map((city, i) => ({
        city,
        percent: city ? cityPct(table, city, day) : everywherePct(table, day),
        /** Agreed, now or later. */
        rules: table.rules.filter((r) => r.city === city && (!r.endsOn || r.endsOn >= day)).map(({ percent, startsOn, endsOn }) => ({ percent, startsOn, endsOn, on: startsOn <= day })),
        approval: waiting[i]?.status === 'waiting' ? waiting[i] : null,
      })),
      own: own
        .filter((h) => !zones || (h.zoneId && zones.includes(h.zoneId)))
        .map((h) => ({
          id: h.id,
          home: homeName(h),
          landlord: h.landlord?.businessName || personName(h.landlord?.user),
          percent: h.ownFeePct,
          usual: homePct(table, { ...h, ownFeePct: null }, day),
          why: h.ownFeeWhy,
          setBy: personName(everyone.find((m) => m.userId === h.ownFeeById)?.user),
          at: h.ownFeeAt,
        })),
      lowestOwn: LOWEST_OWN_RATE,
    };
  }

  async ask(me: StaffMember, dto: AskFeeChangeDto) {
    const today = todayInLagos();
    if (dto.startsOn < today) throw new BadRequestException("The first day can't be in the past");
    if (dto.endsOn && dto.endsOn < dto.startsOn) throw new BadRequestException('The last day must come after the first');
    const table = await feeTable(this.ds.manager);
    const city = dto.city ?? null;
    if (city && !table.areas.some((a) => a.name === city)) throw new NotFoundException("TuCasa isn't open there");
    const now = city ? cityPct(table, city, dto.startsOn) : everywherePct(table, dto.startsOn);
    if (now === dto.percent && !dto.endsOn) throw new BadRequestException(`It's already ${pct(now)}`);
    const rent = await this.usualRent(city);
    const [{ n }] = await this.ds.query(`SELECT count(*)::int AS n FROM "payments" y JOIN "bookings" b ON b."id" = y."bookingId" JOIN "property" p ON p."id" = b."propertyId" WHERE y."status" = 'SUCCESS' AND y."paidAt" > now() - interval '90 days' ${city ? 'AND p."zoneId" = ANY($1)' : ''}`, city ? [this.zonesOf(city, await this.staff.allZones(), table.areas)] : []);
    const lost = Math.round((rent * 100 * n * (now - dto.percent)) / 100);
    const where = city ?? 'everywhere';
    const kept = 'Bookings already asked for keep the fee they were shown.';
    await this.approvals.raise(me, {
      kind: 'fee',
      title: `Service fee ${city ? `in ${city}` : 'everywhere'}: ${pct(now)} to ${pct(dto.percent)}`,
      reason: dto.why.trim(),
      data: { city, percent: dto.percent, startsOn: dto.startsOn, endsOn: dto.endsOn ?? null },
      itemType: 'setting',
      itemId: city ?? EVERYWHERE,
      item: `Fees, ${where}`,
      detail: {
        groups: [
          { title: 'Change', rows: [['Where', city ?? 'Everywhere'], ['Service fee', `${pct(now)} to ${pct(dto.percent)}`], ['From', longDay(dto.startsOn)], ['Until', dto.endsOn ? `${longDay(dto.endsOn)}, then back to ${pct(now)}` : "It's changed again"]] },
          {
            title: 'What it changes',
            rows: [
              ...(rent ? ([[`Fee on a ${naira(rent * 100)} rent`, `${naira(rent * dto.percent)} instead of ${naira(rent * now)}`]] as [string, string][]) : []),
              ['Homes paid for in the last 3 months', String(n)],
              ...(n && rent ? ([[lost >= 0 ? 'Less fee income in 3 months, about' : 'More fee income in 3 months, about', naira(Math.abs(lost))]] as [string, string][]) : []),
            ],
          },
        ],
        approve: { title: 'Approve this fee change?', text: `Tenants pay ${pct(dto.percent)} ${city ? `in ${city}` : 'everywhere'} from ${longDay(dto.startsOn)}. ${kept}`, action: 'Approve change' },
        back: { title: 'Decline this fee change?', text: `Tenants still pay ${pct(now)}. Whoever asked sees your reason.` },
        meanwhile: `Tenants ${city ? `in ${city} ` : ''}still pay ${pct(now)}.`,
        done: `Tenants pay ${pct(dto.percent)} from ${longDay(dto.startsOn)}. ${kept}`,
        href: '/pricing',
      },
    });
    return { status: 'waiting' as const };
  }

  private zonesOf(city: string, zones: { id: string; state: string }[], areas: { name: string; state: string }[]) {
    const state = areas.find((a) => a.name === city)?.state;
    return zones.filter((z) => z.state === state).map((z) => z.id);
  }

  /** The middle rent there, so the example is about homes like theirs. */
  private async usualRent(city: string | null): Promise<number> {
    const zones = city ? this.zonesOf(city, await this.staff.allZones(), await this.staff.allAreas()) : null;
    const [{ rent }] = await this.ds.query(
      `SELECT percentile_cont(0.5) WITHIN GROUP (ORDER BY "price"::numeric) AS rent FROM "property" WHERE "removedAt" IS NULL AND "price" IS NOT NULL AND "status" IN ('published', 'rented') ${zones ? 'AND "zoneId" = ANY($1)' : ''}`,
      zones ? [zones] : [],
    );
    return Math.round(Number(rent) || 0);
  }

  async askOwnRate(me: StaffMember, propertyId: string, dto: OwnRateDto) {
    const home = await this.homes().findOne({ where: { id: propertyId, removedAt: IsNull() } });
    if (!home) throw new NotFoundException('Home not found');
    const table = await feeTable(this.ds.manager);
    const day = todayInLagos();
    const usual = homePct(table, { ...home, ownFeePct: null }, day);
    const now = homePct(table, home, day);
    if (dto.percent >= usual) throw new BadRequestException(`Its own rate has to be lower than the usual ${pct(usual)}`);
    if (dto.percent === now) throw new BadRequestException(`It's already ${pct(now)}`);
    const rent = Number(home.price) || 0;
    const others = await this.homes().count({ where: { ownFeePct: Not(IsNull()), removedAt: IsNull(), ...(home.zoneId ? { zoneId: home.zoneId } : {}) } });
    const name = homeName(home);
    await this.approvals.raise(me, {
      kind: 'own_rate',
      title: `${pct(dto.percent)} own rate for ${name}`,
      reason: dto.why.trim(),
      data: { percent: dto.percent },
      itemType: 'home',
      itemId: propertyId,
      item: name,
      zoneId: home.zoneId,
      detail: {
        groups: [
          { title: 'Service fee', rows: [['Now', home.ownFeePct != null ? `Own rate, ${pct(now)}` : `Usual, ${pct(now)}`], ['Asked for', `Own rate, ${pct(dto.percent)}`], ...(rent ? ([[`Tenant's fee on a ${naira(rent * 100)} rent`, `${naira(rent * dto.percent)} instead of ${naira(rent * now)}`]] as [string, string][]) : [])] },
          { title: 'Rules', rows: [['Lowest own rate', pct(LOWEST_OWN_RATE)], ['Other homes there with their own rate', String(others - (home.ownFeePct != null ? 1 : 0))]] },
        ],
        approve: { title: `Approve ${pct(dto.percent)} for this home?`, text: 'Tenants who ask for it from now on pay this fee. It stays until someone removes it.', action: 'Approve rate' },
        back: { title: 'Decline this rate?', text: `The home stays at ${pct(now)}. Whoever asked sees your reason.` },
        meanwhile: `The home can go live at ${pct(now)} while you wait.`,
        done: `New bookings for this home pay a service fee of ${pct(dto.percent)}.`,
        href: `/properties/${propertyId}`,
      },
    });
    return { status: 'waiting' as const };
  }

  /** Back to the usual fee. Needs nobody else: it's the normal price. */
  async removeOwnRate(me: StaffMember, propertyId: string) {
    const home = await this.homes().findOneBy({ id: propertyId });
    if (!home) throw new NotFoundException('Home not found');
    if (home.ownFeePct == null) throw new BadRequestException("This home doesn't have its own rate");
    await this.homes().update(propertyId, { ownFeePct: null, ownFeeWhy: null, ownFeeById: null, ownFeeAt: null });
    await this.staff.log(me, { did: `Removed the ${pct(home.ownFeePct)} own rate`, itemType: 'home', itemId: propertyId, item: homeName(home), zoneId: home.zoneId });
    return { status: 'removed' as const };
  }
}
