import { MigrationInterface, QueryRunner } from 'typeorm';

const words = `concat_ws(' ', p."address", p."street", p."lga")`;

/** Staff roles, the zones they cover, the areas TuCasa is open in, and TuCasa's own visits to new homes. */
export class StaffAndSiteVisits1799600000000 implements MigrationInterface {
  name = 'StaffAndSiteVisits1799600000000';

  async up(q: QueryRunner): Promise<void> {
    await q.query(`CREATE TABLE IF NOT EXISTS "zones" (
      "id" varchar(60) PRIMARY KEY, "name" varchar(80) NOT NULL, "city" varchar(60) NOT NULL, "state" varchar(60) NOT NULL,
      "places" text[] NOT NULL DEFAULT '{}', "restOfState" boolean NOT NULL DEFAULT false, "position" int NOT NULL DEFAULT 0)`);
    await q.query(`INSERT INTO "zones" ("id","name","city","state","places","restOfState","position") VALUES
      ('lagos-mainland','Lagos, Mainland','Lagos','Lagos','{Yaba,Onike,Akoka,Surulere,Ikeja,Gbagada}',true,1),
      ('lagos-island','Lagos, Island','Lagos','Lagos','{Lekki,Ikoyi,"Victoria Island",Ajah,"Eti-Osa","Eti Osa","Lagos Island","Ibeju",Epe}',false,2),
      ('akure','Akure','Akure','Ondo','{Akure}',true,3),
      ('osun','Osun','Osun','Osun','{Osogbo,"Ile-Ife","Ile Ife",Ife}',true,4),
      ('ogbomosho','Ogbomosho','Ogbomosho','Oyo','{Ogbomosho,Ogbomoso}',false,5)
      ON CONFLICT DO NOTHING`);

    await q.query(`CREATE TABLE IF NOT EXISTS "open_areas" (
      "id" varchar(60) PRIMARY KEY, "name" varchar(80) NOT NULL, "state" varchar(60) NOT NULL, "places" text[] NOT NULL DEFAULT '{}',
      "wholeState" boolean NOT NULL DEFAULT false, "paused" boolean NOT NULL DEFAULT false,
      "maxInspectionFee" int NOT NULL DEFAULT 5000, "openedAt" timestamptz NOT NULL DEFAULT now())`);
    await q.query(`INSERT INTO "open_areas" ("id","name","state","places","wholeState") VALUES
      ('lagos','Lagos','Lagos','{Yaba,Akoka,Surulere,Ikeja,Lekki}',true),
      ('akure','Akure','Ondo','{"FUTA South Gate",Oba-Ile,Alagbaka}',false),
      ('ogbomosho','Ogbomosho','Oyo','{Ogbomoso,"Under G",LAUTECH}',false),
      ('ile-ife','Ile-Ife','Osun','{"Ile Ife",Ife,OAU}',false),
      ('osogbo','Osogbo','Osun','{UNIOSUN}',false)
      ON CONFLICT DO NOTHING`);

    await q.query(`CREATE TABLE IF NOT EXISTS "staff_members" (
      "userId" uuid PRIMARY KEY REFERENCES "user"("id") ON DELETE CASCADE,
      "role" varchar(20) NOT NULL, "zoneIds" text[] NOT NULL DEFAULT '{}',
      "cityLead" boolean NOT NULL DEFAULT false, "headOfOps" boolean NOT NULL DEFAULT false,
      "phone" varchar(20), "weeklyTimes" jsonb NOT NULL DEFAULT '{}', "calendarToken" varchar(64) UNIQUE,
      "active" boolean NOT NULL DEFAULT true, "lastActiveAt" timestamptz, "createdAt" timestamptz NOT NULL DEFAULT now())`);
    // Everyone who's an admin today can already do everything, so they stay able to.
    await q.query(`INSERT INTO "staff_members" ("userId","role") SELECT "id",'super_admin' FROM "user" WHERE "role"='admin' ON CONFLICT DO NOTHING`);

    await q.query(`CREATE TABLE IF NOT EXISTS "staff_days_off" (
      "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(), "day" date NOT NULL,
      "userId" uuid REFERENCES "staff_members"("userId") ON DELETE CASCADE, "zoneId" varchar(60) REFERENCES "zones"("id") ON DELETE CASCADE)`);
    await q.query(`CREATE UNIQUE INDEX IF NOT EXISTS "UQ_staff_days_off" ON "staff_days_off" ("day", COALESCE("userId"::text,''), COALESCE("zoneId",''))`);

    await q.query(`CREATE TABLE IF NOT EXISTS "staff_log" (
      "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(), "staffId" uuid REFERENCES "user"("id") ON DELETE SET NULL,
      "staffName" varchar(160) NOT NULL, "did" text NOT NULL, "itemType" varchar(20) NOT NULL, "itemId" varchar(64), "item" varchar(200),
      "why" text, "zoneId" varchar(60), "createdAt" timestamptz NOT NULL DEFAULT now())`);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_staff_log_item" ON "staff_log" ("itemType","itemId")`);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_staff_log_staff" ON "staff_log" ("staffId","createdAt")`);

    for (const c of [
      `"zoneId" varchar(60)`,
      `"sentAt" timestamptz`,
      `"changesAsked" text`,
      `"changesAskedAt" timestamptz`,
      `"changesNeedVisit" boolean NOT NULL DEFAULT false`,
      `"turnedDownFor" varchar(30)`,
      `"visitNudges" int NOT NULL DEFAULT 0`,
      `"removedAt" timestamptz`,
    ])
      await q.query(`ALTER TABLE "property" ADD COLUMN IF NOT EXISTS ${c}`);
    await q.query(`UPDATE "property" p SET "zoneId" = (
      SELECT z."id" FROM "zones" z
       WHERE lower(p."state") LIKE lower(z."state") || '%'
         AND (z."restOfState" OR EXISTS (SELECT 1 FROM unnest(z."places") x WHERE ${words} ~* ('\\m' || x || '\\M')))
       ORDER BY EXISTS (SELECT 1 FROM unnest(z."places") x WHERE ${words} ~* ('\\m' || x || '\\M')) DESC, z."restOfState" DESC, z."position" LIMIT 1)`);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_property_zone" ON "property" ("zoneId","status")`);

