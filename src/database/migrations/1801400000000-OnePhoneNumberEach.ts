import { MigrationInterface, QueryRunner } from 'typeorm';

/** A phone number belongs to one account. */
export class OnePhoneNumberEach1801400000000 implements MigrationInterface {
  name = 'OnePhoneNumberEach1801400000000';

  async up(q: QueryRunner): Promise<void> {
    // Written one way, so "0803…" and "+234803…" can't both be saved.
    await q.query(`UPDATE "user" SET "phoneNumber" = NULLIF(regexp_replace("phoneNumber", '[^0-9+]', '', 'g'), '') WHERE "phoneNumber" ~ '[^0-9+]' OR "phoneNumber" = ''`);
    await q.query(`UPDATE "user" SET "phoneNumber" = '+234' || right("phoneNumber", 10) WHERE "phoneNumber" ~ '^(0|234)[0-9]{10}$'`);
    // Where accounts share a number, the one that checked it keeps it, or else the oldest. The others add theirs again.
    await q.query(`UPDATE "user" u SET "phoneNumber" = NULL, "phoneNumberVerified" = false
      FROM (SELECT "id", row_number() OVER (PARTITION BY "phoneNumber" ORDER BY "phoneNumberVerified" DESC, "createdAt", "id") AS "n" FROM "user" WHERE "phoneNumber" IS NOT NULL) d
      WHERE d."id" = u."id" AND d."n" > 1`);
    await q.query(`CREATE UNIQUE INDEX "UQ_user_phoneNumber" ON "user" ("phoneNumber")`);
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP INDEX "UQ_user_phoneNumber"`);
  }
}
