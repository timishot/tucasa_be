/**
 * Adds the sample people and homes to your own computer's database, or takes them out.
 *
 *   docker exec tu_casa_be-api-1 node scripts/samples/samples.mjs add
 *   docker exec tu_casa_be-api-1 node scripts/samples/samples.mjs remove
 *
 * It only runs against a local database. Running "add" again refreshes the same accounts.
 */
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import pg from 'pg';
import { hashPassword } from 'better-auth/crypto';
import { S3Client, PutObjectCommand, DeleteObjectCommand, ListObjectsV2Command } from '@aws-sdk/client-s3';
import { homes, layouts, people } from './homes.mjs';

const env = process.env;
if (env.NODE_ENV === 'production' || !['postgres', 'localhost', '127.0.0.1'].includes(env.POSTGRESQL_HOST) || !/\.local(host)?(:|\/|$)/.test(new URL(env.MINIO_ENDPOINT).host))
  throw new Error('These samples are for a local computer only.');

const [action, folder = path.join(import.meta.dirname, 'pictures')] = process.argv.slice(2);
if (!['add', 'remove'].includes(action)) throw new Error('Use: add, or remove');
if (action === 'add' && !fs.existsSync(folder)) throw new Error(`There are no pictures in ${folder}. They aren't in git, so copy them there first.`);

const id = (kind, n) => `5a3b1e00-0001-4000-8000-${String(kind).padStart(4, '0')}${String(n).padStart(8, '0')}`;
const user = (n) => id(1, n), landlord = (n) => id(2, n), home = (n) => id(3, n), agentId = id(4, 4), terms = (n) => id(5, n);
const PREFIX = 'samples/';
const s3 = new S3Client({ region: env.MINIO_REGION, endpoint: env.MINIO_INTERNAL_ENDPOINT || 'http://minio:9000', forcePathStyle: true, credentials: { accessKeyId: env.MINIO_ACCESS_KEY, secretAccessKey: env.MINIO_SECRET_KEY } });
const Bucket = env.MINIO_BUCKET_NAME;
const TYPES = { '.jpg': 'image/jpeg', '.png': 'image/png', '.mp4': 'video/mp4' };

async function upload(file, key) {
  await s3.send(new PutObjectCommand({ Bucket, Key: PREFIX + key, Body: fs.readFileSync(file), ContentType: TYPES[path.extname(file)] }));
  return `${env.MINIO_ENDPOINT}/${Bucket}/${PREFIX}${key}`;
}

const db = new pg.Client({ host: env.POSTGRESQL_HOST, port: +env.POSTGRESQL_PORT, user: env.POSTGRESQL_USERNAME, password: env.POSTGRESQL_PASSWORD, database: env.POSTGRESQL_DATABASE });
await db.connect();

/** Adds a row, or updates it when it is already there. */
async function put(table, row, key = 'id') {
  const cols = Object.keys(row), q = (c) => `"${c}"`;
  await db.query(
    `INSERT INTO "${table}" (${cols.map(q)}) VALUES (${cols.map((_, i) => `$${i + 1}`)}) ON CONFLICT ("${key}") DO UPDATE SET ${cols.map((c) => `${q(c)} = EXCLUDED.${q(c)}`)}`,
    cols.map((c) => row[c]),
  );
}
const json = JSON.stringify;

