import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { DataSource, In, IsNull } from 'typeorm';
import { Users } from '@database/entities';
import { Booking, BookingStatus } from '@entities/booking/booking.entity';
import { Property, PropertyStatus } from '@entities/property/property.entity';
import type { StaffMember } from '@entities/staff/staff-member.entity';
import { HostPayout, Viewing } from '@entities/viewing/viewing.entity';
import { nairaFromKobo as naira, personName } from '@/common/utils/format';
import { ApprovalsService } from '@/modules/approvals/approvals.service';
import { BookingsService } from '@/modules/booking/booking.service';
import { addressKey } from '@/modules/properties/blocked-address';
import { homeName } from '@/modules/notifications/notification-words';
import { StaffService } from '@/modules/staff/staff.service';
import { ViewingHostsService } from '@/modules/viewings/viewing-hosts.service';
import { ViewingFlagsService } from '@/modules/viewings/viewing-flags.service';

/** Taking a home off TuCasa for good. */
@Injectable()
export class RemovalsService {
  constructor(
    private readonly ds: DataSource,
    private readonly approvals: ApprovalsService,
    private readonly staff: StaffService,
    private readonly flagged: ViewingFlagsService,
    private readonly hosts: ViewingHostsService,
    private readonly bookings: BookingsService,
  ) {
    approvals.handle('removal', { approve: (a, by) => this.remove(a.itemId!, a.reason ?? '', by) });
  }

  private async home(id: string) {
    const home = await this.ds.getRepository(Property).findOne({ where: { id, removedAt: IsNull() }, relations: ['landlord', 'landlord.user'] });
    if (!home) throw new NotFoundException('Home not found');
    if (home.status === PropertyStatus.RENTED || (await this.ds.getRepository(Booking).existsBy({ propertyId: id, status: BookingStatus.COMPLETED })))
      throw new ConflictException({ code: 'HOME_RENTED', message: 'Someone who paid lives here or is about to. Cancel or finish that booking first.' });
    return home;
  }

  private held(propertyId: string) {
    return this.ds.getRepository(Viewing).find({ where: { propertyId, hostPayout: HostPayout.HELD } });
  }

  async ask(me: StaffMember, propertyId: string, why: string) {
    const home = await this.home(propertyId);
    const [held, facts, others] = await Promise.all([
      this.held(propertyId),
      this.ds.query(
        `SELECT (SELECT count(*)::int FROM "viewings" WHERE "propertyId" = $1 AND "status" = 'done' AND "startsAt" > now() - interval '30 days') AS "inspections",
                (SELECT count(*)::int FROM "charge_reports" WHERE "propertyId" = $1) AS "charges",
                (SELECT count(*)::int FROM "warnings" WHERE "userId" = $2) AS "warnings"`,
        [propertyId, home.landlord?.userId ?? null],
      ),
      this.ds.getRepository(Property).count({ where: { landlordId: home.landlordId, removedAt: IsNull() } }),
    ]);
    const fees = held.reduce((t, v) => t + v.feeKobo, 0);
    const name = homeName(home);
    const landlord = personName(home.landlord?.user) ?? 'The landlord';
    await this.approvals.raise(me, {
      kind: 'removal',
      title: `Remove ${name}`,
      reason: why.trim(),
      itemType: 'home',
      itemId: propertyId,
      item: name,
      zoneId: home.zoneId,
      detail: {
        groups: [
          { title: 'What we know', rows: [['Landlord', landlord], ['Inspections in 30 days', String(facts[0].inspections)], ['Tenants who reported a charge', String(facts[0].charges)], ['Warnings the landlord already has', String(facts[0].warnings)]] },
          { title: 'If removed', rows: [['Listing', 'Gone for good, address blocked'], ['Held inspection fees', held.length ? `${naira(fees)} back to ${held.length} ${held.length === 1 ? 'tenant' : 'tenants'}` : 'None'], ["Landlord's other homes", others > 1 ? 'Stay up' : 'No others'], ['Landlord', 'Gets a warning']] },
        ],
        approve: { title: 'Remove this home for good?', text: "The address can't be listed again. This can't be undone.", action: 'Remove for good' },
        back: { title: 'Decline the removal?', text: 'The home stays as it is. Whoever asked sees your reason.' },
        meanwhile: 'The home stays as it is and its payouts stay held.',
        done: `The home is gone and the address is blocked.${held.length ? ` ${held.length === 1 ? 'One tenant gets' : `${held.length} tenants get`} ${naira(fees)} back.` : ''} ${landlord} has been warned.`,
        href: `/properties/${propertyId}`,
      },
    });
    return { status: 'waiting' as const };
  }

  private async remove(propertyId: string, why: string, by: StaffMember) {
    const home = await this.home(propertyId);
    // Told first: once it's gone we can no longer look up who answers for it.
    await this.hosts.tellOwners(propertyId, `${homeName(home)} has been removed from TuCasa`, [`We took it off for good: ${why}`, 'This is a warning. If something like this happens again, we may close your account. Your other homes stay up.']);
    await this.flagged.closeForGood(await this.ds.getRepository(Users).findOneByOrFail({ id: by.userId }), propertyId, why);
    const open = await this.ds.getRepository(Booking).find({ where: { propertyId, status: In([BookingStatus.PENDING, BookingStatus.CONFIRMED]) }, select: { id: true } });
    for (const b of open) await this.bookings.updateStatus(b.id, { status: BookingStatus.CANCELLED, cancellationReason: 'This home is no longer on TuCasa.' }, by.userId);
    await this.ds.transaction(async (em) => {
      await em.update(Property, propertyId, { status: PropertyStatus.INACTIVE, removedAt: new Date() });
      await em.query(`INSERT INTO "blocked_addresses" ("propertyId", "address", "latitude", "longitude", "why", "createdById") VALUES ($1, $2, $3, $4, $5, $6)`, [propertyId, addressKey(home), home.latitude ?? null, home.longitude ?? null, why, by.userId]);
      if (home.landlord) await em.query(`INSERT INTO "warnings" ("userId", "text", "propertyId", "byId") VALUES ($1, $2, $3, $4)`, [home.landlord.userId, why, propertyId, by.userId]);
    });
  }
}
