import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import type { StaffMember } from '@entities/staff/staff-member.entity';
import { LANDLORD_ZONES_OF_USER, TENANT_ZONES } from '@/modules/staff/staff-items.service';
import { zonesSeen } from '@/modules/staff/staff-powers';
import { StaffService } from '@/modules/staff/staff.service';

/** Matches nothing, so asking for a zone that isn't yours shows an empty list. */
const NOWHERE = ['-'];

@Injectable()
export class ZonesService {
  constructor(
    private readonly ds: DataSource,
    private readonly staff: StaffService,
  ) {}

  /** The zones a list covers: what they may see, narrowed to what they picked. Null: everywhere, homes with no zone too. */
  async seen(me: StaffMember, pick: { city?: string; zoneId?: string } = {}): Promise<string[] | null> {
    const mine = zonesSeen(me);
    if (!pick.city && !pick.zoneId) return mine;
    const picked = (await this.staff.allZones()).filter((z) => (!pick.city || z.city === pick.city) && (!pick.zoneId || z.id === pick.zoneId)).map((z) => z.id);
    const both = mine ? picked.filter((z) => mine.includes(z)) : picked;
    return both.length ? both : NOWHERE;
  }

  /** SQL for people in these zones. People with nothing anywhere yet are everyone's to help, unless a place was picked. */
  people(zoneList: string, pick: { city?: string; zoneId?: string }): string {
    const here = `(${zoneList})::text[] && ?::text[]`;
    return pick.city || pick.zoneId ? here : `(${here} OR cardinality(${zoneList}) = 0)`;
  }

  async names(): Promise<Map<string, string>> {
    return new Map((await this.staff.allZones()).map((z) => [z.id, z.name]));
  }

  /** Where a person's own rentals or homes are, for the activity log. */
  async firstOf(userId: string): Promise<string | null> {
    const [row] = await this.ds.query(`SELECT ${TENANT_ZONES} || ${LANDLORD_ZONES_OF_USER} AS zones FROM "user" u WHERE u."id" = $1`, [userId]);
    return row?.zones?.[0] ?? null;
  }
}