async function add() {
  const media = {};
  for (const h of homes) {
    const dir = path.join(folder, String(h.n)), files = fs.readdirSync(dir);
    const photos = files.filter((f) => /^photo-\d+\.jpg$/.test(f)).sort((a, b) => parseInt(a.slice(6)) - parseInt(b.slice(6)));
    if (photos.length < 5) throw new Error(`Home ${h.n} has ${photos.length} photos; it needs 5.`);
    const send = (f) => upload(path.join(dir, f), `${h.n}/${f}`);
    media[h.n] = {
      photos: await Promise.all(photos.map(send)),
      tour: await Promise.all(layouts[h.layout].tour.map(async (room) => ({ url: await send(`360-${room.toLowerCase().replaceAll(' ', '-')}.jpg`), room }))),
      plan: await send('floor-plan.png'),
      video: await send('video-tour.mp4'),
    };
  }

  const now = new Date();
  // Kept out of git. A new one is made if the file isn't there.
  const passwordFile = path.join(import.meta.dirname, 'password.txt');
  if (!fs.existsSync(passwordFile)) fs.writeFileSync(passwordFile, `${randomBytes(12).toString('base64url')}\n`);
  const password = await hashPassword(fs.readFileSync(passwordFile, 'utf8').trim());
  await db.query('BEGIN');
  for (const p of people) {
    await put('user', { id: user(p.n), firstName: p.first, lastName: p.last, name: `${p.first} ${p.last}`, email: p.email, emailVerified: true, role: p.role, phoneNumber: p.phone ?? null, phoneNumberVerified: !!p.phone, occupation: p.occupation ?? null, bio: p.bio ?? null, image: '' });
    await put('account', { id: id(6, p.n), userId: user(p.n), accountId: user(p.n), providerId: 'credential', password });
    if (p.role === 'landlord') {
      await put('landlord', { id: landlord(p.n), userId: user(p.n), status: 'active', type: 'private', country: 'Nigeria', phoneNumber: p.phone, verifiedAt: now });
      await put('landlord_verification', { id: id(7, p.n), landlordId: landlord(p.n), phoneVerificationStatus: 'verified', phoneVerifiedAt: now, identityVerificationStatus: 'verified', identityVerifiedAt: now });
      await put('agreement_acceptances', { id: id(8, p.n), landlordId: landlord(p.n), version: 1, agreedAt: now });
    }
    if (p.role === 'agent') await put('agent_profile', { id: agentId, userId: user(p.n), kind: 'tucasa', status: 'active', phoneNumber: p.phone, areas: p.areas, bio: p.bio, experience: 'experienced', idCheckedAt: now });
    if (p.checked) await put('identity_checks', { id: id(9, p.n), userId: user(p.n), status: 'verified', documentType: 'national_id', sentAt: now, checkedAt: now });
  }

  for (const h of homes) {
    const pid = home(h.n), m = media[h.n], rooms = layouts[h.layout].rooms, of = (k) => rooms.filter((r) => r.kind === k);
    const listed = new Date(now - h.n * 6e4);
    await put('property', { id: pid, landlordId: landlord(h.owner), status: 'published', title: h.title, address: h.address, lga: h.lga, state: h.state, country: 'Nigeria', zoneId: h.zone, propertyType: 'entire', listingType: h.type, price: h.rent, currency: 'NGN', period: 12, latitude: h.lat, longitude: h.lng, nearby: json(h.nearby.map(([name, minutes]) => ({ name, minutes }))), verifiedAt: now, publishedAt: listed, createdAt: listed });
    await put('space_overview', { propertyId: pid, propertySize: h.size, numberOfBedrooms: String(h.beds), housemateCount: '0', floor: h.floor, furnishing: 'fully', bedroomFurnished: true, bedroomFeatures: json(of('bedroom')[0].features), description: `${h.about} It comes furnished. The photos, 360° views, video and floor plan all show the same rooms. This is a sample home for trying out TuCasa. It isn't real.`, rooms: json(rooms.map((r, i) => ({ id: `room-${i + 1}`, ...r, access: 'private' }))) }, 'propertyId');
    await put('area', { propertyId: pid, kitchenType: 'private', kitchenAmenities: json(of('kitchen')[0].features), bathroomType: 'private', bathroomNumber: h.baths, bathroomAmenities: json(['Shower', 'WC']), toiletType: 'private', toiletNumber: h.baths, livingRoomType: of('living').length ? 'private' : 'none', livingRoomFurnished: of('living').length > 0, livingRoomAmenities: json(of('living')[0]?.features ?? []), additionalSpaces: json(h.features.filter((f) => ['Parking', 'Laundry space', 'Garden'].includes(f))) }, 'propertyId');
    const has = (f) => h.features.includes(f);
    await put('amenities', { propertyId: pid, features: json(h.features), hasElectricity: true, backupPower: has('Inverter') ? 'inverter' : has('Generator') ? 'generator' : '', hasWater: true, waterSource: 'borehole', hasAirConditioning: has('Air conditioning'), security: json(h.features.filter((f) => ['Fenced compound', 'Gate man at night', 'CCTV', 'Burglar-proof windows'].includes(f))) }, 'propertyId');
    await put('rules_preferences', { propertyId: pid, proofOfIdentity: true, smokingAllowed: 'outside_only' }, 'propertyId');
    await put('rental_conditions', { id: terms(h.n), propertyId: pid, hasDamageFee: true, damageFee: String(h.caution), damageType: 'refundable', damageRefundable: true, damageDescription: 'Caution fee', electricityType: 'separate', electricityFee: String(h.power), electricityFrequency: 'monthly', electricityCalculation: 'estimate', internetType: null });
    await db.query('DELETE FROM custom_fee WHERE "rentalConditionId" = $1', [terms(h.n)]);
    for (const [name, amount, frequency] of h.fees) await db.query('INSERT INTO custom_fee ("rentalConditionId", name, amount, currency, frequency, type, calculation) VALUES ($1,$2,$3,$4,$5,$6,$7)', [terms(h.n), name, amount, 'NGN', frequency, 'separate', 'exact']);
    await put('media', { propertyId: pid, imageUrls: json(m.photos), videoUrl: m.video, youtubeUrl: null, photos360: json(m.tour), floorPlanUrl: m.plan }, 'propertyId');
    await put('viewing_settings', { propertyId: pid, feeKobo: h.visit * 100, weeklyHours: json([1, 2, 3, 4, 5, 6].map((day) => ({ day, from: '10:00', to: '16:00' }))) }, 'propertyId');
  }
  await put('agent_assignment', { id: id(10, 1), landlordId: landlord(1), agentId, propertyIds: homes.filter((h) => h.agent).map((h) => home(h.n)), commissionPct: 10, status: 'active', source: 'admin' });
  await db.query('COMMIT');
  console.log(`Added ${people.length} people and ${homes.length} homes.`);
}

