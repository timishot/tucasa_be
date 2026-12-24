import { MigrationInterface, QueryRunner } from 'typeorm';

/** A sample to build with. A lawyer has to write the real text, which a Super admin then publishes as version 2. */
const FIRST_WORDING = {
  home: 'The landlord lets the home named in the booking to the tenant to live in.',
  dates: 'The tenancy runs for the dates in the booking.',
  money: "The rent and the landlord's fees are paid through TuCasa before the tenant moves in.",
  caution: 'If the home has a caution fee, TuCasa holds it and returns it when the tenant leaves, minus any agreed cost of damage.',
  repairs: 'The tenant reports repairs on TuCasa. The landlord fixes the building, water, power and locks. The tenant pays for damage they cause.',
  rules: "The home's house rules are part of this agreement.",
  visits: 'The landlord asks before visiting, except in an emergency.',
  leaving: 'Either side can choose not to renew. A renewal adds a dated page with the new dates and rent.',
  cancelling: 'The tenant can cancel within 48 hours of paying. Everything is refunded except the TuCasa service fee.',
};

/** One agreement for every booking: its wording, which landlords agreed to it, and the filled-in copy for each stay. */
export class Agreements1798900000000 implements MigrationInterface {
  name = 'Agreements1798900000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE TABLE IF NOT EXISTS "agreement_versions" (
        "number" integer PRIMARY KEY,
        "wording" jsonb NOT NULL,
        "changes" character varying(2000),
        "publishedAt" timestamptz NOT NULL,
        "publishedById" uuid REFERENCES "user"("id") ON DELETE SET NULL,
        "lawyerCheckedAt" timestamptz
      )`);
    await q.query(`INSERT INTO "agreement_versions" ("number", "wording", "publishedAt") VALUES (1, $1, now()) ON CONFLICT DO NOTHING`, [JSON.stringify(FIRST_WORDING)]);
    await q.query(`
      CREATE TABLE IF NOT EXISTS "agreement_acceptances" (
        "id" uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
        "landlordId" uuid NOT NULL REFERENCES "landlord"("id") ON DELETE CASCADE,
        "version" integer NOT NULL REFERENCES "agreement_versions"("number"),
        "agreedAt" timestamptz NOT NULL,
        CONSTRAINT "UQ_agreement_acceptances" UNIQUE ("landlordId", "version")
      )`);
    await q.query(`
      CREATE TABLE IF NOT EXISTS "agreement_asks" (
        "id" uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
        "landlordId" uuid NOT NULL REFERENCES "landlord"("id") ON DELETE CASCADE,
        "agentUserId" uuid NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
        "version" integer NOT NULL REFERENCES "agreement_versions"("number"),
        "askedAt" timestamptz NOT NULL,
        "remindedAt" timestamptz,
        CONSTRAINT "UQ_agreement_asks" UNIQUE ("landlordId", "agentUserId", "version")
      )`);
    await q.query(`
      CREATE TABLE IF NOT EXISTS "agreements" (
        "id" uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
        "bookingId" uuid NOT NULL REFERENCES "bookings"("id") ON DELETE CASCADE,
        "version" integer NOT NULL REFERENCES "agreement_versions"("number"),
        "terms" jsonb NOT NULL,
        "landlordAgreedAt" timestamptz NOT NULL,
        "tenantAgreedAt" timestamptz,
        "inForceAt" timestamptz,
        "createdAt" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "UQ_agreements_booking" UNIQUE ("bookingId")
      )`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP TABLE IF EXISTS "agreements"`);
    await q.query(`DROP TABLE IF EXISTS "agreement_asks"`);
    await q.query(`DROP TABLE IF EXISTS "agreement_acceptances"`);
    await q.query(`DROP TABLE IF EXISTS "agreement_versions"`);
  }
}
