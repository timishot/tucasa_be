import { ForbiddenException, Injectable, Logger, type OnApplicationBootstrap } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { ArrayContains, In, IsNull, MoreThan, MoreThanOrEqual, Not, Repository } from 'typeorm';
import { Role, Users } from '@database/entities';
import { OpenArea } from '@entities/area/open-area.entity';
import { Zone } from '@entities/area/zone.entity';
import { Property } from '@entities/property/property.entity';
import { StaffDayOff } from '@entities/staff/staff-day-off.entity';
import { StaffLog } from '@entities/staff/staff-log.entity';
import { StaffMember } from '@entities/staff/staff-member.entity';
import { personName } from '@/common/utils/format';
import { todayInLagos } from '@/modules/booking/tenancy';
import { ABOUT_THEM, PRIVATE, whoSql } from './log-people';
import { isId } from './staff-items.service';
import { pagesOf } from './staff-pages';
import { covers, needsTwoStep, powersOf, roleName, zonesSeen, type StaffPower } from './staff-powers';
import type { StaffItem } from './staff-can';
import { areaOf, zoneOf, type Address } from './zones';

export interface LogEntry {
  did: string;
  itemType: StaffItem | 'visit' | 'money' | 'review' | 'report' | 'approval' | 'export' | 'help';
  itemId?: string | null;
  item?: string | null;
  why?: string | null;
  zoneId?: string | null;
  /** The accounts it's about. Only needed when the item can't tell us, such as a batch of payouts. */
  about?: string[];
}

/** Who works at TuCasa, what they can do and which zones they cover. */
@Injectable()
export class StaffService implements OnApplicationBootstrap {
  private readonly logger = new Logger(StaffService.name);

  constructor(
    @InjectRepository(StaffMember) private readonly staff: Repository<StaffMember>,
    @InjectRepository(Zone) private readonly zones: Repository<Zone>,
    @InjectRepository(OpenArea) private readonly areas: Repository<OpenArea>,
    @InjectRepository(StaffDayOff) private readonly daysOff: Repository<StaffDayOff>,
    @InjectRepository(StaffLog) private readonly logs: Repository<StaffLog>,
    @InjectRepository(Property) private readonly homes: Repository<Property>,
  ) {}

  onApplicationBootstrap() {
    void this.placeHomes().catch((e) => this.logger.error(`Homes not put in their zones: ${e.message}`));
  }

  /** Puts homes in the zone their address is in: ones without a zone, or all of them once zones change. */
  async placeHomes(all = false): Promise<number> {
    const homes = await this.homes.find({
      where: all ? {} : { zoneId: IsNull(), state: Not(IsNull()) },
      select: { id: true, zoneId: true, address: true, street: true, lga: true, state: true },
    });
    const zones = await this.allZones();
    let moved = 0;
    for (const h of homes) {
      const zoneId = zoneOf(h, zones)?.id ?? null;
      if (zoneId === h.zoneId) continue;
      await this.homes.update(h.id, { zoneId });
      moved++;
    }
    return moved;
  }

  /** The staff record behind an admin account. The first admin ever is a Super admin. */
  async of(user: Pick<Users, 'id' | 'role'>): Promise<StaffMember> {
    if (user.role !== Role.ADMIN) throw new ForbiddenException('Only TuCasa staff can do this');
    let me = await this.staff.findOne({ where: { userId: user.id }, relations: ['user'] });
    if (!me && !(await this.staff.exists({ where: { role: 'super_admin', active: true } }))) {
      await this.staff.createQueryBuilder().insert().values({ userId: user.id, role: 'super_admin' }).orIgnore().execute();
      me = await this.staff.findOne({ where: { userId: user.id }, relations: ['user'] });
    }
    if (!me?.active) throw new ForbiddenException("You don't have a staff role yet. Ask a Super admin to add you.");
    return me;
  }