/** Stops if someone has booked, paid or chatted with a sample account, because those records would be lost. */
async function remove() {
  const users = people.map((p) => user(p.n)), pids = homes.map((h) => home(h.n)), lls = people.filter((p) => p.role === 'landlord').map((p) => landlord(p.n));
  await db.query('BEGIN');
  const del = (table, col, ids) => db.query(`DELETE FROM "${table}" WHERE "${col}" = ANY($1::uuid[])`, [ids]);
  await del('custom_fee', 'rentalConditionId', homes.map((h) => terms(h.n)));
  for (const t of ['space_overview', 'area', 'amenities', 'rules_preferences', 'rental_conditions', 'media', 'viewing_settings']) await del(t, 'propertyId', pids);
  await del('agent_assignment', 'landlordId', lls);
  await del('property', 'id', pids);
  await del('agent_profile', 'userId', users);
  await del('landlord_verification', 'landlordId', lls);
  await del('landlord', 'id', lls);
  for (const t of ['session', 'account']) await del(t, 'userId', users);
  await del('user', 'id', users);
  await db.query('COMMIT');
  const files = (await s3.send(new ListObjectsV2Command({ Bucket, Prefix: PREFIX }))).Contents ?? [];
  for (const f of files) await s3.send(new DeleteObjectCommand({ Bucket, Key: f.Key }));
  console.log(`Removed the sample people, homes and ${files.length} files.`);
}

try {
  await (action === 'add' ? add() : remove());
} catch (e) {
  await db.query('ROLLBACK').catch(() => {});
  console.error(`Nothing was changed in the database: ${e.message}`);
  process.exitCode = 1;
} finally {
  await db.end();
}
