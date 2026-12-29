import { createHmac } from 'node:crypto';
import type { Pool } from 'pg';

const LASTS = { hour: 60 * 60_000, day: 24 * 60 * 60_000 };

/** How many codes, or other things that cost us, one person, number or internet address may ask for. Kept beside the wrong tries, in "login_tries". */
export class CodeSends {
  constructor(
    private readonly pool: Pick<Pool, 'query'>,
    private readonly secret: string,
  ) {}

  /** Counts one more, or as many as `amount`. Seconds to wait if that's over the limit, or 0 if it may be sent. */
  async take(who: string, most: number, per: keyof typeof LASTS, amount = 1): Promise<number> {
    const now = new Date();
    // One statement, so many sent at the same moment are all counted.
    const { rows } = await this.pool.query<{ tries: number; startedAt: Date }>(
      `INSERT INTO "login_tries" AS t ("email", "place", "tries", "startedAt") VALUES ($1, $2, $5::int, $3)
       ON CONFLICT ("email", "place") DO UPDATE SET
         "tries" = CASE WHEN t."startedAt" <= $4 THEN $5::int ELSE t."tries" + $5::int END,
         "startedAt" = CASE WHEN t."startedAt" <= $4 THEN $3 ELSE t."startedAt" END
       RETURNING "tries", "startedAt"`,
      [createHmac('sha256', this.secret).update(`code-sends:${who}`).digest('hex'), per, now, new Date(now.getTime() - LASTS[per]), amount],
    );
    const [{ tries, startedAt }] = rows;
    return tries > most ? Math.max(1, Math.ceil((startedAt.getTime() + LASTS[per] - now.getTime()) / 1000)) : 0;
  }
}