  /** Their record, once we know they can do this, and in this zone when one is given. */
  async must(user: Pick<Users, 'id' | 'role'>, power: StaffPower, zoneId?: string | null): Promise<StaffMember> {
    const me = await this.of(user);
    if (!powersOf(me).includes(power)) throw new ForbiddenException(`Your role, ${roleName(me)}, can't do this`);
    if (zoneId !== undefined && !covers(me, zoneId)) throw await this.notYourZone(me, zoneId);
    return me;
  }

  async notYourZone(me: StaffMember, zoneId: string | null, name?: string) {
    const [zone, mine, leads] = await Promise.all([this.zone(zoneId), this.zoneNames(me), this.leadsOf(zoneId)]);
    const lead = leads.find((l) => l.cityLead);
    const ask = lead ? `Ask ${personName(lead.user)}, who leads it, or the Head of ops.` : 'Ask the Head of ops.';
    return new ForbiddenException({ code: 'NOT_YOUR_ZONE', message: `${name || 'This'} is in ${zone?.name ?? 'another zone'}. You cover ${mine}. ${ask}` });
  }

  async view(user: Pick<Users, 'id' | 'role'>) {
    const me = await this.of(user);
    void this.staff.update({ userId: me.userId }, { lastActiveAt: new Date() }).catch(() => undefined);
    const seen = zonesSeen(me);
    const zones = await this.allZones();
    return {
      userId: me.userId,
      name: personName(me.user),
      role: me.role,
      roleName: roleName(me),
      cityLead: me.cityLead,
      headOfOps: me.headOfOps,
      powers: powersOf(me),
      pages: pagesOf(me),
      zones: (seen ? zones.filter((z) => seen.includes(z.id)) : zones).map(({ id, name, city, places }) => ({ id, name, city, places })),
      allZones: !seen,
      needsTwoStep: needsTwoStep(me),
    };
  }

  // ─── Zones and areas ─────────────────────────────────────

  allZones(): Promise<Zone[]> {
    return this.zones.find({ order: { position: 'ASC', name: 'ASC' } });
  }

  allAreas(): Promise<OpenArea[]> {
    return this.areas.find({ order: { openedAt: 'ASC', name: 'ASC' } });
  }

  zone(id: string | null): Promise<Zone | null> {
    return id ? this.zones.findOneBy({ id }) : Promise.resolve(null);
  }

  async zoneNames(m: Pick<StaffMember, 'zoneIds' | 'role' | 'headOfOps' | 'cityLead'>): Promise<string> {
    const seen = zonesSeen(m);
    if (!seen) return 'all cities';
    return (await this.zones.findBy({ id: In(seen) })).map((z) => z.name).join(' and ');
  }

  async placeOf(home: Address): Promise<{ zone: Zone | null; area: OpenArea | null }> {
    const [zones, areas] = await Promise.all([this.allZones(), this.allAreas()]);
    return { zone: zoneOf(home, zones), area: areaOf(home, areas) };
  }

  // ─── People ──────────────────────────────────────────────

  person(userId: string | null): Promise<StaffMember | null> {
    return userId ? this.staff.findOne({ where: { userId }, relations: ['user'] }) : Promise.resolve(null);
  }

  people(userIds: string[]): Promise<StaffMember[]> {
    return userIds.length ? this.staff.find({ where: { userId: In(userIds) }, relations: ['user'] }) : Promise.resolve([]);
  }

  everyone(): Promise<StaffMember[]> {
    return this.staff.find({ relations: ['user'], order: { createdAt: 'ASC' } });
  }

  /** Who can go on a home check in this zone. */
  async visitorsIn(zoneId: string): Promise<StaffMember[]> {
    const all = await this.staff.find({ where: { active: true, role: In(['ops', 'super_admin']) }, relations: ['user'], order: { createdAt: 'ASC' } });
    return all.filter((m) => covers(m, zoneId) && (m.role === 'ops' || Object.values(m.weeklyTimes ?? {}).some((t) => t.length)));
  }

