/**
 * Makes a super admin, for a new database that has no staff yet. Everyone else is then invited from
 * the staff site. Asks for the name, email and password, so none of them are saved in a file:
 *
 *   docker exec -it tucasa_prod-prod-api-1 node scripts/create-super-admin.mjs
 */
import { randomUUID } from 'node:crypto';
import { createInterface } from 'node:readline';
import { Writable } from 'node:stream';
import pg from 'pg';
import { hashPassword } from 'better-auth/crypto';

let hidden = false;
const output = new Writable({ write: (chunk, _, done) => (hidden || process.stdout.write(chunk), done()) });
const rl = createInterface({ input: process.stdin, output, terminal: process.stdin.isTTY });
const lines = rl[Symbol.asyncIterator]();
const ask = async (question, secret = false) => {
  process.stdout.write(question);
  hidden = secret;
  const { value = '' } = await lines.next();
  hidden = false;
  if (secret) process.stdout.write('\n');
  return secret ? value : value.trim();
};
const stop = (why) => {
  console.error(why);
  process.exit(1);
};

const env = process.env;
const db = new pg.Client({ host: env.POSTGRESQL_HOST, port: +env.POSTGRESQL_PORT, user: env.POSTGRESQL_USERNAME, password: env.POSTGRESQL_PASSWORD, database: env.POSTGRESQL_DATABASE });
await db.connect();
const { rows } = await db.query(`SELECT 1 FROM staff_members WHERE role = 'super_admin' AND active`);
if (rows.length) stop('There is already a super admin. Ask them to invite you from the staff site.');

const first = await ask('First name: ');
const last = await ask('Last name: ');
const email = (await ask('Email: ')).toLowerCase();
if (!first || !last || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) stop('A first name, a last name and a real email address are needed.');
const password = await ask('Password (at least 12 characters, it stays hidden): ', true);
if (password.length < 12) stop('That password is too short. Nothing was saved.');
if (password !== (await ask('Same password again: ', true))) stop("Those passwords don't match. Nothing was saved.");

const id = randomUUID();
await db.query('BEGIN');
try {
  await db.query(`INSERT INTO "user" (id, "firstName", "lastName", name, email, "emailVerified", role) VALUES ($1, $2, $3, $4, $5, true, 'admin')`, [id, first, last, `${first} ${last}`, email]);
  await db.query(`INSERT INTO account ("accountId", "providerId", "userId", password) VALUES ($1, 'credential', $2, $3)`, [id, id, await hashPassword(password)]);
  await db.query(`INSERT INTO staff_members ("userId", role) VALUES ($1, 'super_admin')`, [id]);
  await db.query('COMMIT');
} catch (err) {
  await db.query('ROLLBACK');
  stop(err.code === '23505' ? 'Someone already uses that email address. Nothing was saved.' : `It didn't work, and nothing was saved: ${err.message}`);
}
console.log('Done. Log in on the staff site, then turn on two-step login in Settings.');
process.exit(0);
