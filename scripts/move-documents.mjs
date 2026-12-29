/**
 * Moves documents sent before they were private (with a request, or an agent's application) into the
 * private store, then deletes the old copy. Only says what it would do, unless you add --move:
 *
 *   docker exec tucasa_prod-prod-api-1 node scripts/move-documents.mjs
 *   docker exec tucasa_prod-prod-api-1 node scripts/move-documents.mjs --move
 *
 * Safe to run again: it carries on with whatever is left. It prints counts, never names or addresses.
 */
import { randomUUID } from 'node:crypto';
import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import pg from 'pg';

const move = process.argv.includes('--move');
const env = process.env;
const Bucket = env.MINIO_BUCKET_NAME;
const Private = env.MINIO_PRIVATE_BUCKET_NAME || `${Bucket}-private`;
if (!Bucket || Private === Bucket) throw new Error('The public and private stores must be set, and be different.');
const store = new S3Client({
  region: env.MINIO_REGION,
  endpoint: env.MINIO_INTERNAL_ENDPOINT || env.MINIO_ENDPOINT,
  credentials: { accessKeyId: env.MINIO_ACCESS_KEY, secretAccessKey: env.MINIO_SECRET_KEY },
  forcePathStyle: true,
});
const db = new pg.Client({ host: env.POSTGRESQL_HOST, port: +env.POSTGRESQL_PORT, user: env.POSTGRESQL_USERNAME, password: env.POSTGRESQL_PASSWORD, database: env.POSTGRESQL_DATABASE });

const base = `${env.MINIO_ENDPOINT}/${Bucket}/`;
const keyOf = (url) => (url?.startsWith(base) && /^[\w-]+$/.test(url.slice(base.length)) ? url.slice(base.length) : null);

/** The same first bytes the server looks at (src/common/utils/file-type.ts). */
const kindOf = (d) => {
  if (d.length > 3 && d[0] === 0xff && d[1] === 0xd8 && d[2] === 0xff) return ['image/jpeg', 'jpg'];
  if (d.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return ['image/png', 'png'];
  if (d.subarray(0, 4).toString('latin1') === 'RIFF' && d.subarray(8, 12).toString('latin1') === 'WEBP') return ['image/webp', 'webp'];
  if (d.subarray(0, 5).toString('latin1') === '%PDF-') return ['application/pdf', 'pdf'];
  return null;
};

await db.connect();
const { rows } = await db.query(
  `SELECT b."userId", d->>'url' AS url FROM bookings b, json_array_elements(CASE WHEN json_typeof(b.documents) = 'array' THEN b.documents ELSE '[]'::json END) d
   UNION SELECT "userId", "idDocumentUrl" FROM agent_profile WHERE "idDocumentUrl" IS NOT NULL`,
);
const old = rows.filter((r) => !r.url?.startsWith('private:'));
const count = { moved: 0, missing: 0, notDocument: 0, notOurs: old.filter((r) => !keyOf(r.url)).length, deleted: 0, stillUsed: 0, failed: 0 };
const cleared = new Set();

for (const { userId, url } of old) {
  const key = keyOf(url);
  if (!key) continue;
  try {
    const file = await store.send(new GetObjectCommand({ Bucket, Key: key })).catch((e) => {
      if (e?.$metadata?.httpStatusCode === 404) return null;
      throw e;
    });
    if (!file) { count.missing++; continue; }
    const body = Buffer.from(await file.Body.transformToByteArray());
    const kind = kindOf(body);
    if (!kind) { count.notDocument++; continue; }
    if (move) {
      const kept = `documents/${userId}/${randomUUID()}.${kind[1]}`;
      await store.send(new PutObjectCommand({ Bucket: Private, Key: kept, Body: body, ContentType: kind[0] }));
      await db.query('BEGIN');
      try {
        const { rows: found } = await db.query(`SELECT id, documents FROM bookings WHERE "userId" = $1 AND json_typeof(documents) = 'array' FOR UPDATE`, [userId]);
        for (const b of found) {
          if (!b.documents.some((d) => d.url === url)) continue;
          const documents = b.documents.map((d) => (d.url === url ? { ...d, url: `private:${kept}` } : d));
          await db.query('UPDATE bookings SET documents = $2 WHERE id = $1', [b.id, JSON.stringify(documents)]);
        }
        await db.query(`UPDATE agent_profile SET "idDocumentUrl" = $3 WHERE "userId" = $1 AND "idDocumentUrl" = $2`, [userId, url, `private:${kept}`]);
        await db.query('COMMIT');
      } catch (e) {
        await db.query('ROLLBACK');
        await store.send(new DeleteObjectCommand({ Bucket: Private, Key: kept }));
        throw e;
      }
    }
    count.moved++;
    cleared.add(key);
  } catch (e) {
    count.failed++;
    console.error(`One file wasn't moved: ${e.message}`);
  }
}

/** Whether anything saved still points at a file, like a home's photo that was also sent as a document. */
const { rows: columns } = await db.query(
  `SELECT quote_ident(c.table_name) AS t, quote_ident(c.column_name) AS c FROM information_schema.columns c JOIN information_schema.tables i USING (table_schema, table_name)
    WHERE c.table_schema = 'public' AND i.table_type = 'BASE TABLE' AND (c.data_type IN ('text', 'character varying', 'json', 'jsonb', 'ARRAY'))`,
);
const used = async (key) => {
  for (const { t, c } of columns) {
    // Before moving, the documents themselves still point at it.
    if (!move && ((t === 'bookings' && c === 'documents') || (t === 'agent_profile' && c === '"idDocumentUrl"'))) continue;
    if ((await db.query(`SELECT 1 FROM ${t} WHERE ${c}::text LIKE $1 LIMIT 1`, [`%${key.replace(/[_\\%]/g, '\\$&')}%`])).rowCount) return true;
  }
  return false;
};
for (const key of cleared) {
  try {
    if (await used(key)) { count.stillUsed++; continue; }
    if (move) await store.send(new DeleteObjectCommand({ Bucket, Key: key }));
    count.deleted++;
  } catch (e) {
    count.failed++;
    console.error(`One old copy wasn't deleted: ${e.message}`);
  }
}
await db.end();

const did = move ? '' : 'would be ';
console.log(`${count.moved} ${did}moved to the private store`);
console.log(`${count.deleted} old public copies ${did}deleted`);
if (count.stillUsed) console.log(`${count.stillUsed} public copies kept, because something else on the site uses the same file`);
if (count.missing) console.log(`${count.missing} skipped: the file is no longer there`);
if (count.notDocument) console.log(`${count.notDocument} skipped: not a photo or PDF`);
if (count.notOurs) console.log(`${count.notOurs} skipped: the address isn't in our store`);
if (count.failed) console.log(`${count.failed} failed. Run it again to retry.`);
if (!move) console.log('Nothing was changed. Add --move to do it.');
process.exit(count.failed ? 1 : 0);
