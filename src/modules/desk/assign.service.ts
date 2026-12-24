import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import type { StaffMember } from '@entities/staff/staff-member.entity';
import { FlagStatus, PropertyFlag } from '@entities/viewing/viewing.entity';
import { adminSiteUrl } from '@/common/utils/site';
import { personName } from '@/common/utils/format';
import { MailService } from '@/modules/mail/mail.service';
import { homeName, whenInLagos } from '@/modules/notifications/notification-words';
import { roleName } from '@/modules/staff/staff-powers';
import { StaffService } from '@/modules/staff/staff.service';
import type { FlagCallDto, FlagsDto } from './desk.dto';
import { homeAs, months, personAs } from './sql';
import { ZonesService } from './zones.service';

const OPEN = [FlagStatus.OPEN, FlagStatus.UNDER_REVIEW];

/** Flagged homes, who looks into each one, and the call with the landlord. */
@Injectable()
export class AssignService {
  constructor(
    private readonly ds: DataSource,
    private readonly staff: StaffService,
    private readonly zones: ZonesService,
    private readonly mail: MailService,
  ) {}

  async flags(me: StaffMember, q: FlagsDto) {
    const zones = await this.zones.seen(me, q);
    const here = `($1::text[] IS NULL OR p."zoneId" = ANY($1))`;
    const [rows, [t]] = await Promise.all([
      this.ds.query(
        `SELECT f."id", f."reason", f."status"::text AS "status", f."createdAt", f."decideBy", f."askedAgainAt" IS NOT NULL AND f."lookedAgainAt" IS NULL AS "askedAgain", f."staffId", f."callAt", f."calledAt", ${homeAs()} AS "home", ${personAs('lu')} AS "landlord",
                (SELECT s."feeKobo" FROM "viewing_settings" s WHERE s."propertyId" = p."id" LIMIT 1) AS "feeKobo",
                (SELECT COUNT(*)::int FROM "viewings" v WHERE v."propertyId" = p."id" AND v."paidAt" > now() - interval '30 days') AS "paid30",
                (SELECT COUNT(*)::int FROM "bookings" b WHERE b."propertyId" = p."id" AND b."status"::text = 'completed' AND b."completedAt" > now() - interval '30 days') AS "rented30",
                (SELECT COUNT(*)::int FROM "charge_reports" r WHERE r."propertyId" = p."id") AS "reports",
                (SELECT COALESCE(SUM(v."hostShareKobo"), 0) FROM "viewings" v WHERE v."propertyId" = p."id" AND v."hostPayout"::text = 'held') AS "heldKobo", (SELECT COUNT(*)::int FROM "viewings" v WHERE v."propertyId" = p."id" AND v."hostPayout"::text = 'held') AS "heldCount"
           FROM "property_flags" f JOIN "property" p ON p."id" = f."propertyId" JOIN "landlord" l ON l."id" = p."landlordId" JOIN "user" lu ON lu."id" = l."userId"
          WHERE ${here} AND (f."status"::text IN ('open', 'under_review') OR (f."askedAgainAt" IS NOT NULL AND f."lookedAgainAt" IS NULL)) = $2 ORDER BY ${q.tab ? 'f."decidedAt" DESC NULLS LAST LIMIT 100' : 'f."createdAt" ASC'}`,
        [zones, !q.tab],
      ),
      this.ds.query(`SELECT COUNT(*)::int AS n FROM "charge_reports" r JOIN "property" p ON p."id" = r."propertyId" WHERE ${here} AND r."createdAt" >= $2`, [zones, months().start]),
    ]);
    const people = await this.staff.people(rows.map((r: any) => r.staffId).filter(Boolean));
    const items = rows.map((r: any) => ({ ...r, feeKobo: r.feeKobo == null ? null : Number(r.feeKobo), heldKobo: Number(r.heldKobo), staff: r.staffId ? { userId: r.staffId, name: personName(people.find((m) => m.userId === r.staffId)?.user) ?? 'Staff' } : null }));
    return {
      items,
      heldKobo: items.reduce((s: number, r: any) => s + r.heldKobo, 0),
      heldCount: items.reduce((s: number, r: any) => s + r.heldCount, 0),
      reportsThisMonth: t.n,
    };
  }

