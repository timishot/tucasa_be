import { createHmac } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';

/** Wrong passwords for one email from one internet address before a wait. */
export const TRIES_HERE = 5;
/** And from every address together, for someone who keeps switching. */
export const TRIES_ANYWHERE = 20;
/** Tries this far apart aren't counted together. */
export const COUNTED_FOR_MS = 60 * 60_000;
export const WAIT_MS = 15 * 60_000;

const ANYWHERE = 'anywhere';

export type Count = { tries: number; startedAt: Date; waitUntil: Date | null };

export const secondsLeft = (count: Count | undefined, now: Date) =>
  count?.waitUntil ? Math.max(0, Math.ceil((count.waitUntil.getTime() - now.getTime()) / 1000)) : 0;

/** The count after one more try. The last one allowed starts the wait; after a wait or an hour it starts again. */
export function addTry(count: Count | undefined, limit: number, now: Date): Count {
  const over = !count || (count.waitUntil && count.waitUntil <= now) || now.getTime() - count.startedAt.getTime() >= COUNTED_FOR_MS;
  const tries = over ? 1 : count.tries + 1;
  return { tries, startedAt: over ? now : count.startedAt, waitUntil: tries >= limit ? new Date(now.getTime() + WAIT_MS) : null };
}

/**
 * Counts each try before its password is checked, so many guesses sent at the same moment
 * can't slip past the limit. `right` and `unused` take it off again.
 */
export class LoginTries {
  constructor(
    private readonly pool: Pool,
    private readonly secret: string,
    private readonly triesHere = TRIES_HERE,
  ) {}

  /** Seconds to wait, or 0 if this password may be checked. */
  start(email: string, address: string | null): Promise<number> {
    return this.locked(email, address, async (q, who, place) => {
      const now = new Date();
      const { here, anywhere } = await this.read(q, who, place);
      const wait = Math.max(secondsLeft(here, now), secondsLeft(anywhere, now));
      if (wait) return wait;
      await this.save(q, who, place, addTry(here, this.triesHere, now));
      await this.save(q, who, ANYWHERE, addTry(anywhere, TRIES_ANYWHERE, now));
      return 0;
    });
  }

  /** The password was wrong: what to tell them. */
  async wrong(email: string, address: string | null) {
    const { here, anywhere } = await this.read(this.pool, this.hide(email), this.place(address));
    const now = new Date();
    await this.pool.query(
      `DELETE FROM "login_tries" WHERE ("email", "place") IN
         (SELECT "email", "place" FROM "login_tries" WHERE "startedAt" < $1 LIMIT 500 FOR UPDATE SKIP LOCKED)`,
      [new Date(now.getTime() - COUNTED_FOR_MS - WAIT_MS)],
    );
    return {
      triesLeft: Math.max(0, Math.min(this.triesHere - (here?.tries ?? 0), TRIES_ANYWHERE - (anywhere?.tries ?? 0))),
      waitSeconds: Math.max(secondsLeft(here, now), secondsLeft(anywhere, now)),
    };
  }

  /** The password was right: forget this address's tries, but not anyone else's. */
  right(email: string, address: string | null) {
    return this.locked(email, address, async (q, who, place) => {
      const { here } = await this.read(q, who, place);
      if (here) await this.takeOff(q, who, place, here.tries);
    });
  }

  /** The password was never checked, so it doesn't count. */
  unused(email: string, address: string | null) {
    return this.locked(email, address, (q, who, place) => this.takeOff(q, who, place, 1));
  }

  /** They have a new password, so guesses at the old one don't matter. */
  async forget(email: string) {
    await this.pool.query(`DELETE FROM "login_tries" WHERE "email" = $1`, [this.hide(email)]);
  }

  private async read(q: Pool | PoolClient, who: string, place: string) {
    const { rows } = await q.query<Count & { place: string }>(
      `SELECT "place", "tries", "startedAt", "waitUntil" FROM "login_tries" WHERE "email" = $1 AND "place" IN ($2, $3)`,
      [who, place, ANYWHERE],
    );
    return { here: rows.find((r) => r.place === place), anywhere: rows.find((r) => r.place === ANYWHERE) };
  }

  private save(q: PoolClient, who: string, place: string, c: Count) {
    return q.query(
      `INSERT INTO "login_tries" ("email", "place", "tries", "startedAt", "waitUntil") VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT ("email", "place") DO UPDATE SET "tries" = $3, "startedAt" = $4, "waitUntil" = $5`,
      [who, place, c.tries, c.startedAt, c.waitUntil],
    );
  }

  private async takeOff(q: PoolClient, who: string, place: string, tries: number) {
    await q.query(
      `UPDATE "login_tries" SET "tries" = "tries" - $4, "waitUntil" = NULL WHERE "email" = $1 AND "place" IN ($2, $3)`,
      [who, place, ANYWHERE, tries],
    );
    await q.query(`DELETE FROM "login_tries" WHERE "email" = $1 AND "tries" <= 0`, [who]);
  }

  /** One at a time for each email. */
  private async locked<T>(email: string, address: string | null, work: (q: PoolClient, who: string, place: string) => Promise<T>) {
    const who = this.hide(email);
    const q = await this.pool.connect();
    try {
      await q.query('BEGIN');
      await q.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [who]);
      const result = await work(q, who, this.place(address));
      await q.query('COMMIT');
      return result;
    } catch (e) {
      await q.query('ROLLBACK').catch(() => undefined);
      throw e;
    } finally {
      q.release();
    }
  }

  private place(address: string | null) {
    return this.hide(address ?? 'unknown');
  }

  /** People type emails that have no account too, so none are kept as written. */
  private hide(value: string) {
    return createHmac('sha256', this.secret).update(`login-tries:${value.trim().toLowerCase()}`).digest('hex');
  }
}
