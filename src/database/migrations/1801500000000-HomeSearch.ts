import { MigrationInterface, QueryRunner } from 'typeorm';

/** Finds homes by the words in their address without reading every home. */
export class HomeSearch1801500000000 implements MigrationInterface {
  name = 'HomeSearch1801500000000';

  async up(q: QueryRunner): Promise<void> {
    await q.query(`CREATE EXTENSION IF NOT EXISTS "pg_trgm"`);
    // Exactly homeWords() in modules/search/place-words.ts. A new one there needs a new index.
    await q.query(
      `CREATE INDEX "IDX_property_words" ON "property" USING gin ((' ' || regexp_replace(regexp_replace(normalize(lower(COALESCE("title", '') || ' ' || COALESCE("address", '') || ' ' || COALESCE("street", '') || ' ' || COALESCE("lga", '') || ' ' || COALESCE("state", '') || ' ' || COALESCE(jsonb_path_query_array("nearby", '$[*].name')::text, '')), NFD), '[\\u0300-\\u036f''\\u2019]+', '', 'g'), '[^a-z0-9]+', ' ', 'g')) gin_trgm_ops)`,
    );
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP INDEX "IDX_property_words"`);
  }
}
