import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import type { StaffMember } from '@entities/staff/staff-member.entity';
import { LANDLORD_ZONES_OF_USER, TENANT_ZONES } from '@/modules/staff/staff-items.service';
import { pagesOf } from '@/modules/staff/staff-pages';
import { zonesSeen } from '@/modules/staff/staff-powers';
import { homeAs, like, personAs } from './sql';
import { ZonesService } from './zones.service';

const FEW = 5;

/** The box at the top of every staff page. */
@Injectable()
export class FindService {
  constructor(
    private readonly ds: DataSource,
    private readonly zones: ZonesService,
  ) {}

  async find(me: StaffMember, text: string) {
    const s = like(text);
    const zones = zonesSeen(me);
    const pages = pagesOf(me);
    const name = personAs('u');
    const hasPhone = text.replace(/\D/g, '').length >= 4;
    const here = `($2::text[] IS NULL OR p."zoneId" = ANY($2))`;
    const people = zones ? `(${this.zones.people(`(${TENANT_ZONES} || ${LANDLORD_ZONES_OF_USER})`, {}).replace(/\?/g, '$2')})` : '$2::text[] IS NULL';
    const [users, homes, bookings, payments] = await Promise.all([
      pages.includes('users') || pages.includes('landlords')
        ? this.ds.query(
            `SELECT u."id", ${name} AS "name", u."role"::text AS "role", u."email", u."image", (SELECT l."id" FROM "landlord" l WHERE l."userId" = u."id" LIMIT 1) AS "landlordId", (SELECT g."id" FROM "agent_profile" g WHERE g."userId" = u."id" AND g."kind"::text = 'tucasa' LIMIT 1) AS "agentId"
               FROM "user" u WHERE u."deletedAt" IS NULL AND u."role"::text IN ('tenant', 'landlord', 'agent') AND ${people} AND (${name} ILIKE $1 OR u."email" ILIKE $1 ${hasPhone ? `OR u."phoneNumber" ILIKE $1` : ''}) ORDER BY ${name} LIMIT ${FEW}`,
            [s, zones],
          )
        : [],
      pages.includes('properties')
        ? this.ds.query(
            `SELECT ${homeAs()} AS "home", ${personAs('u')} AS "landlord" FROM "property" p JOIN "landlord" l ON l."id" = p."landlordId" JOIN "user" u ON u."id" = l."userId"
              WHERE p."removedAt" IS NULL AND p."status"::text <> 'draft' AND ${here} AND (p."title" ILIKE $1 OR p."address" ILIKE $1 OR p."street" ILIKE $1 OR p."lga" ILIKE $1) ORDER BY p."updatedAt" DESC LIMIT ${FEW}`,
            [s, zones],
          )
        : [],
      this.ds.query(
        `SELECT b."id", b."bookingReference" AS "reference", ${name} AS "tenant", b."status"::text AS "status", ${homeAs()} AS "home" FROM "bookings" b JOIN "property" p ON p."id" = b."propertyId" JOIN "user" u ON u."id" = b."userId"
          WHERE ${here} AND (b."bookingReference" ILIKE $1 OR ${name} ILIKE $1) ORDER BY b."createdAt" DESC LIMIT ${FEW}`,
        [s, zones],
      ),
      pages.includes('payments')
        ? this.ds.query(
            `SELECT y."id", y."reference", y."amountKobo", ${name} AS "tenant", y."status"::text AS "status" FROM "payments" y JOIN "bookings" b ON b."id" = y."bookingId" JOIN "property" p ON p."id" = b."propertyId" JOIN "user" u ON u."id" = y."tenantId"
              WHERE ${here} AND (y."reference" ILIKE $1 OR y."paystackReference" ILIKE $1) ORDER BY y."createdAt" DESC LIMIT ${FEW}`,
            [s, zones],
          )
        : [],
    ]);
    return { people: users, homes: homes.map((h: any) => ({ ...h.home, landlord: h.landlord })), bookings, payments: payments.map((p: any) => ({ ...p, amountKobo: Number(p.amountKobo) })) };
  }
}
