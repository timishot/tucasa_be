import { MigrationInterface, QueryRunner } from 'typeorm';

/** Wrong passwords, counted for each email, so guessing means waiting. */
export class LoginTries1801700000000 implements MigrationInterface {
  name = 'LoginTries1801700000000';

  async up(q: QueryRunner): Promise<void> {
    await q.query(`CREATE TABLE "login_tries" (
      "email" character varying(64) NOT NULL,
      "place" character varying(64) NOT NULL,
      "tries" integer NOT NULL,
      "startedAt" TIMESTAMP WITH TIME ZONE NOT NULL,
      "waitUntil" TIMESTAMP WITH TIME ZONE,
      CONSTRAINT "PK_login_tries" PRIMARY KEY ("email", "place"))`);
    await q.query(`CREATE INDEX "IDX_login_tries_startedAt" ON "login_tries" ("startedAt")`);
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP TABLE "login_tries"`);
  }
}
