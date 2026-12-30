import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { homeName } from '@/modules/notifications/notification-words';
import type { StaffItem } from './staff-can';

export interface KnownItem {
  name: string;
  /** Empty when it isn't tied to a place. */
  zoneIds: string[];
  /** For a part of a home, such as its costs: logged on the home itself, so it's in the home's History. */
  homeId?: string;
  /** "Parking fee" */
  part?: string;
}

export const PERSON = `COALESCE(NULLIF(TRIM(CONCAT(u."firstName", ' ', u."lastName")), ''), u."name", u."email")`;
const HOME = `p."title", p."listingType", p."lga"`;
/** The zones of the homes someone rents, asked for or wanted to see. */
export const TENANT_ZONES = `ARRAY(SELECT DISTINCT p."zoneId" FROM "property" p WHERE p."zoneId" IS NOT NULL AND (
  EXISTS (SELECT 1 FROM "bookings" b WHERE b."propertyId" = p."id" AND b."userId" = u."id") OR
  EXISTS (SELECT 1 FROM "viewings" v WHERE v."propertyId" = p."id" AND v."tenantId" = u."id")))`;
export const LANDLORD_ZONES = `ARRAY(SELECT DISTINCT p."zoneId" FROM "property" p WHERE p."landlordId" = l."id" AND p."zoneId" IS NOT NULL)`;

export const LANDLORD_ZONES_OF_USER = `COALESCE((SELECT ${LANDLORD_ZONES} FROM "landlord" l WHERE l."userId" = u."id" LIMIT 1), '{}')`;
/** Where an agent looks after homes. None yet: any staff may act. */
const AGENT_ZONES = `ARRAY(SELECT DISTINCT p."zoneId" FROM "property" p JOIN "agent_assignment" s ON s."landlordId" = p."landlordId" AND s."status" = 'active' AND (s."propertyIds" IS NULL OR p."id" = ANY(s."propertyIds"))
  WHERE s."agentId" = g."id" AND p."removedAt" IS NULL AND p."status"::text <> 'draft' AND p."zoneId" IS NOT NULL)`;
/** The homes an agent looks after, by the agent's own account. */
export const AGENT_ZONES_OF_USER = `COALESCE((SELECT ${AGENT_ZONES} FROM "agent_profile" g WHERE g."userId" = u."id" LIMIT 1), '{}')`;
/** Everywhere someone who has homes, or looks after them, has one. */
const HOST_ZONES = `${LANDLORD_ZONES_OF_USER} || ${AGENT_ZONES_OF_USER}`;
/** Everywhere a person rents, owns or looks after a home. */
export const PERSON_ZONES = `(${TENANT_ZONES} || ${HOST_ZONES})`;
const ZONE = `ARRAY_REMOVE(ARRAY[p."zoneId"], NULL) AS zones`;

