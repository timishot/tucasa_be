// modules/staff/log-people.ts: whose History a log entry goes in, worked out from what it was done to.
import type { LogEntry } from './staff.service';

const HOST = (id: string) => `SELECT l."userId" FROM "landlord" l WHERE l."id" = ${id}`;
/** Work on a home isn't here: it stays in the home's own History. */
const WHO: Partial<Record<LogEntry['itemType'], string>> = {
  user: `SELECT u."id" AS "userId" FROM "user" u WHERE u."id" = $1`,
  landlord: HOST('$1'),
  agent: `SELECT "userId" FROM "agent_profile" WHERE "id" = $1`,
  bank_change: `SELECT "userId" FROM "bank_changes" WHERE "id" = $1`,
  // Money going out is about who gets it.
  allocation: `SELECT COALESCE(g."userId", l."userId") AS "userId" FROM "payment_allocations" a LEFT JOIN "agent_profile" g ON g."id" = a."agentId"
    LEFT JOIN "landlord" l ON a."agentId" IS NULL AND l."id"::text = a."beneficiaryId"::text WHERE a."id" = $1`,
  // Money coming in, or going back, is about the tenant.
  booking: `SELECT "userId" FROM "bookings" WHERE "id" = $1`,
  payment: `SELECT "tenantId" AS "userId" FROM "payments" WHERE "id" = $1`,
  refund: `SELECT b."userId" FROM "refunds" r JOIN "bookings" b ON b."id" = r."bookingId" WHERE r."id" = $1`,
  refund_case: `SELECT "tenantId" AS "userId" FROM "refund_cases" WHERE "id" = $1`,
  inspection: `SELECT "tenantId" AS "userId" FROM "viewings" WHERE "id" = $1`,
  missed: `SELECT "hostUserId" AS "userId" FROM "missed_visits" WHERE "id" = $1`,
  pause: `SELECT "hostUserId" AS "userId" FROM "visit_pauses" WHERE "id" = $1`,
  agent_request: HOST('(SELECT "landlordId" FROM "agent_request" WHERE "id" = $1)'),
  // The landlord, and the agent who worked for them.
  assignment: `${HOST('(SELECT "landlordId" FROM "agent_assignment" WHERE "id" = $1)')}
    UNION SELECT g."userId" FROM "agent_assignment" s JOIN "agent_profile" g ON g."id" = s."agentId" WHERE s."id" = $1`,
  review: `SELECT w."tenantUserId" AS "userId" FROM "review_reports" r JOIN "review" w ON w."id" = r."reviewId" WHERE r."id" = $1`,
  help: `SELECT "userId" FROM "support_message" WHERE "id" = $1`,
  report: `SELECT "senderId" AS "userId" FROM "message_reports" WHERE "id" = $1`,
};

export const whoSql = (type: LogEntry['itemType']): string | undefined => WHO[type];

/** Everyone who can open the person's page may see these, whichever zone they were done in. */
export const ABOUT_THEM = ['user', 'landlord', 'agent'];
/** What someone wrote to us, or was reported for, is only for staff who answer or suspend people. */
export const PRIVATE = ['help', 'report'];
