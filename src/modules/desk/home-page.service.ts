import { Injectable, NotFoundException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import type { Users } from '@database/entities';
import { Property } from '@entities/property/property.entity';
import type { StaffMember } from '@entities/staff/staff-member.entity';
import { PropertyFlag, ViewingSettings } from '@entities/viewing/viewing.entity';
import { personName } from '@/common/utils/format';
import { LOWEST_OWN_RATE } from '@/modules/approvals/approval-rules';
import { ApprovalsService } from '@/modules/approvals/approvals.service';
import { todayInLagos } from '@/modules/booking/tenancy';
import { feeTable, homePct } from '@/modules/pricing/fee-rules';
import { HomeReviewService } from '@/modules/site-visits/home-review.service';
import { StaffService } from '@/modules/staff/staff.service';
import { ChargeReportsService } from '@/modules/viewings/charge-reports.service';
import { ZonesService } from './zones.service';

/** Fewer homes than this say nothing about what rent is usual there. */
const ENOUGH_HOMES = 3;

/** Everything staff see on one home's page, and on one flagged home's. */
@Injectable()
export class HomePageService {
  constructor(
    private readonly ds: DataSource,
    private readonly staff: StaffService,
    private readonly zones: ZonesService,
    private readonly approvals: ApprovalsService,
    private readonly review: HomeReviewService,
    private readonly reports: ChargeReportsService,
  ) {}

  async home(user: Users, me: StaffMember, id: string) {
    const p = await this.ds.getRepository(Property).findOne({ where: { id }, relations: ['rentalConditions', 'rentalConditions.customFees', 'spaceOverview', 'area', 'amenities', 'media', 'rulesPreferences'] });
    if (!p) throw new NotFoundException('Home not found');
    const [state, table, settings, flag, ownRate, removal, history, rent, setBy] = await Promise.all([
      this.review.one(user, id),
      feeTable(this.ds.manager),
      this.ds.getRepository(ViewingSettings).findOneBy({ propertyId: id }),
      this.ds.getRepository(PropertyFlag).findOne({ where: { propertyId: id }, order: { createdAt: 'DESC' } }),
      this.approvals.latestFor(me, 'own_rate', id),
      this.approvals.latestFor(me, 'removal', id),
      this.staff.history('home', id),
      this.usualRent(p),
      this.staff.person(p.ownFeeById),
    ]);
    const day = todayInLagos();
    const waiting = (a: Awaited<ReturnType<ApprovalsService['latestFor']>>) => (a?.status === 'waiting' ? a : null);
    return {
      ...state,
      landlord: { ...state.landlord, id: p.landlordId },
      home: {
        id: p.id, title: p.title, listingType: p.listingType, propertyType: p.propertyType, flat: p.flat, address: p.address, street: p.street, lga: p.lga, state: p.state,
        latitude: p.latitude, longitude: p.longitude, nearby: p.nearby, price: p.price, period: p.period, status: p.status, createdAt: p.createdAt, publishedAt: p.publishedAt,
        spaceOverview: p.spaceOverview, area: p.area, amenities: p.amenities, rentalConditions: p.rentalConditions, rulesPreferences: p.rulesPreferences, media: p.media,
      },
      removedAt: p.removedAt,
      newPin: p.newPin && { latitude: p.newPin.latitude, longitude: p.newPin.longitude, meters: p.newPin.meters, movedAt: p.newPin.movedAt, nearby: p.newPin.nearby ?? null },
      newAddress: p.newAddress && { ...p.newAddress, byId: undefined },
      newPhotos: p.newPhotos && { ...p.newPhotos, byId: undefined },
      listForMe: p.listForMe && { filledAt: p.filledAt, askedAt: p.listForMe.askedAt },
      forYesSince: p.forYesSince,
      inspectionFeeKobo: settings?.feeKobo ?? null,
      fee: {
        now: homePct(table, p, day),
        usual: homePct(table, { ...p, ownFeePct: null }, day),
        lowest: LOWEST_OWN_RATE,
        own: p.ownFeePct == null ? null : { percent: Number(p.ownFeePct), why: p.ownFeeWhy, by: personName(setBy?.user), at: p.ownFeeAt },
        asked: waiting(ownRate),
      },
      usualRent: rent,
      /** Waiting, or turned down this week, so whoever asked reads why. */
      removal: waiting(removal) ?? (removal?.status === 'sent_back' && removal.decidedAt && Date.now() - new Date(removal.decidedAt).getTime() < 7 * 86_400_000 ? removal : null),
      flag: flag && { id: flag.id, status: flag.status },
      history,
    };
  }

  /** The middle rent of similar homes in the same zone. */
  private async usualRent(p: Property): Promise<{ rent: number; homes: number } | null> {
    if (!p.zoneId || !p.listingType) return null;
    const [row] = await this.ds.query(
      `SELECT count(*)::int AS "homes", percentile_cont(0.5) WITHIN GROUP (ORDER BY "price"::numeric) AS "rent" FROM "property"
        WHERE "id" <> $1 AND "zoneId" = $2 AND "listingType" = $3 AND "removedAt" IS NULL AND "price" > 0 AND "status" IN ('published', 'rented')`,
      [p.id, p.zoneId, p.listingType],
    );
    return row.homes >= ENOUGH_HOMES ? { rent: Math.round(Number(row.rent)), homes: row.homes } : null;
  }

  async flag(me: StaffMember, id: string) {
    const f = await this.ds.getRepository(PropertyFlag).findOne({ where: { id }, relations: ['property', 'property.landlord', 'property.landlord.user', 'property.media'] });
    if (!f) throw new NotFoundException('Flag not found');
    const p = f.property;
    const [facts, names, person, removal, history] = await Promise.all([
      this.reports.flaggedHome(id),
      this.zones.names(),
      this.staff.person(f.staffId),
      this.approvals.latestFor(me, 'removal', p.id),
      this.staff.history('flag', id),
    ]);
    return {
      ...facts,
      home: { id: p.id, title: p.title, listingType: p.listingType, address: p.address, street: p.street, lga: p.lga, state: p.state, zoneId: p.zoneId, status: p.status, image: p.media?.imageUrls?.[0] ?? null },
      zone: names.get(p.zoneId ?? '') ?? null,
      landlordId: p.landlordId,
      landlord: { ...facts.landlord, userId: p.landlord.userId },
      staff: person && { userId: person.userId, name: personName(person.user) ?? 'Staff' },
      callAt: f.callAt,
      calledAt: f.calledAt,
      removedAt: p.removedAt,
      removal,
      history,
    };
  }
}