const FIND: Partial<Record<StaffItem, string>> = {
  home: `SELECT ${HOME}, ${ZONE} FROM "property" p WHERE p."id" = $1`,
  home_costs: `SELECT ${HOME}, p."id" AS "homeId", ${ZONE} FROM "rental_conditions" c JOIN "property" p ON p."id" = c."propertyId" WHERE c."id" = $1`,
  home_fee: `SELECT ${HOME}, p."id" AS "homeId", f."name" AS part, ${ZONE} FROM "custom_fee" f JOIN "rental_conditions" c ON c."id" = f."rentalConditionId" JOIN "property" p ON p."id" = c."propertyId" WHERE f."id" = $1`,
  booking: `SELECT b."bookingReference" AS name, ${ZONE} FROM "bookings" b JOIN "property" p ON p."id" = b."propertyId" WHERE b."id" = $1`,
  payment: `SELECT y."reference" AS name, ${ZONE} FROM "payments" y JOIN "bookings" b ON b."id" = y."bookingId" JOIN "property" p ON p."id" = b."propertyId" WHERE y."id" = $1`,
  refund: `SELECT r."reference" AS name, ${ZONE} FROM "refunds" r JOIN "bookings" b ON b."id" = r."bookingId" JOIN "property" p ON p."id" = b."propertyId" WHERE r."id" = $1`,
  refund_case: `SELECT c."reference" AS name, ${ZONE} FROM "refund_cases" c JOIN "bookings" b ON b."id" = c."bookingId" JOIN "property" p ON p."id" = b."propertyId" WHERE c."id" = $1`,
  bank_change: `SELECT ${PERSON} AS name, ${HOST_ZONES} AS zones FROM "bank_changes" c JOIN "user" u ON u."id" = c."userId" WHERE c."id" = $1`,
  allocation: `SELECT b."bookingReference" AS name, ${ZONE} FROM "payment_allocations" a JOIN "bookings" b ON b."id" = a."bookingId" JOIN "property" p ON p."id" = b."propertyId" WHERE a."id" = $1`,
  user: `SELECT ${PERSON} AS name, ${PERSON_ZONES} AS zones FROM "user" u WHERE u."id" = $1`,
  landlord: `SELECT ${PERSON} AS name, ${LANDLORD_ZONES} AS zones FROM "landlord" l JOIN "user" u ON u."id" = l."userId" WHERE l."id" = $1`,
  agent: `SELECT ${PERSON} AS name, ${AGENT_ZONES} AS zones FROM "agent_profile" g JOIN "user" u ON u."id" = g."userId" WHERE g."id" = $1`,
  flag: `SELECT ${HOME}, ${ZONE} FROM "property_flags" f JOIN "property" p ON p."id" = f."propertyId" WHERE f."id" = $1`,
  agent_request: `SELECT ${PERSON} AS name, ${LANDLORD_ZONES} AS zones FROM "agent_request" r JOIN "landlord" l ON l."id" = r."landlordId" JOIN "user" u ON u."id" = l."userId" WHERE r."id" = $1`,
  assignment: `SELECT ${PERSON} AS name, ${LANDLORD_ZONES} AS zones FROM "agent_assignment" r JOIN "landlord" l ON l."id" = r."landlordId" JOIN "user" u ON u."id" = l."userId" WHERE r."id" = $1`,
  code: `SELECT c."code" AS name, '{}'::text[] AS zones FROM "agent_code" c WHERE c."id" = $1`,
  payout: `SELECT o."reference" AS name, '{}'::text[] AS zones FROM "payouts" o WHERE o."id" = $1`,
  charge_report: `SELECT ${HOME}, ${ZONE} FROM "charge_reports" r JOIN "property" p ON p."id" = r."propertyId" WHERE r."id" = $1`,
  inspection: `SELECT ${HOME}, ${ZONE} FROM "viewings" v JOIN "property" p ON p."id" = v."propertyId" WHERE v."id" = $1`,
  missed: `SELECT ${HOME}, ${ZONE} FROM "missed_visits" m JOIN "viewings" v ON v."id" = m."viewingId" JOIN "property" p ON p."id" = v."propertyId" WHERE m."id" = $1`,
  pause: `SELECT ${PERSON} AS name, ${HOST_ZONES} AS zones FROM "visit_pauses" a JOIN "user" u ON u."id" = a."hostUserId" WHERE a."id" = $1`,
  repair: `SELECT ${HOME}, ${ZONE} FROM "repairs" r JOIN "property" p ON p."id" = r."propertyId" WHERE r."id" = $1`,
  review: `SELECT ${HOME}, ${ZONE} FROM "review_reports" r JOIN "review" w ON w."id" = r."reviewId" JOIN "property" p ON p."id" = w."propertyId" WHERE r."id" = $1`,
  living: `SELECT ${HOME}, ${ZONE} FROM "living_mismatches" m JOIN "property" p ON p."id" = m."propertyId" WHERE m."id" = $1`,
  staff: `SELECT ${PERSON} AS name, '{}'::text[] AS zones FROM "user" u WHERE u."id" = $1`,
  area: `SELECT a."name", '{}'::text[] AS zones FROM "open_areas" a WHERE a."id" = $1`,
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Ids are taken only in their usual form, so everything that checks one reads it the same way. */
export const looksUpById = (item: StaffItem) => !!FIND[item] && item !== 'area';
export const isId = (id: unknown): id is string => typeof id === 'string' && UUID.test(id);

/** What a thing is called and which zones it's in, for the activity log and zone checks. */
@Injectable()
export class StaffItemsService {
  constructor(private readonly ds: DataSource) {}

  async find(item: StaffItem, id: string | null | undefined): Promise<KnownItem | null> {
    const sql = FIND[item];
    if (!sql || !id || (looksUpById(item) && !isId(id))) return null;
    const [row] = await this.ds.query(sql, [id]);
    if (!row) return null;
    return { name: row.name ?? homeName(row), zoneIds: row.zones ?? [], homeId: row.homeId, part: row.part };
  }
}