  /** Who sorts out what goes wrong here: its City leads, or else the Head of ops, or else the Super admins. */
  async leadsOf(zoneId: string | null): Promise<StaffMember[]> {
    const all = await this.staff.find({ where: { active: true, role: In(['ops', 'super_admin']) }, relations: ['user'] });
    const leads = all.filter((m) => m.cityLead && !m.headOfOps && !!zoneId && m.zoneIds.includes(zoneId));
    if (leads.length) return leads;
    const heads = all.filter((m) => m.headOfOps);
    return heads.length ? heads : all.filter((m) => m.role === 'super_admin');
  }

  comingDaysOff(): Promise<StaffDayOff[]> {
    return this.daysOff.find({ where: { day: MoreThanOrEqual(todayInLagos()) }, order: { day: 'ASC' } });
  }

  // ─── The log ─────────────────────────────────────────────

  /** What happened to one thing, oldest first. */
  async history(itemType: string, itemId: string, limit = 30) {
    const rows = await this.logs.find({ where: { itemType, itemId }, order: { createdAt: 'DESC' }, take: limit });
    return this.withWho(rows.reverse());
  }

  /** Everything done about one person or their money, newest first. */
  async historyOf(me: StaffMember, userId: string, limit = 30) {
    const about = ArrayContains([userId]);
    const itemType = powersOf(me).some((p) => p === 'support' || p === 'suspend') ? undefined : Not(In(PRIVATE));
    const seen = zonesSeen(me);
    const where = seen
      ? [{ about, itemType: In(ABOUT_THEM) }, { about, itemType, zoneId: IsNull() }, { about, itemType, zoneId: In(seen) }]
      : { about, itemType };
    return this.withWho(await this.logs.find({ where, order: { createdAt: 'DESC' }, take: limit }));
  }

  /** The accounts an entry is about. Not knowing must never keep it out of the log. */
  private async whoFor(e: LogEntry): Promise<string[]> {
    if (e.about) return [...new Set(e.about)];
    const sql = whoSql(e.itemType);
    if (!sql || !isId(e.itemId)) return [];
    try {
      const rows: { userId: string | null }[] = await this.logs.query(sql, [e.itemId]);
      return rows.map((r) => r.userId).filter((id): id is string => !!id);
    } catch (err) {
      this.logger.error(`Not known who this is about: ${e.did} (${(err as Error).message})`);
      return [];
    }
  }

  /** Log lines with the role each person had, and what they cover while they still have it: "Finance · All cities". */
  async withWho(rows: StaffLog[]) {
    const [people, zones] = await Promise.all([this.everyone(), this.allZones()]);
    return rows.map((r) => {
      const m = people.find((p) => p.userId === r.staffId);
      const seen = m ? zonesSeen(m) : null;
      const now = m && roleName(m);
      return {
        id: r.id,
        staffId: r.staffId,
        name: r.staffName,
        role: r.staffRole ?? now ?? (r.staffId ? 'Left TuCasa' : 'Automatic'),
        covers: !m || m.role === 'super_admin' || (r.staffRole && r.staffRole !== now) ? null : seen ? zones.filter((z) => seen.includes(z.id)).map((z) => z.name).join(' and ') : 'All cities',
        did: r.did,
        why: r.why,
        itemType: r.itemType,
        itemId: r.itemId,
        item: r.item,
        at: r.createdAt,
      };
    });
  }

  /** Never throws: what they did still happened. */
  async log(by: StaffMember | null, e: LogEntry, oncePerHour = false): Promise<void> {
    try {
      const hourAgo = new Date(Date.now() - 60 * 60 * 1000);
      if (oncePerHour && by && (await this.logs.existsBy({ staffId: by.userId, did: e.did, itemId: e.itemId ?? IsNull(), createdAt: MoreThan(hourAgo) }))) return;
      // Cut to what the columns hold: a long name must never keep something out of the log.
      await this.logs.insert({
        ...e,
        about: await this.whoFor(e),
        staffId: by?.userId ?? null,
        staffName: (by ? (personName(by.user) ?? 'Staff') : 'TuCasa').slice(0, 160),
        staffRole: by ? roleName(by) : null,
        item: e.item?.slice(0, 200) ?? null,
      });
    } catch (err) {
      this.logger.error(`Not logged: ${e.did} (${(err as Error).message})`);
    }
  }
}