    await q.query(`CREATE TABLE IF NOT EXISTS "site_visits" (
      "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      "propertyId" uuid NOT NULL REFERENCES "property"("id") ON DELETE CASCADE,
      "zoneId" varchar(60) NOT NULL, "status" varchar(20) NOT NULL, "kind" varchar(10) NOT NULL DEFAULT 'check',
      "startsAt" timestamptz, "minutes" int NOT NULL DEFAULT 30,
      "staffId" uuid REFERENCES "user"("id") ON DELETE SET NULL, "staffSince" timestamptz, "wasStaffId" uuid,
      "gotItAt" timestamptz, "nudgedAt" timestamptz, "toMoveSince" timestamptz,
      "bookedById" uuid NOT NULL, "shownBy" varchar(10) NOT NULL, "showerName" varchar(120), "showerPhone" varchar(20),
      "suggestedDay" date, "suggestedPart" varchar(10), "note" text,
      "code" varchar(4), "onTheWayAt" timestamptz, "startedAt" timestamptz, "endedAt" timestamptz,
      "cancelReason" varchar(20), "missedReason" varchar(20), "missedCalled" varchar(20), "result" text, "checks" jsonb, "photos" jsonb,
      "seenLat" double precision, "seenLng" double precision,
      "dayBeforeToldAt" timestamptz, "hourBeforeToldAt" timestamptz, "createdAt" timestamptz NOT NULL DEFAULT now())`);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_site_visits_property" ON "site_visits" ("propertyId","createdAt")`);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_site_visits_staff" ON "site_visits" ("staffId","startsAt")`);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_site_visits_status" ON "site_visits" ("status","startsAt")`);
    await q.query(`CREATE UNIQUE INDEX IF NOT EXISTS "UQ_site_visits_open" ON "site_visits" ("propertyId") WHERE "status" IN ('suggested','booked','on_the_way','started')`);
    await q.query(`CREATE UNIQUE INDEX IF NOT EXISTS "UQ_site_visits_staff_time" ON "site_visits" ("staffId","startsAt") WHERE "status" IN ('booked','on_the_way','started')`);
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP TABLE IF EXISTS "site_visits"`);
    await q.query(`DROP INDEX IF EXISTS "IDX_property_zone"`);
    for (const c of ['zoneId', 'sentAt', 'changesAsked', 'changesAskedAt', 'changesNeedVisit', 'turnedDownFor', 'visitNudges', 'removedAt'])
      await q.query(`ALTER TABLE "property" DROP COLUMN IF EXISTS "${c}"`);
    for (const t of ['staff_log', 'staff_days_off', 'staff_members', 'open_areas', 'zones']) await q.query(`DROP TABLE IF EXISTS "${t}"`);
  }
}
