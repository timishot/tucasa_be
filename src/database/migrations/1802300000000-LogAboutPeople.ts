import { MigrationInterface, QueryRunner } from 'typeorm';

/** The activity log says whose History each entry goes in, and the role of whoever did it. */
export class LogAboutPeople1802300000000 implements MigrationInterface {
  name = 'LogAboutPeople1802300000000';

  async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "staff_log" ADD "about" uuid[] NOT NULL DEFAULT '{}', ADD "staffRole" varchar(40)`);

    // Approvals for a new bank account were kept under the person's account, not their landlord or agent page.
    for (const [type, table] of [['landlord', 'landlord'], ['agent', 'agent_profile']]) {
      await q.query(`UPDATE "approvals" a SET "itemId" = x."id"::text FROM "${table}" x WHERE a."kind" = 'bank_account' AND a."itemType" = '${type}' AND a."itemId" = x."userId"::text`);
      await q.query(`UPDATE "staff_log" s SET "itemId" = x."id"::text FROM "${table}" x WHERE s."itemType" = '${type}' AND s."itemId" = x."userId"::text`);
    }

    // Who the entries so far are about, where what they were done to still says.
    const paid = `SELECT a."id", COALESCE(g."userId", l."userId") AS "who" FROM "payment_allocations" a LEFT JOIN "agent_profile" g ON g."id" = a."agentId"
      LEFT JOIN "landlord" l ON a."agentId" IS NULL AND l."id"::text = a."beneficiaryId"::text UNION ALL SELECT v."id", v."hostUserId" FROM "viewings" v WHERE v."hostUserId" IS NOT NULL`;
    const who: [string, string][] = [
      ['user', `SELECT "id", "id" AS "who" FROM "user"`],
      ['landlord', `SELECT "id", "userId" AS "who" FROM "landlord"`],
      ['agent', `SELECT "id", "userId" AS "who" FROM "agent_profile"`],
      ['bank_change', `SELECT "id", "userId" AS "who" FROM "bank_changes"`],
      ['allocation', paid],
      ['payout', paid],
      ['booking', `SELECT "id", "userId" AS "who" FROM "bookings"`],
      ['payment', `SELECT "id", "tenantId" AS "who" FROM "payments"`],
      ['refund', `SELECT r."id", b."userId" AS "who" FROM "refunds" r JOIN "bookings" b ON b."id" = r."bookingId"`],
      ['refund_case', `SELECT "id", "tenantId" AS "who" FROM "refund_cases"`],
      ['inspection', `SELECT "id", "tenantId" AS "who" FROM "viewings"`],
      ['missed', `SELECT "id", "hostUserId" AS "who" FROM "missed_visits"`],
      ['pause', `SELECT "id", "hostUserId" AS "who" FROM "visit_pauses"`],
      ['agent_request', `SELECT r."id", l."userId" AS "who" FROM "agent_request" r JOIN "landlord" l ON l."id" = r."landlordId"`],
      [
        'assignment',
        `SELECT s."id", l."userId" AS "who" FROM "agent_assignment" s JOIN "landlord" l ON l."id" = s."landlordId"
         UNION SELECT s."id", g."userId" FROM "agent_assignment" s JOIN "agent_profile" g ON g."id" = s."agentId"`,
      ],
      ['review', `SELECT r."id", w."tenantUserId" AS "who" FROM "review_reports" r JOIN "review" w ON w."id" = r."reviewId"`],
      ['help', `SELECT "id", "userId" AS "who" FROM "support_message"`],
      ['report', `SELECT "id", "senderId" AS "who" FROM "message_reports"`],
    ];
    for (const [type, sql] of who)
      await q.query(
        `UPDATE "staff_log" s SET "about" = x."about" FROM (SELECT "id"::text AS "id", array_agg(DISTINCT "who"::uuid) AS "about" FROM (${sql}) y WHERE "who" IS NOT NULL GROUP BY 1) x WHERE s."itemType" = $1 AND s."itemId" = x."id"`,
        [type],
      );
    await q.query(`CREATE INDEX "IDX_staff_log_about" ON "staff_log" USING gin ("about")`);
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP INDEX "IDX_staff_log_about"`);
    await q.query(`ALTER TABLE "staff_log" DROP COLUMN "about", DROP COLUMN "staffRole"`);
  }
}