  private async find(id: string) {
    const f = await this.ds.getRepository(PropertyFlag).findOne({ where: { id }, relations: ['property', 'property.landlord', 'property.landlord.user'] });
    if (!f) throw new NotFoundException('Flag not found');
    return f;
  }

  /** Ops in the home's zone, plus the Heads of ops. The least busy first. */
  private async able(zoneId: string | null) {
    return (await this.staff.everyone()).filter((m) => m.active && m.role === 'ops' && (m.headOfOps || !m.zoneIds.length || (!!zoneId && m.zoneIds.includes(zoneId))));
  }

  async people(id: string) {
    const f = await this.find(id);
    const able = await this.able(f.property.zoneId);
    const rows = await this.ds.query(`SELECT "staffId", COUNT(*)::int AS "n" FROM "property_flags" WHERE "staffId" = ANY($1::uuid[]) AND "status"::text IN ('open', 'under_review') GROUP BY 1`, [able.map((m) => m.userId)]);
    const names = await this.zones.names();
    return {
      home: homeName(f.property),
      zone: names.get(f.property.zoneId ?? '') ?? null,
      staffId: f.staffId,
      people: able
        .map((m) => ({ userId: m.userId, name: personName(m.user) ?? 'Staff', role: roleName(m), zones: m.zoneIds.map((z) => names.get(z) ?? z), open: rows.find((r: any) => r.staffId === m.userId)?.n ?? 0 }))
        .sort((a, b) => Number(a.role === 'Head of ops') - Number(b.role === 'Head of ops') || a.open - b.open),
    };
  }

  async give(me: StaffMember, id: string, staffId: string) {
    const f = await this.find(id);
    if (!OPEN.includes(f.status) && !(f.askedAgainAt && !f.lookedAgainAt)) throw new ConflictException('This one is already decided');
    const to = (await this.able(f.property.zoneId)).find((m) => m.userId === staffId);
    if (!to) throw new BadRequestException("They don't cover this home's zone");
    if (f.staffId === staffId) return this.people(id);
    await this.ds.getRepository(PropertyFlag).update(id, { staffId });
    const [home, name] = [homeName(f.property), personName(to.user) ?? 'Staff'];
    await this.staff.log(me, { did: `Gave the flag on ${home} to ${name}`, itemType: 'flag', itemId: id, item: home, zoneId: f.property.zoneId });
    if (staffId !== me.userId && to.user?.email)
      void this.mail.sendAgentNotice(to.user.email, `Please look into ${home}`, [`${personName(me.user)} gave you a flagged home to look into.`], { url: `${adminSiteUrl()}/flagged/${id}`, label: 'Look into it' }).catch(() => undefined);
    return this.people(id);
  }

  /** Book a call with the landlord, or say it's done. */
  async call(me: StaffMember, id: string, dto: FlagCallDto) {
    const f = await this.find(id);
    if (!dto.done && !dto.at) throw new BadRequestException('Pick a time');
    const when = dto.at ? new Date(dto.at) : null;
    if (when && when.getTime() < Date.now()) throw new BadRequestException('Pick a time that is still to come');
    await this.ds.getRepository(PropertyFlag).update(id, dto.done ? { calledAt: new Date() } : { callAt: when, calledAt: null });
    const home = homeName(f.property);
    await this.staff.log(me, { did: dto.done ? `Called about ${home}` : `Booked a call about ${home} for ${whenInLagos(when!)}`, itemType: 'flag', itemId: id, item: home, why: dto.note?.trim() || null, zoneId: f.property.zoneId });
    const landlord = f.property.landlord?.user;
    if (!dto.done && landlord?.email) void this.mail.sendAgentNotice(landlord.email, `We'll call you about ${home}`, [`Someone from TuCasa will call you on ${whenInLagos(when!)}.`]).catch(() => undefined);
    return { callAt: dto.done ? f.callAt : when, calledAt: dto.done ? new Date() : null };
  }
}
